/**
 * The landing's private checkout: a detached worktree cut from the fetched trunk.
 *
 * A landing used to run in the session's checkout, so it required that checkout to be the trunk,
 * clean, and equal to the remote. The arena removes all three requirements: it is always the
 * fetched trunk, always clean, and nothing else writes in it. The merge and its proof happen here,
 * and the only shared mutation is the push, after the proof.
 *
 * The path is `.pi/landing` under the main checkout, and `.pi/.gitignore` names it: a crashed
 * landing leaves an ignored, prunable tree rather than an untracked directory in `git status`.
 *
 * Loaded by `verb.ts` under the landing's digest, so these are the functions on disk rather than
 * the ones this process imported.
 */

import { existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { gitCommonDir } from "../../../lib/git/read.ts";
import type { RunGit } from "../../../lib/git/runner.ts";
import { firstLine } from "./git-call.ts";

/** The arena's home under the main checkout. Named by `.pi/.gitignore`. */
export const ARENA_DIR = ".pi/landing";

/** One command's answer, folded the way a landing folds it. */
interface Call {
	ok: boolean;
	out: string;
}

/** The private checkout a landing merges in. */
export interface Arena {
	/** The worktree's absolute path. */
	path: string;
	/** The main checkout that owns the worktree. */
	repo: string;
	/** The commit the arena was cut from: the fetched trunk. */
	base: string;
}

/** An arena, or the sentence saying why there is none. */
export type ArenaAnswer = { arena: Arena } | { error: string };

/** What opens an arena: the tree the session is in, the trunk it lands on, and the git seam. */
export interface ArenaOpen {
	cwd: string;
	run: RunGit;
	remote: string;
	branch: string;
	timeoutMs: number;
}

/** What closes one. */
export interface ArenaClose {
	arena: Arena;
	run: RunGit;
	timeoutMs: number;
}

/** One command run in `cwd`, folded to the landing's answer. */
function caller(run: RunGit, cwd: string, timeoutMs: number): (args: string[]) => Promise<Call> {
	return async (args) => {
		try {
			const result = await run(args, { cwd, timeoutMs });
			return { ok: result.code === 0, out: `${result.stdout}${result.stderr}`.trim() };
		} catch (error) {
			return { ok: false, out: error instanceof Error ? error.message : String(error) };
		}
	};
}

/**
 * Open the arena at `<main checkout>/.pi/landing`, cut from `<remote>/<branch>`.
 *
 * A stale tree is cleared first, because `git worktree add` refuses an existing path: `worktree
 * prune` forgets a registration whose directory is gone, `worktree remove --force` detaches one
 * that is still registered, and `rmSync` clears a plain directory. That order is the whole of the
 * crash recovery the arena owes, and it is why a retry never needs a second convention.
 */
export async function openArena(options: ArenaOpen): Promise<ArenaAnswer> {
	const { cwd, run, remote, branch, timeoutMs } = options;
	const common = await gitCommonDir(run, cwd).catch(() => undefined);
	if (common === undefined) {
		return { error: "could not find the repository's git directory: a landing needs a checkout." };
	}
	const repo = dirname(common);
	const path = join(repo, ARENA_DIR);
	const git = caller(run, repo, timeoutMs);
	await git(["worktree", "prune"]);
	await git(["worktree", "remove", "--force", path]);
	if (existsSync(path)) rmSync(path, { recursive: true, force: true });
	const added = await git(["worktree", "add", "--detach", path, `${remote}/${branch}`]);
	if (!added.ok) {
		return {
			error: `could not open the landing arena at ${path} (${firstLine(added.out)}) — the branch is untouched.`,
		};
	}
	const head = await caller(run, path, timeoutMs)(["rev-parse", "HEAD"]);
	if (!head.ok) {
		await closeArena({ arena: { path, repo, base: "" }, run, timeoutMs });
		return {
			error: `could not read the landing arena's commit (${firstLine(head.out)}) — the branch is untouched.`,
		};
	}
	return { arena: { path, repo, base: head.out } };
}

/**
 * Remove the arena. Best effort: the merge is either nowhere (a failure) or already pushed, so a
 * removal that fails costs a prunable tree rather than a landing.
 */
export async function closeArena(options: ArenaClose): Promise<void> {
	const { arena, run, timeoutMs } = options;
	const git = caller(run, arena.repo, timeoutMs);
	await git(["worktree", "remove", "--force", arena.path]);
	if (existsSync(arena.path)) rmSync(arena.path, { recursive: true, force: true });
	await git(["worktree", "prune"]);
}
