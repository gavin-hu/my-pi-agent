/**
 * One comparison's snapshot: the file list and per-file diffs, fingerprinted and cached
 * against the repository state that comparison reads.
 */

import { createHash } from "node:crypto";
import { join } from "node:path";
import {
	hasCommits,
	probeLocalRepository,
	repoRoot,
	revParse,
	type RunGit,
} from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import { mapConcurrent } from "@gavin-hu/pi-bytefly/lib/base/pool.ts";
import { isInsideReal } from "@gavin-hu/pi-bytefly/lib/host/real-path.ts";
import type { DiffSide } from "./modes.ts";
import { parseUnifiedDiff, type DiffLine } from "./parse.ts";
import { comparesNothing, NO_COMPARISON, scopeLabel, wireSide, type ReviewScope } from "./scope.ts";
import type { ReviewStateProbe } from "./state.ts";
import { readTextFile } from "./text.ts";
import {
	MAX_DIFF_BYTES,
	NOT_A_REPOSITORY,
	NO_COMMITS,
	NO_PARENT,
	noCommonAncestor,
	noSuchSide,
	type ReviewFile,
	type SnapshotOutcome,
} from "./model.ts";

/** The header git prints for a combined diff, which has three columns and no two sides. */
const COMBINED_DIFF = /^diff --cc /m;

/** What `git diff --cached` prints instead of a diff for a path with conflicts. */
const UNMERGED_PATH = "* Unmerged path ";

/** Ceiling on one file's diff output read from git; default rendered limit is 4 000 lines. */
const DIFF_READ_FLOOR_BYTES = 64 * 1024;
const DIFF_READ_BYTES_PER_LINE = 1024;

/** Most scopes whose last snapshot the reader keeps; a scope beyond the cap evicts the oldest. */
const MAX_CACHED_SCOPES = 8;

/** Bytes allowed for one file's diff stdout, enough for its line cap with headroom. */
function diffReadBudget(maxLines: number): number {
	return Math.min(MAX_DIFF_BYTES, Math.max(DIFF_READ_FLOOR_BYTES, maxLines * DIFF_READ_BYTES_PER_LINE));
}

/** A cut diff may end mid-line; drop that fragment so parsing sees only complete lines. */
function completeLines(text: string, truncated: boolean): string {
	if (!truncated || text.endsWith("\n")) return text;
	const end = text.lastIndexOf("\n");
	return end === -1 ? "" : text.slice(0, end + 1);
}

/** One entry in the change list, before its diff is read. */
interface Listed {
	rel: string;
	status: string;
	/** The path the change came from, when git detected a rename or copy. */
	oldRel?: string;
	untracked: boolean;
}

/** What one snapshot reader needs of its checkout and limits. */
export interface SnapshotDeps {
	run: RunGit;
	root: string;
	state: ReviewStateProbe;
	/** Outside a repository, or told `fromGit: false`: answer as a non-repository with no git spawn. */
	outside: () => boolean;
	context: number;
	maxLines: number;
	maxFiles: number;
	maxFileBytes: number;
	width: number;
}

/** Build the snapshot reader for one checkout: cached per scope and repository state. */
export function createSnapshotReader(deps: SnapshotDeps): (scope: ReviewScope) => Promise<SnapshotOutcome> {
	const { run, root, maxLines, maxFiles, maxFileBytes } = deps;
	/** One successful snapshot per scope, keyed by scope identity and the state fingerprint it was read at. */
	const heldSnapshots = new Map<string, { fingerprint: string; outcome: SnapshotOutcome }>();
	/** Snapshot reads in flight, so concurrent page and route requests share one diff walk. */
	const pendingSnapshots = new Map<string, Promise<SnapshotOutcome>>();

	/** The one snapshot read: its diff walk and fingerprint, run only when the cache misses. */
	async function computeSnapshot(repo: string, scope: ReviewScope): Promise<SnapshotOutcome> {
		// A commit is needed only where a side names one: an unborn branch still has an index
		// and a working tree, and `HEAD` there reads as the empty tree git compares them with.
		const local = probeLocalRepository(repo);
		const commits = local.kind === "repo" ? true : local.kind === "unborn" ? false : await hasCommits(run, repo);
		const from = await sideSha(repo, scope.from, commits, scope.to.kind === "index");
		if ("message" in from) return { kind: "failed", message: from.message };
		const to = await sideSha(repo, scope.to, commits, false);
		if ("message" in to) return { kind: "failed", message: to.message };
		let left = from.sha;
		// Two commits compare from the line they share, so a branch that merged its base in
		// still reads as the branch's own change — the answer `A...B` gives, computed once.
		if (left !== undefined && to.sha !== undefined) {
			const shared = await run(["merge-base", left, to.sha], { cwd: repo });
			const merged = shared.code === 0 ? shared.stdout.trim() : "";
			if (merged === "") return { kind: "failed", message: noCommonAncestor(wireSide(scope.from), wireSide(scope.to)) };
			left = merged;
		}
		// The argv for a side is `lib/diff`'s, loaded where it is used: a start pays nothing for a
		// fact only a read needs.
		const { sideArgs } = await import("./modes.ts");
		const args = sideArgs(left, scope.to);
		const listing = await listFiles(repo, args, scope.to.kind === "tree");
		if (listing.kind === "failed") return listing;
		const shown = listing.files.slice(0, maxFiles);
		const omitted = Math.max(0, listing.files.length - shown.length);
		const files = await mapConcurrent(shown, deps.width, (entry) => readFile(repo, entry, args));
		const label = scopeLabel(scope);
		const hash = createHash("sha256");
		hash.update(`${sideKey(scope.from)}\0${sideKey(scope.to)}\0${label}\0`);
		for (const file of files) {
			hash.update(`${file.rel}\0${file.status}\0`);
			for (const line of file.lines)
				hash.update(`${line.kind}\0${line.oldNo ?? ""}\0${line.newNo ?? ""}\0${line.text}\n`);
		}
		const insertions = files.reduce((total, file) => total + file.add, 0);
		const deletions = files.reduce((total, file) => total + file.del, 0);
		const fingerprint = hash.digest("hex").slice(0, 16);
		// The shas are display-only and never enter the digest: a sha in the hash would move the
		// fingerprint between builds of one tree, and every open page would refuse its own write.
		return {
			kind: "snapshot",
			snapshot: {
				scope,
				label,
				...(from.sha === undefined ? {} : { fromSha: from.sha.slice(0, 7) }),
				...(to.sha === undefined ? {} : { toSha: to.sha.slice(0, 7) }),
				files,
				omitted,
				insertions,
				deletions,
				fingerprint,
			},
		};
	}

	/**
	 * One side as git reads it: the commit it names, or nothing when it names no commit.
	 *
	 * `HEAD` on a branch with no commits yet names the empty tree, which is what
	 * `git diff --cached` already compares the index against — so `staged` renders there.
	 * Any other place a missing `HEAD` would land is the fault it looks like, because git has
	 * no one expression for "the tree against nothing" that would not spell a magic hash.
	 */
	async function sideSha(
		repo: string,
		side: DiffSide,
		commits: boolean,
		emptyTree: boolean,
	): Promise<{ sha?: string } | { message: string }> {
		if (side.kind !== "rev") return {};
		let sha: string | undefined;
		if (side.ref === "HEAD") {
			const local = probeLocalRepository(repo);
			if (local.kind === "repo") sha = local.head;
			else if (local.kind !== "unborn") sha = await revParse(run, repo, side.ref);
		} else {
			sha = await revParse(run, repo, side.ref);
		}
		if (sha !== undefined) return { sha };
		if (!commits && side.ref === "HEAD" && emptyTree) return {};
		if (!commits) return { message: NO_COMMITS };
		return { message: /^HEAD[~^]/.test(side.ref) ? NO_PARENT : noSuchSide(side.ref) };
	}

	/**
	 * The files a scope changes, listed by the same pair its per-file diffs are read with, so
	 * the list and the diff cannot disagree; untracked files join when the right side is the
	 * working tree, and only then.
	 */
	async function listFiles(
		repo: string,
		args: readonly string[],
		untracked: boolean,
	): Promise<{ kind: "list"; files: Listed[] } | { kind: "failed"; message: string }> {
		const nameStatus = await run(["diff", "--no-color", "--name-status", "-z", "-M", ...args, "--"], {
			cwd: repo,
		});
		if (nameStatus.code !== 0) return { kind: "failed", message: "git diff could not read this comparison" };
		// A conflicted path in the working tree is printed twice (its unmerged `U` and an `M` for the
		// stage difference), so the list keeps one entry per path: the first, which is the unmerged one.
		const files: Listed[] = [];
		const seen = new Set<string>();
		for (const entry of parseNameStatusZ(nameStatus.stdout)) {
			if (seen.has(entry.rel)) continue;
			seen.add(entry.rel);
			files.push({ ...entry, untracked: false });
		}
		if (!untracked) return { kind: "list", files };
		const others = await run(["ls-files", "--others", "--exclude-standard", "-z"], { cwd: repo });
		if (others.code !== 0) return { kind: "failed", message: "git ls-files could not read this tree" };
		for (const rel of others.stdout.split("\0")) {
			if (rel === "" || seen.has(rel)) continue;
			seen.add(rel);
			files.push({ rel, status: "?", untracked: true });
		}
		return { kind: "list", files };
	}

	/** One listed file's diff: an untracked file's all-add body, or git's own. */
	async function readFile(repo: string, entry: Listed, args: readonly string[]): Promise<ReviewFile> {
		const old = entry.oldRel === undefined ? {} : { oldRel: entry.oldRel };
		if (entry.untracked) return untrackedFile(repo, entry.rel, entry.status);
		// A rename is only paired from both of its paths: a pathspec naming just the destination makes
		// git read the file as a new addition, and the diff the page draws would be all `+`.
		const pathspec = entry.oldRel === undefined ? [entry.rel] : [entry.rel, entry.oldRel];
		const diff = await run(
			["--literal-pathspecs", "diff", "--no-color", `-U${deps.context}`, "-M", ...args, "--", ...pathspec],
			{
				cwd: repo,
				maxBuffer: diffReadBudget(maxLines),
			},
		);
		const cut = diff.truncated === true;
		if (diff.code !== 0 && !cut) {
			return {
				rel: entry.rel,
				status: entry.status,
				...old,
				add: 0,
				del: 0,
				lines: [],
				binary: false,
				truncated: false,
			};
		}
		const stdout = completeLines(diff.stdout, cut);
		// An unmerged path has no two sides to compare: `worktree` gets a combined `diff --cc` with
		// three columns, `staged` gets the `* Unmerged path` line alone. Neither is a diff this page
		// can draw, and parsing either would only produce rows with no line numbers.
		if (COMBINED_DIFF.test(stdout) || stdout.startsWith(UNMERGED_PATH))
			return {
				rel: entry.rel,
				status: entry.status,
				...old,
				add: 0,
				del: 0,
				lines: [],
				binary: false,
				unmerged: true,
				truncated: cut,
			};
		const parsed = parseUnifiedDiff(stdout, maxLines);
		return {
			rel: entry.rel,
			status: entry.status,
			...old,
			...tally(parsed.lines),
			lines: parsed.lines,
			binary: parsed.binary,
			truncated: cut || parsed.truncated,
		};
	}

	/** An untracked file as an all-add diff, read up to the byte cap. */
	async function untrackedFile(repo: string, rel: string, status: string): Promise<ReviewFile> {
		const empty: ReviewFile = { rel, status, add: 0, del: 0, lines: [], binary: false, truncated: false };
		const abs = join(repo, rel);
		if (!isInsideReal(repo, abs)) return empty;
		const read = await readTextFile(abs, maxFileBytes);
		if (read === undefined) return empty;
		if (read.binary) return { ...empty, binary: true };
		const truncated = read.truncated || read.lines.length > maxLines;
		const lines: DiffLine[] = read.lines
			.slice(0, maxLines)
			.map((body, index) => ({ kind: "add", text: body, newNo: index + 1 }));
		return { rel, status, add: lines.length, del: 0, lines, binary: false, truncated };
	}

	return async (scope) => {
		if (deps.outside()) return { kind: "failed", message: NOT_A_REPOSITORY };
		const local = probeLocalRepository(root);
		const repo =
			local.kind === "repo" || local.kind === "unborn"
				? local.root
				: local.kind === "none"
					? undefined
					: await repoRoot(run, root);
		if (!repo) return { kind: "failed", message: NOT_A_REPOSITORY };
		if (comparesNothing(scope)) return { kind: "failed", message: NO_COMPARISON };
		const key = `${sideKey(scope.from)}\0${sideKey(scope.to)}`;
		const fingerprint = await deps.state.scope(repo, scope);
		// A state the probe cannot read is read afresh rather than keyed under a guess.
		if (fingerprint === undefined) return computeSnapshot(repo, scope);
		const cached = heldSnapshots.get(key);
		if (cached?.fingerprint === fingerprint) return cached.outcome;
		const flight = `${key}\0${fingerprint}`;
		const pending = pendingSnapshots.get(flight);
		if (pending !== undefined) return pending;
		const promise = computeSnapshot(repo, scope)
			.then((outcome) => {
				// Only a successful snapshot is kept: a failed read may be transient git trouble,
				// and recomputing it is this cache's own way of never pinning a fault.
				if (outcome.kind === "snapshot") {
					heldSnapshots.delete(key);
					heldSnapshots.set(key, { fingerprint, outcome });
					if (heldSnapshots.size > MAX_CACHED_SCOPES) {
						const oldest = heldSnapshots.keys().next().value;
						if (oldest !== undefined) heldSnapshots.delete(oldest);
					}
				}
				return outcome;
			})
			.finally(() => {
				if (pendingSnapshots.get(flight) === promise) pendingSnapshots.delete(flight);
			});
		pendingSnapshots.set(flight, promise);
		return promise;
	};
}

/** A side as the fingerprint keys it, so two comparisons with one diff are still two scopes. */
function sideKey(side: DiffSide): string {
	return side.kind === "rev" ? `rev:${side.ref}` : side.kind;
}

/** Add and remove counts over the lines shown. */
function tally(lines: readonly DiffLine[]): { add: number; del: number } {
	let add = 0;
	let del = 0;
	for (const line of lines) {
		if (line.kind === "add") add += 1;
		else if (line.kind === "del") del += 1;
	}
	return { add, del };
}

/** `git diff --name-status -z -M`: one status letter per path, a rename's source then destination after `R`. */
export function parseNameStatusZ(stdout: string): Array<{ rel: string; status: string; oldRel?: string }> {
	const tokens = stdout.split("\0");
	const files: Array<{ rel: string; status: string; oldRel?: string }> = [];
	for (let index = 0; index < tokens.length; ) {
		const head = tokens[index++];
		if (!head) break;
		const status = head[0] ?? "M";
		if (status === "R" || status === "C") {
			const oldRel = tokens[index++] ?? "";
			const to = tokens[index++] ?? "";
			if (to) files.push({ rel: to, status, ...(oldRel === "" ? {} : { oldRel }) });
		} else {
			const rel = tokens[index++] ?? "";
			if (rel) files.push({ rel, status });
		}
	}
	return files;
}
