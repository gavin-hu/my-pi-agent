/**
 * The real path of a target, and whether it still sits inside a root once symlinks resolve.
 *
 * Two answers, and both are the machine's: resolving a link is `node:fs`, so this module belongs to
 * `host/` while `base/path.ts` keeps the string comparison they are built on. Every guard that keeps a
 * tool call inside the tree it names reads the pair — the worktree's escape rule, the write gate's
 * hint, the session bus's root — so one implementation answers all of them (#1104).
 */

import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { isInside } from "../base/path.ts";

/**
 * Real path of `path`, resolving symlinks in the deepest existing ancestor even when the leaf does
 * not exist yet.
 */
export function realPathOfNearest(path: string): string {
	const absolute = resolve(path);
	const missing: string[] = [];
	let current = absolute;
	while (!existsSync(current)) {
		const parent = dirname(current);
		if (parent === current) return absolute;
		missing.unshift(basename(current));
		current = parent;
	}
	try {
		return join(realpathSync.native(current), ...missing);
	} catch {
		return absolute;
	}
}

/** Whether `target` stays inside `root` once symlinks are resolved. */
export function isInsideReal(root: string, target: string): boolean {
	return isInside(realPathOfNearest(root), realPathOfNearest(target));
}
