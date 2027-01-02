/**
 * The repository state a review answer is cached against: cheap facts only.
 *
 * A snapshot and the base ref are expensive to read — a diff walk per file, and
 * branch detection — while the state they depend on moves only when a ref, the
 * index or a worktree file moves. The probe reads those facts through `RunGit`
 * and `lstat`, never a diff walk, and answers `undefined` when git cannot say:
 * a caller that cannot fingerprint a state reads it afresh rather than pins a
 * stale answer.
 *
 * Both fingerprints are hashes over the same facts a cheaper read can see:
 * resolved revision shas, `for-each-ref` plus `symbolic-ref` and HEAD for base
 * detection, the raw index file, and `--no-optional-locks status` with an lstat
 * tuple for every path it reports.
 */

import { createHash } from "node:crypto";
import { lstat, open } from "node:fs/promises";
import { join } from "node:path";
import { probeLocalRepository, revParseMany, type RunGit } from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import type { ReviewScope } from "./scope.ts";
import { parseStatusZ } from "./status.ts";

/** Cheap state fingerprints for the review reader's caches. */
export interface ReviewStateProbe {
	/** A fingerprint of the refs `baseRef` resolves against, or `undefined` when git cannot answer. */
	refs(): Promise<string | undefined>;
	/**
	 * A fingerprint of the state one comparison reads — only the rev shas, index and
	 * worktree its sides name — or `undefined` when git cannot answer.
	 */
	scope(repo: string, scope: ReviewScope): Promise<string | undefined>;
}

/** A sha256 digest of the given parts, with NUL separators so no two parts fold into one. */
function digest(parts: readonly string[]): string {
	const hash = createHash("sha256");
	for (const part of parts) hash.update(part).update("\0");
	return hash.digest("hex");
}

/** Cap on the index bytes hashed for a state fingerprint; past it the probe answers `undefined`. */
export const MAX_INDEX_BYTES = 64 * 1024 * 1024;

/** Read width for the streaming index digest. */
const INDEX_READ_CHUNK_BYTES = 64 * 1024;

/** The raw index file's digest, a marker for an absent one, or `undefined` when it cannot be read. */
async function indexDigest(path: string): Promise<string | undefined> {
	let handle: Awaited<ReturnType<typeof open>>;
	try {
		handle = await open(path, "r");
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "ENOENT" ? "absent" : undefined;
	}
	try {
		const info = await handle.stat();
		if (info.size > MAX_INDEX_BYTES) return undefined;
		const hash = createHash("sha256");
		const buffer = Buffer.allocUnsafe(INDEX_READ_CHUNK_BYTES);
		let total = 0;
		for (;;) {
			const { bytesRead } = await handle.read(buffer, 0, buffer.length, total);
			if (bytesRead === 0) break;
			total += bytesRead;
			if (total > MAX_INDEX_BYTES) return undefined;
			hash.update(buffer.subarray(0, bytesRead));
		}
		return hash.digest("hex");
	} catch {
		return undefined;
	} finally {
		await handle.close().catch(() => undefined);
	}
}

/** One path's lstat tuple, a marker for a path that is gone, or `undefined` when it cannot be read. */
async function statTuple(path: string): Promise<string | undefined> {
	try {
		const info = await lstat(path, { bigint: true });
		return `${info.size}:${info.mtimeNs}:${info.ctimeNs}:${info.mode}:${info.ino}`;
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		return code === "ENOENT" || code === "ENOTDIR" ? "absent" : undefined;
	}
}

/** Build the state probe a reader holds for one checkout. */
export function createReviewState(run: RunGit, root: string): ReviewStateProbe {
	/** Resolve named refs, reading HEAD from the checkout's files and batching the common case. */
	async function resolveRevs(repo: string, refs: readonly string[]): Promise<Map<string, string | undefined>> {
		const resolved = new Map<string, string | undefined>();
		const local = probeLocalRepository(repo);
		const pending: string[] = [];
		for (const ref of refs) {
			if (ref === "HEAD" && (local.kind === "repo" || local.kind === "unborn")) {
				resolved.set(ref, local.kind === "repo" ? local.head : undefined);
				continue;
			}
			pending.push(ref);
		}
		const safe = pending.every((ref) => !ref.startsWith("-"));
		if (safe && pending.length > 1) {
			const answers = await revParseMany(run, repo, pending);
			if (answers.length === pending.length) {
				pending.forEach((ref, index) => resolved.set(ref, answers[index]));
				return resolved;
			}
		}
		for (const ref of pending) {
			const answer = await run(["rev-parse", "--verify", "--quiet", ref], { cwd: repo });
			resolved.set(ref, answer.code === 0 ? answer.stdout.trim() : undefined);
		}
		return resolved;
	}

	return {
		async refs() {
			const listed = await run(["for-each-ref", "--format=%(refname) %(objectname)"], { cwd: root });
			if (listed.code !== 0) return undefined;
			const local = probeLocalRepository(root);
			if (local.kind === "repo" || local.kind === "unborn") {
				// The ref list covers refs/; the checkout's files cover HEAD and the origin/HEAD target.
				return digest([listed.stdout, local.defaultBranch ?? "", local.branch ?? "", local.head ?? ""]);
			}
			// `symbolic-ref` exits non-zero for a missing or detached ref, which is an answer
			// (absent) rather than a failure to fingerprint.
			const originHead = await run(["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"], { cwd: root });
			const branch = await run(["symbolic-ref", "--quiet", "--short", "HEAD"], { cwd: root });
			const head = await run(["rev-parse", "--verify", "--quiet", "HEAD"], { cwd: root });
			return digest([
				listed.stdout,
				originHead.code === 0 ? originHead.stdout.trim() : "",
				branch.code === 0 ? branch.stdout.trim() : "",
				head.code === 0 ? head.stdout.trim() : "",
			]);
		},
		async scope(repo, comparison) {
			const parts: string[] = [];
			// Every revision a side names, plus HEAD because the snapshot asks whether a commit
			// exists; the same string per ref, so a missing ref is a stable answer of its own.
			const revs = new Set<string>(["HEAD"]);
			if (comparison.from.kind === "rev") revs.add(comparison.from.ref);
			if (comparison.to.kind === "rev") revs.add(comparison.to.ref);
			const resolved = await resolveRevs(repo, [...revs]);
			for (const ref of revs) {
				parts.push(`rev:${ref}=${resolved.get(ref) ?? "missing"}`);
			}
			// A comparison that is not commit-to-commit reads through the index.
			const commitToCommit = comparison.from.kind === "rev" && comparison.to.kind === "rev";
			if (!commitToCommit) {
				const local = probeLocalRepository(repo);
				let path =
					process.env.GIT_INDEX_FILE !== undefined || (local.kind !== "repo" && local.kind !== "unborn")
						? undefined
						: join(local.gitDir, "index");
				if (path === undefined) {
					const answer = await run(["rev-parse", "--path-format=absolute", "--git-path", "index"], { cwd: repo });
					if (answer.code !== 0) return undefined;
					path = answer.stdout.trim();
				}
				const index = await indexDigest(path);
				if (index === undefined) return undefined;
				parts.push(`index:${index}`);
			}
			// A tree side, or the index-against-revision form whose argv reads the working tree,
			// depends on the status and the file stats it reports.
			const readsWorktree = comparison.to.kind === "tree" || (comparison.from.kind === "index" && !commitToCommit);
			if (readsWorktree) {
				const status = await run(["--no-optional-locks", "status", "--porcelain=v1", "-z", "--untracked-files=all"], {
					cwd: repo,
				});
				if (status.code !== 0) return undefined;
				parts.push(`status:${status.stdout}`);
				const paths = new Set<string>();
				for (const file of parseStatusZ(status.stdout)) {
					paths.add(file.rel);
					if (file.origRel !== undefined) paths.add(file.origRel);
				}
				for (const rel of paths) {
					const tuple = await statTuple(join(repo, rel));
					if (tuple === undefined) return undefined;
					parts.push(`stat:${rel}=${tuple}`);
				}
			}
			return digest(parts);
		},
	};
}
