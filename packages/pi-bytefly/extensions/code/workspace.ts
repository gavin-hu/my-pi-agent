/**
 * Checkout and index resolution for the `code` extension.
 *
 * CodeGraph finds the nearest index above the query path, which is wrong for a linked
 * worktree inside the main checkout: the main index describes another branch. The
 * effective root therefore resolves to the linked worktree root when there is one, and
 * a linked worktree uses only an index under that root; the main checkout keeps
 * CodeGraph's nearest-index behavior for subdirectories.
 *
 * The index directory name follows CodeGraph's own rules: `CODEGRAPH_DIR` when it is a
 * valid plain name, `.codegraph` normally, and `.codegraph-wsl` on a WSL2 Windows drive
 * unless `.codegraph` already holds the database. Pure filesystem checks: no spawns, no
 * Pi, no writes.
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, posix, resolve } from "node:path";
import { linkedWorktreeCheckout, resolveEffectiveCwd } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";

/** The default directory CodeGraph keeps inside a project root. */
export const CODEGRAPH_DIR = ".codegraph";

/** The directory CodeGraph uses for a project on a WSL2 Windows drive. */
export const CODEGRAPH_WSL_DIR = ".codegraph-wsl";

/** The database file that marks an initialized CodeGraph project. */
export const CODEGRAPH_DB = "codegraph.db";

export interface CodegraphLayoutOptions {
	/** Environment to read `CODEGRAPH_DIR`, WSL markers and custom paths from; defaults to process.env. */
	env?: NodeJS.ProcessEnv;
	/** Platform for the WSL decision; defaults to process.platform. */
	platform?: NodeJS.Platform;
}

interface LayoutProbe {
	env: NodeJS.ProcessEnv;
	platform: NodeJS.Platform;
	wsl: boolean;
}

function detectWsl(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): boolean {
	if (platform !== "linux") return false;
	if (env.WSL_DISTRO_NAME || env.WSL_INTEROP) return true;
	try {
		const version = readFileSync("/proc/version", "utf8").toLowerCase();
		return version.includes("microsoft") || version.includes("wsl");
	} catch {
		return false;
	}
}

function isWindowsDriveMount(root: string): boolean {
	return /^\/mnt\/[a-z](\/|$)/i.test(posix.resolve(root));
}

function probeOf(options: CodegraphLayoutOptions = {}): LayoutProbe {
	const env = options.env ?? process.env;
	const platform = options.platform ?? process.platform;
	return { env, platform, wsl: detectWsl(env, platform) };
}

function dirNameFor(root: string, probe: LayoutProbe): string {
	const raw = probe.env.CODEGRAPH_DIR?.trim();
	if (raw) {
		const invalid = raw === "." || raw.includes("..") || raw.includes("/") || raw.includes("\\") || isAbsolute(raw);
		return invalid ? CODEGRAPH_DIR : raw;
	}
	if (!probe.wsl || !isWindowsDriveMount(root)) return CODEGRAPH_DIR;
	try {
		if (statSync(posix.join(root, CODEGRAPH_WSL_DIR)).isDirectory()) return CODEGRAPH_WSL_DIR;
	} catch {
		// Not present yet; choose by the database below.
	}
	if (existsSync(posix.join(root, CODEGRAPH_DIR, CODEGRAPH_DB))) return CODEGRAPH_DIR;
	return CODEGRAPH_WSL_DIR;
}

/** The directory name CodeGraph resolves inside `root`, following the CLI's own rules. */
export function codegraphDirNameFor(root: string, options: CodegraphLayoutOptions = {}): string {
	return dirNameFor(root, probeOf(options));
}

function indexPathFor(root: string, probe: LayoutProbe): string {
	const dir = dirNameFor(root, probe);
	return probe.platform === "win32" ? join(root, dir, CODEGRAPH_DB) : posix.join(root, dir, CODEGRAPH_DB);
}

/** The index path for one root. */
export function indexPath(root: string, options: CodegraphLayoutOptions = {}): string {
	return indexPathFor(root, probeOf(options));
}

function hasIndexAtWith(root: string, probe: LayoutProbe): boolean {
	try {
		return statSync(indexPathFor(root, probe)).isFile();
	} catch {
		return false;
	}
}

/** Whether `root` itself holds a CodeGraph database file. */
export function hasIndexAt(root: string, options: CodegraphLayoutOptions = {}): boolean {
	return hasIndexAtWith(root, probeOf(options));
}

/**
 * The root of the linked worktree `path` sits in, or `undefined` for the main checkout.
 *
 * Walks up to the nearest `.git` marker; a linked worktree's marker is the pointer file
 * `linkedWorktreeCheckout` understands. An ordinary checkout's `.git` directory stops the
 * walk with no linked root, so a subdirectory in the main checkout is never mistaken for
 * a worktree.
 */
export function linkedWorktreeRoot(path: string): string | undefined {
	let dir = resolve(path);
	for (;;) {
		if (linkedWorktreeCheckout(dir) !== undefined) return dir;
		if (existsSync(join(dir, ".git"))) return undefined;
		const parent = dirname(dir);
		if (parent === dir) return undefined;
		dir = parent;
	}
}

function nearestIndexRootWith(start: string, probe: LayoutProbe): string | undefined {
	let dir = resolve(start);
	for (;;) {
		if (hasIndexAtWith(dir, probe)) return dir;
		const parent = dirname(dir);
		if (parent === dir) return undefined;
		dir = parent;
	}
}

/** The nearest ancestor of `start` holding a CodeGraph database, including `start`. */
export function nearestIndexRoot(start: string, options: CodegraphLayoutOptions = {}): string | undefined {
	return nearestIndexRootWith(start, probeOf(options));
}

/**
 * The checkout root that owns `path`: the nearest ancestor carrying a `.git` marker
 * (directory or linked-worktree file), else `path` itself when it is not in a checkout.
 * Initializing from a main-checkout subdirectory targets this root, not a nested index.
 */
export function checkoutRootOf(path: string): string {
	const start = resolve(path);
	let dir = start;
	for (;;) {
		if (existsSync(join(dir, ".git"))) return dir;
		const parent = dirname(dir);
		if (parent === dir) return start;
		dir = parent;
	}
}

export interface WorkspaceInfo {
	/** `resolveEffectiveCwd(cwd)`: the active worktree root when isolated, else the session cwd. */
	effectiveRoot: string;
	/** The root passed to CodeGraph: the linked worktree root, else the effective root. */
	queryRoot: string;
	/** Whether the session is in a linked worktree. */
	linkedWorktree: boolean;
	/** Where CodeGraph's index lives, when a usable local/nearest index exists. */
	indexRoot?: string;
}

/** Resolve the checkout, query root and index presence for one session cwd. */
export function inspectWorkspace(cwd: string, options: CodegraphLayoutOptions = {}): WorkspaceInfo {
	const probe = probeOf(options);
	const effectiveRoot = resolveEffectiveCwd(cwd);
	const worktreeRoot = linkedWorktreeRoot(effectiveRoot);
	if (worktreeRoot !== undefined) {
		const indexRoot = hasIndexAtWith(worktreeRoot, probe) ? worktreeRoot : undefined;
		return {
			effectiveRoot,
			queryRoot: worktreeRoot,
			linkedWorktree: true,
			...(indexRoot === undefined ? {} : { indexRoot }),
		};
	}
	const indexRoot = nearestIndexRootWith(effectiveRoot, probe);
	return {
		effectiveRoot,
		queryRoot: effectiveRoot,
		linkedWorktree: false,
		...(indexRoot === undefined ? {} : { indexRoot }),
	};
}

/** The root a `code` query names, matching the key the manager and dirty marks use. */
export function queryRootOf(cwd: string): string {
	return inspectWorkspace(cwd).queryRoot;
}
