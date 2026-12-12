/**
 * The paths `/open` lists while a person types one.
 *
 * The command's argument completion is the only list this extension owns, and it gets
 * `prefix` alone: no context, so no `ctx.cwd`. That leaves the worktree root reachable
 * through the environment the worktree extension publishes, which is what the caller
 * reads before calling here — this module takes the root it is handed and never looks
 * for one itself, so the suite can point it at any directory.
 *
 * The editor inserts `@` before a path and keeps it in the text, so a completion echoes
 * it back: one pick writes the whole argument, `@src/app.ts `, and `/open` unwraps that
 * with `normalizeTarget`. A directory ends the value in `/` rather than a space, so a
 * narrow list is narrowed once more instead of ending the argument.
 *
 * One directory is read per call, as the editor's own file search does: a tail narrows
 * the list the next keystroke, and a list capped at {@link MAX_ENTRIES} cannot flood a
 * terminal. A tail that would leave `root` is refused here rather than in the handler —
 * the completer is the one place a person can be pointed at a path the command would
 * then refuse.
 */

import { readdirSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { isInside } from "@gavin-hu/pi-bytefly/lib/base/path.ts";

/** One row of the argument list Pi draws under the editor. */
export interface PathCompletion {
	/** What one pick writes: the `@`, the path, then `/` for a directory or a space for a file. */
	value: string;
	/** What the row reads: the path alone. */
	label: string;
}

/** The directory listing `completePaths` reads through; a suite injects its own. */
export interface Listing {
	readdir(dir: string): Array<{ name: string; directory: boolean }>;
}

/** How many rows one directory may contribute. */
const MAX_ENTRIES = 50;

/** `@` marks the argument as a file mention; the command strips it again before resolving. */
const MENTION = "@";

/** The quote a path with a space is written in, so the space cannot end the argument. */
const QUOTE = '"';

/** The readdir the command uses, following a symlink far enough to know if it is a directory. */
const FS_LISTING: Listing = {
	readdir(dir) {
		return readdirSync(dir, { withFileTypes: true }).map((entry) => {
			let directory = entry.isDirectory();
			if (entry.isSymbolicLink()) {
				try {
					directory = statSync(join(dir, entry.name)).isDirectory();
				} catch {
					directory = false;
				}
			}
			return { name: entry.name, directory };
		});
	},
};

/** The separator a typed path last ended a directory with, or -1. */
function lastSeparator(text: string): number {
	return Math.max(text.lastIndexOf(sep), text.lastIndexOf("/"));
}

/** A completed path as one argument writes it: quoted when a space would otherwise split it. */
function mention(path: string): string {
	return path.includes(" ") ? `${MENTION}${QUOTE}${path}${QUOTE}` : `${MENTION}${path}`;
}

/**
 * Complete the path under `root` that `prefix` has begun.
 *
 * `prefix` is the argument text after `/open` with any leading flag already removed, so
 * the caller owns the flag and its own spelling; what comes back is one argument's worth
 * of text. Nothing is listed for a prefix that starts with `-` (a flag is not a path) or
 * for a directory outside `root`.
 */
export function completePaths(root: string, prefix: string, listing: Listing = FS_LISTING): PathCompletion[] {
	const typed = prefix.trim();
	// A leading quote is the editor's, not part of the name: a path being typed is quoted
	// from its first character, and the closing quote is what the completion writes.
	const unquoted = typed.replace(/^["']/, "").replace(/["']$/, "");
	const partial = unquoted.startsWith(MENTION) ? unquoted.slice(MENTION.length) : unquoted;
	if (partial.startsWith("-")) return [];

	const base = resolve(root);
	const cut = lastSeparator(partial);
	const parent = cut >= 0 ? partial.slice(0, cut + 1) : "";
	const tail = cut >= 0 ? partial.slice(cut + 1) : partial;
	const dir = parent ? resolve(base, parent) : base;
	if (!isInside(base, dir)) return [];

	let entries: Array<{ name: string; directory: boolean }>;
	try {
		entries = listing.readdir(dir);
	} catch {
		return [];
	}

	const showDotted = tail.startsWith(".");
	const named = entries
		.filter((entry) => (showDotted || !entry.name.startsWith(".")) && entry.name.startsWith(tail))
		.sort((left, right) => left.name.localeCompare(right.name))
		.slice(0, MAX_ENTRIES);

	return named.map((entry) => {
		const path = `${parent}${entry.name}`;
		return {
			value: entry.directory ? `${mention(path)}/` : `${mention(path)} `,
			label: entry.directory ? `${path}/` : path,
		};
	});
}
