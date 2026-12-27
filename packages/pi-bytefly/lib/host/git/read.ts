/**
 * Read-only git queries.
 *
 * Small helpers that ask git *about* the repository rather than changing it.
 * They run through an injected {@link RunGit}, so they are testable without a
 * runtime. Keeping them here means worktree, rewind, plan, and board share one
 * definition instead of re-implementing `rev-parse` or a log search.
 */

import { accessSync, constants, existsSync, realpathSync, statSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createExecRunner, runGitOrThrow, type RunGit } from "./runner.ts";

/** What a caller already knows about whether `cwd` names a repository. */
export interface RepoHint {
	/** `false` skips every git spawn; absent probes the filesystem first. */
	fromGit?: boolean;
}

/** Whether `dir` itself looks like a bare repository. */
function isBareRepository(dir: string): boolean {
	try {
		return (
			statSync(join(dir, "HEAD")).isFile() &&
			statSync(join(dir, "objects")).isDirectory() &&
			statSync(join(dir, "refs")).isDirectory()
		);
	} catch {
		return false;
	}
}

/** The nearest `.git` marker above `cwd`, and whether it is a directory or a file. */
function repositoryMarker(cwd: string): { isFile: boolean } | undefined {
	let dir = resolve(cwd);
	for (;;) {
		const marker = join(dir, ".git");
		if (existsSync(marker)) {
			try {
				return { isFile: statSync(marker).isFile() };
			} catch {
				return { isFile: false };
			}
		}
		const parent = dirname(dir);
		if (parent === dir) return undefined;
		dir = parent;
	}
}

/**
 * Whether `cwd` sits inside a repository, by walking ancestors for a `.git` entry or a bare
 * repository's `HEAD` + `objects/` + `refs/` layout.
 *
 * The probe exists so callers can skip a git spawn before asking git: a directory outside a
 * repository has no `.git` anywhere above it, and a `git: false` fixture should perform zero git
 * execs on its first open. A `GIT_DIR` or `GIT_WORK_TREE` in the environment overrides discovery,
 * so the only safe answer there is to defer to git.
 */
export function insideRepository(cwd: string): boolean {
	if (process.env.GIT_DIR || process.env.GIT_WORK_TREE) return true;
	if (repositoryMarker(cwd) !== undefined) return true;
	let dir = resolve(cwd);
	for (;;) {
		if (isBareRepository(dir)) return true;
		const parent = dirname(dir);
		if (parent === dir) return false;
		dir = parent;
	}
}

/** Whether an executable `git` is on the host's PATH, checked without spawning it. */
export function gitOnPath(env: NodeJS.ProcessEnv = process.env): boolean {
	const pathValue = env.PATH ?? env.Path ?? "";
	const dirs = pathValue.split(delimiter).filter((dir) => dir !== "");
	const names =
		process.platform === "win32"
			? (env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD")
					.split(";")
					.filter((ext) => ext !== "")
					.map((ext) => `git${ext.toLowerCase()}`)
			: ["git"];
	for (const dir of dirs) {
		for (const name of names) {
			const candidate = join(dir, name);
			try {
				if (!statSync(candidate).isFile()) continue;
				accessSync(candidate, constants.X_OK);
				return true;
			} catch {
				// Not an executable here; keep looking.
			}
		}
	}
	return false;
}

/**
 * Whether the nearest `.git` marker is a pointer file rather than a directory.
 *
 * A linked worktree and a submodule both carry a `.git` file, so this is the zero-spawn gate a
 * caller uses before asking git: only a pointer can be a linked worktree, while an ordinary
 * checkout answers false without starting a process. `GIT_DIR` and `GIT_WORK_TREE` override
 * discovery, so those defer to git.
 */
export function hasGitPointerFile(cwd: string): boolean {
	if (process.env.GIT_DIR || process.env.GIT_WORK_TREE) return true;
	return repositoryMarker(cwd)?.isFile === true;
}

/**
 * One read-only query, and the answer every one of them gives: git's trimmed stdout, or `undefined`
 * when the call exits non-zero or says nothing.
 *
 * Failure is *absence* here rather than an error — "no remote", "not a repository" and "nothing to
 * resolve" are answers a caller branches on — so the rule is written once, and a new query cannot
 * forget the non-zero check. {@link runGitOrThrow} is the other door, for the reads a caller must
 * not guess at.
 *
 * Named for what it does rather than `askGit`, which is `runner.ts`'s: that one answers *did the call
 * work*, this one answers *what did it say*, and the difference is the whole reason both exist.
 */
async function readQuietly(runGit: RunGit, cwd: string, args: string[]): Promise<string | undefined> {
	const result = await runGit(args, { cwd });
	if (result.code !== 0) return undefined;
	return result.stdout.trim() || undefined;
}

/** Absolute repository root containing `cwd`, or undefined when not a git repo. */
export async function repoRoot(runGit: RunGit, cwd: string): Promise<string | undefined> {
	if (!insideRepository(cwd)) return undefined;
	const root = await readQuietly(runGit, cwd, ["rev-parse", "--show-toplevel"]);
	if (root === undefined) return undefined;
	// git prints forward slashes on Windows even for `--show-toplevel`, so resolve
	// to the native real path: it then compares equal to fs paths and to a
	// snapshot root recorded elsewhere. Fall back to git's string when the path
	// is not resolvable (for example a fake runner in a unit test).
	try {
		return realpathSync.native(root);
	} catch {
		return root;
	}
}

/**
 * Repository root via a Pi `exec`, optionally capping each git call with
 * `timeoutMs`. Never throws: a failed or stuck git call yields `undefined`.
 */
export async function repoRootFor(
	pi: Pick<ExtensionAPI, "exec">,
	cwd: string,
	timeoutMs?: number,
): Promise<string | undefined> {
	const runGit = createExecRunner(pi, { timeoutMs });
	try {
		return await repoRoot(runGit, cwd);
	} catch {
		return undefined;
	}
}

/** The commit `cwd` is on, or undefined outside a repository and on a failed call. */
export async function headSha(runGit: RunGit, cwd: string): Promise<string | undefined> {
	return readQuietly(runGit, cwd, ["rev-parse", "HEAD"]);
}

/**
 * One commit on `ref`'s first-parent chain: what it is, when it was committed, its parents, and the
 * subject line a landing is named by.
 *
 * `at` is the committer's moment in milliseconds, the unit every card stamp uses — `git` speaks
 * seconds, and a comparison across the two units is a comparison of two unrelated numbers.
 *
 * `subject` is the message's first line (#440): a repository that lands by squashing has no merge to
 * carry the review, so the only thing on the chain saying which card a commit landed is the id its
 * subject ends with.
 */
export interface ChainCommit {
	sha: string;
	/** The committer's moment, in milliseconds. */
	at: number;
	parents: string[];
	/** The message's first line, verbatim. */
	subject: string;
}

/**
 * The commits on `ref`'s first-parent chain, oldest first, with each one's parents.
 *
 * The walk follows the first parent only, which is the line a landing sits on: a merge's second
 * parent is the branch it carried, so anything found down that line is the work rather than the
 * history it was merged into. Oldest first is the caller's contract — the board stops at the first
 * merge that proves a review, and `git rev-list`'s own order is not that promise under a
 * criss-cross.
 *
 * The moment comes from the same call rather than a second one per commit: a landing has to know
 * whether a merge committed before the card's work began, and `%ct` is the cheapest way to ask.
 *
 * A failed read answers `[]`, the same as a repository with no commits: a caller that cannot tell
 * the two apart wants {@link firstParentChainOrThrow}, which says which one it met.
 */
export async function firstParentChain(runGit: RunGit, cwd: string, ref: string): Promise<ChainCommit[]> {
	const result = await runGit(chainArgs(ref), { cwd });
	if (result.code !== 0) return [];
	return parseChain(result.stdout);
}

/**
 * The same chain, but a read that failed throws with git's own words.
 *
 * The board's landing proof is the caller, and it needs the difference: `[]` from a successful read
 * is a repository with nothing to land, while `[]` from a failed one is a close nobody can resolve
 * — and a refusal that names neither the command nor git's message leaves a reader guessing. A
 * `code` that is not `0` covers the rarer shape too: a seam handing back no number at all compares
 * unequal to zero and would otherwise read as an empty history.
 */
export async function firstParentChainOrThrow(runGit: RunGit, cwd: string, ref: string): Promise<ChainCommit[]> {
	return parseChain(await runGitOrThrow(runGit, chainArgs(ref), { cwd }));
}

/** The log call both chain doors make: the format is the parser's, not a caller's. */
function chainArgs(ref: string): string[] {
	// `%x00` between the parents and the subject, not a space: a subject contains spaces, and the
	// parents are a space-separated list of their own (#440). A commit message cannot contain NUL, so
	// the split is exact.
	return ["log", "--first-parent", "--reverse", "--format=%H %ct %P%x00%s", ref];
}

/** One line per commit, as the chain's `--format` writes it: `sha seconds parents\0subject`. */
function parseChain(stdout: string): ChainCommit[] {
	const chain: ChainCommit[] = [];
	for (const line of stdout.split("\n")) {
		const [head = "", subject = ""] = line.split("\u0000");
		const [sha, seconds, ...parents] = head.trim().split(/\s+/).filter(Boolean);
		const at = Number(seconds) * 1_000;
		if (sha !== undefined && Number.isFinite(at)) {
			chain.push({ sha, at, parents, subject: subject.trimEnd() });
		}
	}
	return chain;
}

/**
 * Whether a merge carried `sha`: on its branch side, and not already on the line it was made on.
 *
 * Both halves are needed, and `parents` is the commit's own list in git's order. The first parent is
 * the line the merge landed on, so a commit reachable from it was already main's — a sign taken on
 * the base a branch was cut from is exactly that, and answering "carried" for it is what let a close
 * name a merge that carried nothing. So `sha` must be reachable from a *carried* parent (the second
 * and any later) and **not** from the first. A plain commit has no carried side, and carries nothing.
 *
 * `undefined` is a read that failed, and its caller refuses the close rather than guessing a
 * landing; a real `false` is the answer `git` gave.
 */
export async function carriedBy(
	runGit: RunGit,
	cwd: string,
	parents: readonly string[],
	sha: string,
): Promise<boolean | undefined> {
	const [first, ...carried] = parents;
	if (first === undefined) return false;
	const reaches = async (from: string): Promise<boolean | undefined> => {
		const result = await runGit(["merge-base", "--is-ancestor", sha, from], { cwd });
		if (result.code === 0) return true;
		return result.code === 1 ? false : undefined;
	};
	// Read the first parent first: a commit on the line the merge was made on is not this merge's work,
	// whatever the branch side says.
	const onLine = await reaches(first);
	if (onLine === undefined) return undefined;
	if (onLine) return false;
	let unknown = false;
	for (const parent of carried) {
		const found = await reaches(parent);
		if (found === true) return true;
		if (found === undefined) unknown = true;
	}
	return unknown ? undefined : false;
}

/**
 * The best common ancestor of two revisions: the point where their lines parted.
 *
 * Undefined is also a read that failed, and its one caller treats "cannot tell" as a reason to
 * refuse a close rather than to wave one through. Named `forkPoint` rather than git's verb because
 * the question here is the fork, not the merge: `worktree`'s own `mergeBase` asks a ref against HEAD.
 */
async function forkPoint(runGit: RunGit, cwd: string, a: string, b: string): Promise<string | undefined> {
	return readQuietly(runGit, cwd, ["merge-base", a, b]);
}

/**
 * The reviewed files a merge rewrote: the work `reviewed` did since its fork, compared line by
 * line with what `merged` carried of that work.
 *
 * A clean `--no-ff` answers nothing, whatever landed on the branch in the meantime: the merge
 * carries `reviewed` whole, so the branch's own change — read against the merge's **first
 * parent**, which is the line the merge landed on — reproduces the review's change of every file.
 * A neighbour's file is not the review's, and a neighbour's edit in a file the review also
 * touched is not the review's change either: that is why the comparison is of changed lines
 * rather than of file names. What is left is a file whose lines the merger wrote itself — the
 * tree nobody ran the gate on.
 *
 * Whitespace is not ignored: a reindent is a changed line and refuses, which is the conservative
 * direction — a false refusal costs a signature, a false accept costs the gate.
 *
 * One case cannot be told apart and is accepted: a resolution that reproduces the review's own
 * lines exactly is the tree that was reviewed for those lines.
 *
 * `undefined` is a read that failed, not "nothing moved": the caller refuses a close it could
 * not check rather than accepting one on a missing diff.
 *
 * The fork is read against the merge's **first parent**, not the merge: a merge already carries
 * `reviewed`, so `merge-base(reviewed, merged)` is `reviewed` itself and would compare the review
 * with nothing.
 */
export async function resolvedByMerge(
	runGit: RunGit,
	cwd: string,
	reviewed: string,
	merged: string,
): Promise<string[] | undefined> {
	const first = `${merged}^1`;
	const base = await forkPoint(runGit, cwd, reviewed, first);
	if (base === undefined) return undefined;
	const own = await changedLines(runGit, cwd, base, reviewed);
	const landed = await changedLines(runGit, cwd, first, merged);
	if (own === undefined || landed === undefined) return undefined;
	const moved: string[] = [];
	for (const [path, lines] of own) {
		// A file the merge did not carry at all is a change the merger dropped, so it moved too.
		const carried = landed.get(path);
		if (carried === undefined || carried.length !== lines.length) {
			moved.push(path);
			continue;
		}
		if (carried.some((line, at) => line !== lines[at])) moved.push(path);
	}
	return moved.sort();
}

/**
 * The lines a diff changed, per file: what a merge has to reproduce to count as that change.
 *
 * `-U0` keeps context out, so two diffs of the same change compare equal wherever the lines sit.
 * A mode change is a changed line of its own; the headers that describe the diff are not.
 */
async function changedLines(
	runGit: RunGit,
	cwd: string,
	from: string,
	to: string,
): Promise<Map<string, string[]> | undefined> {
	// The unquoted spelling, so a file name is one name: `core.quotePath` would hand back `"a/x"`.
	const result = await runGit(["-c", "core.quotePath=false", "diff", "-U0", "--no-color", from, to], { cwd });
	if (result.code !== 0) return undefined;
	const changed = new Map<string, string[]>();
	let path: string | undefined;
	for (const line of result.stdout.split("\n")) {
		if (line.startsWith("diff --git a/")) {
			// One path, twice, for an edit; a rename reads as a delete and an add, which refuses.
			path = line.slice("diff --git a/".length).split(" b/")[0];
			changed.set(path, []);
			continue;
		}
		if (path === undefined) continue;
		if (/^(new file mode|deleted file mode|old mode|new mode)/.test(line)) changed.get(path)?.push(line);
		else if (line.startsWith("+") || line.startsWith("-")) changed.get(path)?.push(line);
	}
	return changed;
}

/** Absolute path of the repository's git directory. */
export async function gitDir(runGit: RunGit, cwd: string): Promise<string | undefined> {
	return readQuietly(runGit, cwd, ["rev-parse", "--absolute-git-dir"]);
}

/** Absolute path of the repository's common git directory, shared by its worktrees. */
export async function gitCommonDir(runGit: RunGit, cwd: string): Promise<string | undefined> {
	return readQuietly(runGit, cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
}

/**
 * The repository's configured remote URL, in git's own spelling.
 *
 * Whatever the remote names — an ssh shorthand, a URL, a path — is what comes back, because
 * normalizing it is the caller's job and the one question here is whether there is a remote at
 * all. `undefined` is "no answer", which a repository without a remote is rather than a failure.
 */
export async function remoteUrl(runGit: RunGit, cwd: string): Promise<string | undefined> {
	return readQuietly(runGit, cwd, ["config", "--get", "remote.origin.url"]);
}

/**
 * The oldest commit reachable from `HEAD`: the repository's root commit.
 *
 * `--max-parents=0` lists the roots, so more than one line means a history with several
 * beginnings (an independent tree merged in). The first is taken rather than the last: a
 * caller sharing state across machines needs an id both of them compute, and one line of a
 * stable order is one; "the only root" is a stronger claim than the answer supports.
 */
export async function rootCommit(runGit: RunGit, cwd: string): Promise<string | undefined> {
	const roots = await readQuietly(runGit, cwd, ["rev-list", "--max-parents=0", "HEAD"]);
	return roots?.split("\n")[0];
}

/** Resolve a revision to a full object id, or undefined when it does not exist. */
export async function revParse(runGit: RunGit, cwd: string, rev: string): Promise<string | undefined> {
	return readQuietly(runGit, cwd, ["rev-parse", "--verify", "--quiet", rev]);
}

/**
 * Resolve several revisions in one `git rev-parse`, in the order given.
 *
 * A snapshot needs `HEAD` and its tree, and two calls pay two spawns for one
 * answer; `rev-parse` prints one line per argument, so one call is enough. A
 * revision that does not resolve is not a shorter list — it is no answer, since
 * the caller's indices would shift — so the result is `[]` unless every one
 * resolved.
 */
export async function revParseMany(runGit: RunGit, cwd: string, revs: readonly string[]): Promise<string[]> {
	if (revs.length === 0) return [];
	const result = await runGit(["rev-parse", ...revs], { cwd });
	if (result.code !== 0) return [];
	const ids = result.stdout
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line !== "");
	return ids.length === revs.length ? ids : [];
}

/**
 * A working tree of the repository, as `git worktree list --porcelain` reports it.
 */
export interface WorktreeEntry {
	/** The path git prints for the working tree. */
	path: string;
	/** The commit checked out there, shortened the way the worktree screen draws it. */
	head?: string;
	/** The branch checked out there, without `refs/heads/`. */
	branch?: string;
	/** Whether the entry is the bare repository rather than a checkout. */
	bare?: boolean;
	/** The lock reason, or the empty string for a lock without one. */
	locked?: string;
}

/** Characters of a commit id kept here: every caller compares or draws one short. */
const SHORT_ID = 8;

/**
 * A commit id as a reader spells it.
 *
 * Here rather than in each caller because three of them spelled it: this module's own worktree listing,
 * the board's landing refusals, and the tool's amend precheck. One length, one place, so a sentence a
 * person reads names the same commit whichever surface printed it.
 */
export function short(sha: string): string {
	return sha.slice(0, SHORT_ID);
}

/**
 * Every working tree of the repository containing `cwd`, the main checkout first.
 *
 * That order is git's promise, and callers lean on it: the first entry is the
 * repository's own directory, which is the name a session works under rather than
 * the worktree it happens to sit in. The format is parsed here once — the worktree
 * extension filters this list, the bus reads it — so a field git adds is one edit.
 * A failed call is no list, the same answer as a repository git will not describe.
 */
export async function worktrees(runGit: RunGit, cwd: string): Promise<WorktreeEntry[]> {
	const result = await runGit(["worktree", "list", "--porcelain"], { cwd });
	if (result.code !== 0) return [];
	const entries: WorktreeEntry[] = [];
	let current: WorktreeEntry | undefined;
	const flush = () => {
		if (current) entries.push(current);
		current = undefined;
	};
	for (const line of result.stdout.split("\n")) {
		if (line.startsWith("worktree ")) {
			flush();
			current = { path: line.slice("worktree ".length).trim() };
			continue;
		}
		// A line before the first entry describes no tree, so it belongs to none.
		if (!current) continue;
		if (line.startsWith("HEAD ")) current.head = short(line.slice("HEAD ".length).trim());
		else if (line.startsWith("branch "))
			current.branch = line
				.slice("branch ".length)
				.trim()
				.replace(/^refs\/heads\//, "");
		else if (line === "bare") current.bare = true;
		else if (line === "locked" || line.startsWith("locked "))
			current.locked = line === "locked" ? "" : line.slice("locked ".length).trim();
		else if (line.trim() === "") flush();
	}
	flush();
	return entries;
}

/** Whether the repository has at least one commit. */
export async function hasCommits(runGit: RunGit, cwd: string): Promise<boolean> {
	return (await revParse(runGit, cwd, "HEAD")) !== undefined;
}

/** Branch checked out at `cwd`, or undefined when HEAD is detached. */
export async function currentBranch(runGit: RunGit, cwd: string): Promise<string | undefined> {
	const branch = await readQuietly(runGit, cwd, ["rev-parse", "--abbrev-ref", "HEAD"]);
	return branch === "HEAD" ? undefined : branch;
}

/** What a working directory is as far as git can say: outside a repository, inside one with no commit, a repository, or no runnable git on PATH. */
export type RepoStateKind = "none" | "unborn" | "repo" | "no-git";

/** The repository facts a tool, a hint or a capability line branches on. */
export interface RepoState {
	kind: RepoStateKind;
	/** The checkout's root; absent when the directory is outside a repository. */
	root?: string;
	/** The branch HEAD names, absent when detached or outside a repository. */
	branch?: string;
	/** Whether the tree is one of the repository's linked worktrees rather than its main checkout. */
	inWorktree?: boolean;
}

/**
 * The state of `cwd`'s repository in one read: outside, unborn, or a commit-bearing repository.
 *
 * Outside a repository no process is spawned — the probe is the filesystem walk
 * {@link insideRepository} already does. A failed inner read leaves the kind at the only safe
 * answer, which is why every field but `kind` is optional.
 */
export async function repoState(runGit: RunGit, cwd: string): Promise<RepoState> {
	if (!insideRepository(cwd)) return { kind: "none" };
	const root = await repoRoot(runGit, cwd);
	if (root === undefined) return { kind: "none" };
	const [committed, branch, dir, common] = await Promise.all([
		hasCommits(runGit, cwd),
		currentBranch(runGit, cwd),
		gitDir(runGit, cwd),
		gitCommonDir(runGit, cwd),
	]);
	const inWorktree = dir !== undefined && common !== undefined && resolve(dir) !== resolve(common);
	return {
		kind: committed ? "repo" : "unborn",
		root,
		...(branch === undefined ? {} : { branch }),
		...(inWorktree ? { inWorktree: true } : {}),
	};
}

/** Host seams for {@link repoStateFor}: whether git can run, instead of reading process PATH. */
export interface RepoStateProbeOptions {
	readonly gitAvailable?: () => boolean;
}

/** The same state over a host: zero spawn outside a repository, and a missing or unspawnable git is `no-git`. */
export async function repoStateFor(
	pi: Pick<ExtensionAPI, "exec">,
	cwd: string,
	options: RepoStateProbeOptions = {},
): Promise<RepoState> {
	if (!(options.gitAvailable ?? gitOnPath)()) return { kind: "no-git" };
	if (!insideRepository(cwd)) return { kind: "none" };
	try {
		return await repoState(createExecRunner(pi), cwd);
	} catch {
		return { kind: "no-git" };
	}
}

/**
 * How far the branch is from the commit it tracks.
 *
 * Two numbers in one call, and either may be zero: `ahead` is what only this branch has, `behind` what
 * only the upstream has. `undefined` is the answer that draws nothing — no upstream configured (the
 * ordinary state of a fresh branch), a detached head, or a git call that failed — so a caller never has
 * to tell "nothing to say" from "zero to say".
 */
export interface Tracking {
	ahead: number;
	behind: number;
}

/** The branch's distance from its upstream, or undefined when nothing tracks it. */
export async function tracking(runGit: RunGit, cwd: string): Promise<Tracking | undefined> {
	// `--left-right --count` prints `<left>\t<right>`: the left side is the upstream's, so the first
	// number is what it has that HEAD does not — `behind` — and the second is `ahead`.
	const counts = await readQuietly(runGit, cwd, ["rev-list", "--left-right", "--count", "@{upstream}...HEAD"]);
	if (counts === undefined) return undefined;
	const [behind = "", ahead = ""] = counts.split(/\s+/);
	const distance = { ahead: Number(ahead), behind: Number(behind) };
	// A git that answered with something other than two numbers is a read this build cannot use.
	return Number.isFinite(distance.ahead) && Number.isFinite(distance.behind) ? distance : undefined;
}

export interface DefaultBranchOptions {
	/**
	 * Fall back to a local `main`/`master` when no remote names a default. Off by default: the
	 * worktree extension asks for the remote's branch only, while a landing may read the local line.
	 */
	fallback?: boolean;
}

/**
 * The branch this repository lands on: `origin/HEAD` when a remote names one; with `fallback`, the
 * local `main` or `master` when it does not.
 *
 * The landing line is the default branch's, not the branch a checkout happens to have. A peer
 * branch left in the shared checkout, or a worktree's own branch, must not move it.
 */
export async function defaultBranch(
	runGit: RunGit,
	cwd: string,
	options: DefaultBranchOptions = {},
): Promise<string | undefined> {
	const pointed = await readQuietly(runGit, cwd, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]);
	const name = pointed?.replace(/^origin\//, "");
	if (name !== undefined && name !== "") return name;
	if (options.fallback !== true) return undefined;
	for (const fallback of ["main", "master"]) {
		// The question is whether the ref exists, and `revParse` already spells that read.
		if ((await revParse(runGit, cwd, `refs/heads/${fallback}`)) !== undefined) return fallback;
	}
	return undefined;
}
