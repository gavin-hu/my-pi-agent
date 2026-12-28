/**
 * Checkout and index resolution for the `code` extension.
 *
 * CodeGraph finds the nearest `.codegraph/` above the query path, which is wrong for
 * a linked worktree inside the main checkout: the main index describes another branch.
 * The effective root therefore resolves to the linked worktree root when there is one,
 * and a linked worktree uses only an index under that root; the main checkout keeps
 * CodeGraph's nearest-index behavior for subdirectories.
 *
 * Pure filesystem checks: no spawns, no Pi, no writes.
 */

import { existsSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { linkedWorktreeCheckout, resolveEffectiveCwd } from "@gavin-hu/pi-bytefly/lib/host/env.ts";

/** The directory CodeGraph keeps inside a project root. */
export const CODEGRAPH_DIR = ".codegraph";

/** The database file that marks an initialized CodeGraph project. */
export const CODEGRAPH_DB = "codegraph.db";

/** The index path for one root. */
export function indexPath(root: string): string {
	return join(root, CODEGRAPH_DIR, CODEGRAPH_DB);
}

/** Whether `root` itself holds a CodeGraph database file. */
export function hasIndexAt(root: string): boolean {
	try {
		return statSync(indexPath(root)).isFile();
	} catch {
		return false;
	}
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

/** The nearest ancestor of `start` holding a `.codegraph/codegraph.db`, including `start`. */
export function nearestIndexRoot(start: string): string | undefined {
	let dir = resolve(start);
	for (;;) {
		if (hasIndexAt(dir)) return dir;
		const parent = dirname(dir);
		if (parent === dir) return undefined;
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
export function inspectWorkspace(cwd: string): WorkspaceInfo {
	const effectiveRoot = resolveEffectiveCwd(cwd);
	const worktreeRoot = linkedWorktreeRoot(effectiveRoot);
	if (worktreeRoot !== undefined) {
		const indexRoot = hasIndexAt(worktreeRoot) ? worktreeRoot : undefined;
		return {
			effectiveRoot,
			queryRoot: worktreeRoot,
			linkedWorktree: true,
			...(indexRoot === undefined ? {} : { indexRoot }),
		};
	}
	const indexRoot = nearestIndexRoot(effectiveRoot);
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
