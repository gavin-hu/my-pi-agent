/**
 * The per-repository storage key that outlives one checkout.
 *
 * Two extensions file state by repository — `session-bus` its sessions, mail, and
 * claims, `plan` its plans — and both must resolve the same key from any
 * worktree, so a plan approved in `.pi/worktrees/x` is the same plan from the
 * main checkout. The key is the repository's *common* git directory, which every
 * worktree of that repository shares; outside a repository the project root is the
 * identity — the nearest ancestor naming a project marker, else the working directory.
 *
 * Hashing keeps a mail directory, a claims directory, and a plans directory short
 * enough to read and safe on every filesystem, while staying unique per
 * repository.
 */

import { createHash } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { resolveEffectiveCwd } from "../../host/worktree.ts";
import type { RepoHint } from "../../host/git/index.ts";

/** Hex characters kept from the digest: collision-free in practice and short enough for a path. */
export const REPO_KEY_LENGTH = 12;

/** The key for one identity string, hashed and shortened. */
export function repoKeyOf(value: string): string {
	return createHash("sha256").update(canonical(value)).digest("hex").slice(0, REPO_KEY_LENGTH);
}

/**
 * One path, one spelling.
 *
 * git prints the path it was told to work from, so a repository reached through a
 * symlinked prefix reports a different common dir for the same repository. Two
 * spellings would file one repository's plans and claims under two keys, so the
 * real path is what gets hashed; a path that cannot be resolved keeps its own
 * spelling rather than failing.
 */
function canonical(value: string): string {
	try {
		return realpathSync.native(value);
	} catch {
		return value;
	}
}

/** The files that mark a project root outside git, in the order a directory is tested for them. */
export const PROJECT_MARKERS = [".pi/bytefly.json", "package.json", "pyproject.toml", "Cargo.toml", "go.mod"] as const;

/**
 * The project root containing `cwd` when git does not answer: the nearest ancestor naming a
 * {@link PROJECT_MARKERS} file, else `cwd` itself. The walk stops at the home directory and at the
 * filesystem root, so a session below neither walks all the way up.
 */
export function projectRootOf(cwd: string): string {
	const start = resolve(cwd);
	const home = canonical(homedir());
	let dir = start;
	for (;;) {
		if (PROJECT_MARKERS.some((marker) => existsSync(join(dir, marker)))) return dir;
		const parent = dirname(dir);
		if (parent === dir || dir === home) return start;
		dir = parent;
	}
}

/** A resolved repository identity. */
export interface RepoKey {
	/** Absolute repository root, or the project root when git did not answer. */
	root: string;
	/** The shared key, derived from the common git directory. */
	key: string;
	/**
	 * Whether git resolved the repository. A caller that needs a *project-local*
	 * location branches on this; one that only needs a stable directory does not.
	 */
	fromGit: boolean;
	/**
	 * Where the repository keeps its project settings: the checkout's root, which is the
	 * parent of the common git directory.
	 *
	 * A worktree's {@link RepoKey.root} is the worktree, and the project document there is not
	 * tracked — `.pi/.gitignore` is the one file of `.pi/` a worktree materialises — so the settings
	 * a repository states live in the checkout both trees share. Outside git, or when the common
	 * directory is not a `.git` (a bare repository, a submodule's store), this is
	 * {@link RepoKey.root} — the nearest answer that exists.
	 */
	settingsRoot: string;
}

/**
 * The repository's settings root for a working directory: the checkout a config read or write
 * targets.
 *
 * The cwd a command receives is the session's, which in a worktree is the worktree — where
 * `.pi/bytefly.json` is not tracked, so a document written there is one nothing reads. Settings
 * are the repository's, so a command that reads one and then writes it, and a surface that only
 * reads it, all resolve the same root the board's store does.
 */
export async function settingsRootFor(pi: Pick<ExtensionAPI, "exec">, cwd: string): Promise<string> {
	return (await repoKeyFor(pi, resolveEffectiveCwd(cwd))).settingsRoot;
}

/**
 * The checkout a common git directory belongs to, or `root` when it names no `.git`.
 *
 * One question, because the two answers are different trees: a linked worktree's common dir is
 * the main checkout's `.git`, whose parent is the checkout. A bare repository's common dir, or a
 * submodule's store, is not a `.git` — there the working root is the only place settings can be.
 */
function settingsRootOf(common: string | undefined, root: string): string {
	return common !== undefined && basename(common) === ".git" ? dirname(common) : root;
}

/** The key the repository memo lives under on the extension's host object. */
const REPO_MEMO_KEY = Symbol.for("@gavin-hu/my-pi-agent/repo-memo");

/** The memo maps kept on one host object, never at module scope. */
interface RepoMemo {
	keys: Map<string, Promise<RepoKey>>;
	ids: Map<string, Promise<RepoIdentity>>;
}

/** A host with this module's memo on it. */
type RepoHost = Pick<ExtensionAPI, "exec"> & { [REPO_MEMO_KEY]?: RepoMemo };

function memoOf(host: Pick<ExtensionAPI, "exec">): RepoMemo {
	const writable = host as RepoHost;
	writable[REPO_MEMO_KEY] ??= { keys: new Map(), ids: new Map() };
	return writable[REPO_MEMO_KEY];
}

/** One load per key, remembered only while the answer stays worth keeping. */
function remember<T>(
	cache: Map<string, Promise<T>>,
	key: string,
	load: () => Promise<T>,
	keep: (value: T) => boolean,
): Promise<T> {
	const cached = cache.get(key);
	if (cached !== undefined) return cached;
	const pending = load().then(
		(value) => {
			if (!keep(value) && cache.get(key) === pending) cache.delete(key);
			return value;
		},
		(error: unknown) => {
			if (cache.get(key) === pending) cache.delete(key);
			throw error;
		},
	);
	cache.set(key, pending);
	return pending;
}

/**
 * Forget the repository memo for one host, or one working directory's entries.
 *
 * A session can initialize a repository or create its baseline commit while running; consumers that
 * resolved the old no-git or unborn answer must not keep filing stores under it.
 */
export function clearRepoMemo(pi: Pick<ExtensionAPI, "exec">, cwd?: string): void {
	const memo = (pi as RepoHost)[REPO_MEMO_KEY];
	if (memo === undefined) return;
	if (cwd === undefined) {
		memo.keys.clear();
		memo.ids.clear();
		return;
	}
	const prefix = `${canonical(cwd)}\u0000`;
	for (const cache of [memo.keys, memo.ids]) {
		for (const key of cache.keys()) if (key.startsWith(prefix)) cache.delete(key);
	}
}

/** The memo key: canonical root, plus the hint that decides whether git may be asked at all. */
function memoKey(cwd: string, hint: RepoHint | undefined): string {
	const mode = hint?.fromGit === false ? "no-git" : hint?.fromGit === true ? "git" : "probe";
	return `${canonical(cwd)}\u0000${mode}`;
}

/** The identity outside a repository, or when a seam said `fromGit: false`: its project root. */
function noGitKey(cwd: string): RepoKey {
	const root = projectRootOf(cwd);
	return { root, key: repoKeyOf(root), settingsRoot: root, fromGit: false };
}

/**
 * The keys a store could have been filed under before this checkout was a project at a stable root:
 * the working directory itself, the repository's root and settings root, and the root's project marker.
 *
 * A pre-git store lives at `repos/local-<key>/`; adoption tries each of these against the git identity
 * so a plan written before `git init` is not stranded under the directory it happened to be written in.
 */
export function preGitPathKeys(
	cwd: string,
	repo: Pick<RepoKey, "root"> & Partial<Pick<RepoKey, "settingsRoot">>,
): string[] {
	const roots = [cwd, repo.root, repo.settingsRoot ?? repo.root, projectRootOf(repo.root)];
	return [...new Set(roots.map((path) => repoKeyOf(path)))];
}

/**
 * Resolve the repository identity for `cwd`, memoized per host and canonical root.
 *
 * Never throws: without git, or when a git call fails, the working directory is
 * the identity — which is what a caller outside a repository wants anyway. A root with no `.git`
 * ancestor and no `fromGit: true` hint never spawns git, and `fromGit: false` skips every spawn.
 */
export async function repoKeyFor(pi: Pick<ExtensionAPI, "exec">, cwd: string, hint?: RepoHint): Promise<RepoKey> {
	const memo = memoOf(pi);
	return remember(
		memo.keys,
		memoKey(cwd, hint),
		() => resolveKey(pi, cwd, hint),
		(result) => result.fromGit,
	);
}

async function resolveKey(pi: Pick<ExtensionAPI, "exec">, cwd: string, hint: RepoHint | undefined): Promise<RepoKey> {
	if (hint?.fromGit === false) return noGitKey(cwd);
	try {
		const { createExecRunner, gitCommonDir, insideRepository, probeLocalRepository, repoRoot } = await import(
			"../../host/git/index.ts"
		);
		if (hint?.fromGit !== true && !insideRepository(cwd)) return noGitKey(cwd);
		const local = probeLocalRepository(cwd);
		if (local.kind === "none") return noGitKey(cwd);
		if (local.kind === "repo" || local.kind === "unborn") {
			return {
				root: local.root,
				key: repoKeyOf(local.commonDir),
				settingsRoot: settingsRootOf(local.commonDir, local.root),
				fromGit: true,
			};
		}
		const run = createExecRunner(pi);
		const [common, root] = await Promise.all([gitCommonDir(run, cwd), repoRoot(run, cwd)]);
		if (root)
			return { root, key: repoKeyOf(common ?? root), settingsRoot: settingsRootOf(common, root), fromGit: true };
	} catch {
		// Fall through: no git, or a git call that failed, is the same answer here.
	}
	return noGitKey(cwd);
}

// --- The identity two machines share -----------------------------------------

/**
 * The prefixes the two key spaces hash, so a digest from one can never be read as the other.
 *
 * `repoKeyOf` hashes a bare path and keeps doing so — prefixing it would move every store on
 * every machine, and moving stores is #771's job. The sharing ids carry their own prefix instead.
 */
const REMOTE_PREFIX = "remote:";
const ROOT_COMMIT_PREFIX = "root:";

/**
 * A remote URL reduced to the one string two machines can agree on.
 *
 * `git@host:owner/repo.git`, `ssh://git@host/owner/repo` and `https://host/owner/repo/` name one
 * repository, so the scheme, any credentials, a port, a trailing `.git` and the surrounding
 * slashes go, and the host's case is lowered because a host is case-insensitive. The path's case
 * is kept, because a path is not. A remote that names no host — a local path, `file:///srv/x` —
 * has no answer: it is one machine's, and `undefined` says so rather than inventing an id.
 */
export function normalizeRemoteUrl(url: string): string | undefined {
	const text = url.trim();
	if (text === "") return undefined;
	// git's scp-like shorthand: `[user@]host:owner/repo`, with no scheme and no slashes.
	const scp = /^(?:[^@/]+@)?([^:/]+):(?!\/\/)(.+)$/.exec(text);
	if (scp?.[1] !== undefined && scp[2] !== undefined) return hostAndPath(scp[1], scp[2]);
	// `scheme://[user@]host[:port][/owner/repo]`, any scheme git accepts.
	const scheme = /^[a-z][a-z0-9+.-]*:\/\/(?:[^@/]+@)?([^/]+)(\/.*)?$/i.exec(text);
	if (scheme?.[1] !== undefined) return hostAndPath(scheme[1], scheme[2] ?? "");
	return undefined;
}

/** `host/owner/repo`: a lowered host without its port, and a path without slashes or `.git`. */
function hostAndPath(host: string, rest: string): string | undefined {
	const hostname = host.toLowerCase().split(":")[0] ?? "";
	const path = rest
		.replace(/^\/+/, "")
		.replace(/\/+$/, "")
		.replace(/\.git$/i, "");
	if (hostname === "" || path === "") return undefined;
	return `${hostname}/${path}`;
}

/**
 * The id a remote names, or `undefined` when it names no host to agree on.
 *
 * The digest is {@link repoKeyOf}'s — one body for "hash an identity string" — with the remote
 * prefix in the preimage, which is what keeps this id out of the path key's space.
 */
export function repoIdOf(url: string): string | undefined {
	const normalized = normalizeRemoteUrl(url);
	return normalized === undefined ? undefined : repoKeyOf(`${REMOTE_PREFIX}${normalized}`);
}

/** The id a root commit names: the fallback for a repository with no remote, prefixed the same way. */
export function rootCommitIdOf(sha: string): string {
	return repoKeyOf(`${ROOT_COMMIT_PREFIX}${sha.trim().toLowerCase()}`);
}

/** Which rung of the chain answered. */
export type RepoIdentitySource = "remote" | "root-commit" | "none";

/** A repository's cross-machine identity. */
export interface RepoIdentity {
	/** The id both machines compute; absent when this repository has neither a remote nor a commit. */
	id?: string;
	source: RepoIdentitySource;
	/** The remote as git spelled it, when one answered. */
	remote?: string;
}

/**
 * Resolve the identity a store may be shared under: the remote, else the first root commit, else
 * nothing.
 *
 * Kept out of `repoKeyFor` on purpose: that answers every caller on the start path, and two more
 * git calls per resolution is what a store that is already local must not pay. A git that cannot
 * start, a repository with no remote and an unborn history all answer the same way — `none` —
 * which is the one state #770 and #771 have to branch on rather than invent an id for.
 *
 * Memoized per host and canonical root, and gated by the same probe as `repoKeyFor`: a directory
 * outside a repository, or a seam saying `fromGit: false`, answers `none` with no git spawn.
 */
export async function repoIdFor(pi: Pick<ExtensionAPI, "exec">, cwd: string, hint?: RepoHint): Promise<RepoIdentity> {
	const memo = memoOf(pi);
	return remember(
		memo.ids,
		memoKey(cwd, hint),
		() => resolveId(pi, cwd, hint),
		(result) => result.id !== undefined,
	);
}

async function resolveId(
	pi: Pick<ExtensionAPI, "exec">,
	cwd: string,
	hint: RepoHint | undefined,
): Promise<RepoIdentity> {
	if (hint?.fromGit === false) return { source: "none" };
	try {
		const { createExecRunner, insideRepository, remoteUrl, rootCommit } = await import("../../host/git/index.ts");
		if (hint?.fromGit !== true && !insideRepository(cwd)) return { source: "none" };
		const run = createExecRunner(pi);
		const remote = await remoteUrl(run, cwd);
		const fromRemote = remote === undefined ? undefined : repoIdOf(remote);
		// A remote that names no host (a local path) is not an identity: fall to the history.
		if (fromRemote !== undefined) return { id: fromRemote, source: "remote", remote };
		const root = await rootCommit(run, cwd);
		if (root !== undefined) return { id: rootCommitIdOf(root), source: "root-commit" };
	} catch {
		// A git that cannot start is the same answer as a repository with neither.
	}
	return { source: "none" };
}

// --- Where a repository's state lives ---------------------------------------

/**
 * The one directory a sync client is pointed at: `<agent-dir>/repos`.
 *
 * The layout lives here rather than in a module of its own because identity and location are one
 * question — which repository is this, and where does its state go — and because a new module is
 * one more evaluation for every entry that already pays for this one, against a count that may
 * only fall.
 */
export function reposRoot(agentDir: string): string {
	return join(agentDir, "repos");
}

/** One store of one repository: `<agent-dir>/repos/<id>/<name>`. */
export function repoStoreDir(agentDir: string, id: string, name: string): string {
	return join(reposRoot(agentDir), id, name);
}

/**
 * The flat store a concept had before `<agent-dir>/repos/`: `<agent-dir>/<concept>`, when the given
 * store sits under `<agent-dir>/repos/<id>/<concept>`; `undefined` for any other path. One layout
 * owner, so no concept re-derives the grammar with `dirname(dirname(...))` and `basename`.
 */
export function legacyFlatStore(storeDir: string, concept: string): string | undefined {
	const repos = dirname(dirname(storeDir));
	return basename(repos) === "repos" ? join(dirname(repos), concept) : undefined;
}

/**
 * The directory name a store is filed under.
 *
 * A directory with no remote and no commit has no identity another machine can compute, so it is
 * filed as `local-<pathKey>`: it still moves once, into the one layout, and the prefix keeps it
 * out of any real id's space — no other host computes that key, so the directory is inert there.
 */
export function storeIdOf(identity: Pick<RepoIdentity, "id">, pathKey: string): string {
	return identity.id ?? `local-${pathKey}`;
}
