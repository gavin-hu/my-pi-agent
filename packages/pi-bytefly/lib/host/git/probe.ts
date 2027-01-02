/**
 * Zero-spawn repository and executable probes: the checks a caller runs before it pays for a git
 * process.
 *
 * A fixture with `git: false` must perform no git exec on its first open, and a directory outside
 * a repository has no `.git` above it — the walk over ancestors answers both without starting
 * git. `GIT_DIR` and `GIT_WORK_TREE` override discovery, so those cases defer to git. Value-only:
 * the environment is the caller's.
 */

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { findExecutable } from "../executable.ts";

/** One `.git` marker found on the ancestor walk. */
export interface RepositoryMarker {
	/** The directory containing the marker, the checkout root git reports. */
	readonly root: string;
	/** The marker's own path: a `.git` directory or a pointer file. */
	readonly path: string;
	/** Whether `.git` is a file (a linked worktree or a submodule) rather than a directory. */
	readonly isFile: boolean;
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

/** The nearest `.git` marker above `cwd`, with its checkout root. */
export function repositoryMarkerAt(cwd: string): RepositoryMarker | undefined {
	let dir = resolve(cwd);
	for (;;) {
		const path = join(dir, ".git");
		if (existsSync(path)) {
			try {
				return { root: dir, path, isFile: statSync(path).isFile() };
			} catch {
				return { root: dir, path, isFile: false };
			}
		}
		const parent = dirname(dir);
		if (parent === dir) return undefined;
		dir = parent;
	}
}

/** Facts the filesystem alone can answer about a repository, without spawning git. */
export interface LocalRepositoryFacts {
	/** Canonical checkout root. */
	root: string;
	/** Absolute git directory for this checkout (a worktree's own under `.git/worktrees/`). */
	gitDir: string;
	/** Shared git directory holding refs and objects. */
	commonDir: string;
	/** Branch HEAD names, when HEAD is a symbolic branch ref. */
	branch?: string;
	/** Commit HEAD resolves to, when the repository has one. */
	head?: string;
	/** Whether this checkout is one of the repository's linked worktrees. */
	inWorktree: boolean;
	/** The repository's landing branch (origin/HEAD, else local main/master), when one resolves. */
	defaultBranch?: string;
}

/** What the local probe could answer: facts, a definite outside-repository, or a layout git must read. */
export type LocalRepositoryProbe =
	| { readonly kind: "none" }
	| { readonly kind: "unknown" }
	| ({ readonly kind: "repo" | "unborn" } & LocalRepositoryFacts);

function textOf(path: string): string | undefined {
	try {
		return readFileSync(path, "utf8");
	} catch {
		return undefined;
	}
}

/** Read one ref from loose files or `packed-refs`, the files backend git uses by default. */
function refSha(commonDir: string, gitDir: string, ref: string): string | undefined {
	const dirs = gitDir === commonDir ? [commonDir] : [commonDir, gitDir];
	for (const dir of dirs) {
		const raw = textOf(join(dir, ref))?.trim().split("\n")[0]?.trim();
		if (raw !== undefined && /^[0-9a-f]{40,64}$/i.test(raw)) return raw;
	}
	for (const dir of dirs) {
		const packed = textOf(join(dir, "packed-refs"));
		if (packed === undefined) continue;
		for (const line of packed.split("\n")) {
			if (line === "" || line.startsWith("#") || line.startsWith("^")) continue;
			const [sha, name] = line.trim().split(/\s+/, 2);
			if (sha !== undefined && name === ref && /^[0-9a-f]{40,64}$/i.test(sha)) return sha;
		}
	}
	return undefined;
}

/** A symref's target path when `content` is a `ref: ...` line. */
function symbolicTarget(content: string | undefined): string | undefined {
	const target = /^ref:[ \t]*(\S+)[ \t]*$/m.exec(content ?? "")?.[1];
	return target === undefined || target === "" ? undefined : target;
}

function localDefaultBranch(commonDir: string, gitDir: string): string | undefined {
	const dirs = gitDir === commonDir ? [commonDir] : [commonDir, gitDir];
	for (const dir of dirs) {
		const target = symbolicTarget(textOf(join(dir, "refs", "remotes", "origin", "HEAD")));
		const prefix = "refs/remotes/origin/";
		if (target?.startsWith(prefix)) {
			const name = target.slice(prefix.length);
			if (name !== "") return name;
		}
	}
	for (const name of ["main", "master"]) {
		if (refSha(commonDir, gitDir, `refs/heads/${name}`) !== undefined) return name;
	}
	return undefined;
}

/**
 * Read a repository's common facts from its files, spawning nothing.
 *
 * Answers `none` outside a repository and `unknown` whenever the layout is not a plain files-backend
 * checkout git must interpret — environment overrides, a bare store, an unreadable pointer or HEAD,
 * or a reftable store — so the caller falls back to the git runner instead of guessing. A linked
 * worktree resolves its own gitdir through the `.git` pointer and its shared refs through `commondir`.
 */
export function probeLocalRepository(cwd: string): LocalRepositoryProbe {
	if (process.env.GIT_DIR || process.env.GIT_WORK_TREE) return { kind: "unknown" };
	const marker = repositoryMarkerAt(cwd);
	if (marker === undefined) return insideRepository(cwd) ? { kind: "unknown" } : { kind: "none" };
	let gitDir = marker.path;
	if (marker.isFile) {
		const target = /^gitdir:[ \t]*(.+?)[ \t]*$/m.exec(textOf(marker.path) ?? "")?.[1];
		if (target === undefined || target === "") return { kind: "unknown" };
		gitDir = resolve(marker.root, target);
	}
	let commonDir = gitDir;
	const common = textOf(join(gitDir, "commondir"))?.trim();
	if (common !== undefined && common !== "") commonDir = resolve(gitDir, common);
	try {
		if (!statSync(gitDir).isDirectory() || !statSync(commonDir).isDirectory()) return { kind: "unknown" };
		gitDir = realpathSync.native(gitDir);
		commonDir = realpathSync.native(commonDir);
	} catch {
		return { kind: "unknown" };
	}
	if (existsSync(join(commonDir, "reftable")) || existsSync(join(gitDir, "reftable"))) return { kind: "unknown" };
	const head = textOf(join(gitDir, "HEAD"))?.trim();
	if (head === undefined || head === "") return { kind: "unknown" };
	let root: string;
	try {
		root = realpathSync.native(marker.root);
	} catch {
		return { kind: "unknown" };
	}
	const inWorktree =
		marker.isFile && basename(dirname(gitDir)) === "worktrees" && basename(dirname(dirname(gitDir))) === ".git";
	const defaultBranch = localDefaultBranch(commonDir, gitDir);
	const facts = {
		root,
		gitDir,
		commonDir,
		inWorktree,
		...(defaultBranch === undefined ? {} : { defaultBranch }),
	};
	if (head.startsWith("ref:")) {
		const ref = symbolicTarget(head);
		if (ref === undefined || !ref.startsWith("refs/heads/")) return { kind: "unknown" };
		const branch = ref.slice("refs/heads/".length);
		if (branch === "") return { kind: "unknown" };
		const sha = refSha(commonDir, gitDir, ref);
		return sha === undefined ? { kind: "unborn", ...facts, branch } : { kind: "repo", ...facts, branch, head: sha };
	}
	if (/^[0-9a-f]{40,64}$/i.test(head)) return { kind: "repo", ...facts, head };
	return { kind: "unknown" };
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
	if (repositoryMarkerAt(cwd) !== undefined) return true;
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
	return repositoryMarkerAt(cwd)?.isFile === true;
}
