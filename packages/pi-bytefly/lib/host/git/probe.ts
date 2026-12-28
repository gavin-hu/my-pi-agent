/**
 * Zero-spawn repository and executable probes: the checks a caller runs before it pays for a git
 * process.
 *
 * A fixture with `git: false` must perform no git exec on its first open, and a directory outside
 * a repository has no `.git` above it — the walk over ancestors answers both without starting
 * git. `GIT_DIR` and `GIT_WORK_TREE` override discovery, so those cases defer to git. Value-only:
 * the environment is the caller's.
 */

import { existsSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { findExecutable } from "../executable.ts";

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
	return findExecutable("git", { env }) !== undefined;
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
