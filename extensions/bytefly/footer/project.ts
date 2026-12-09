/**
 * The repository's own name, read off frame.
 *
 * Row 1 names where the session's work lands, and the outermost fact there is *which repository* it
 * lands in: at the main checkout's root nothing else in the window says it, and the `Where` rail draws
 * only when the session is away from that root.
 *
 * The name is the **main checkout's** directory, never `ctx.cwd`'s: in a worktree the directory is the
 * worktree's own name (`1562-footer-project`), which names nothing a reader wants. The anchor is
 * [`where/anchor.ts`](../where/anchor.ts)'s — the same read the rail above the editor resolves, cached
 * there per directory — so the two surfaces cannot name two different repositories, and the cell costs
 * one process the first time a directory is seen and none afterwards. A frame only ever asks this
 * reader for the word it already holds: nothing the bar renders may spawn git.
 *
 * A failed read is not a blank cell. The last name stands, because "cannot tell" and "no repository"
 * would otherwise flip the cell on and off every time git was slow.
 *
 * The module loads by `import()` from the footer's install, so the entry pays for it only once a
 * terminal has a bar to draw.
 */

import { basename } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { createAnchor, realPath } from "../where/anchor.ts";

/** Host seams, injected by the composition root and by tests. */
export interface ProjectDeps {
	/**
	 * The main checkout's root for `cwd`, or `undefined` when nothing can name one.
	 *
	 * Absent, this asks [`anchor.ts`](../where/anchor.ts), whose default read is git's own
	 * `worktree list`: the repository's directory prints first, and a worktree lists itself after it.
	 */
	read?: (cwd: string) => Promise<string | undefined>;
}

/** What the footer asks this for: the word to draw, and the moment to look again. */
export interface ProjectReader {
	/** The name to draw: the last read's basename, or `null` before one lands and outside a repository. */
	name(): string | null;
	/** Re-read when the session's directory moved; `true` when the drawn name changed. */
	sync(ctx: ExtensionContext): Promise<boolean>;
	/** Forget the name and the directory it was read for, so the next session reads its own. */
	clear(): void;
}

export function createProjectReader(pi: Pick<ExtensionAPI, "exec">, deps: ProjectDeps = {}): ProjectReader {
	const anchor = createAnchor(pi, { resolve: deps.read });
	let name: string | null = null;
	/** The directory the last successful read answered for; `undefined` means nothing has answered. */
	let readFor: string | undefined;

	return {
		name: () => name,
		sync: async (ctx) => {
			const cwd = realPath(ctx.cwd);
			if (readFor === cwd) return false;
			const before = name;
			const root = await anchor.for(cwd);
			// A failed read answers with the root the anchor already had and leaves the directory
			// unanswered, so the cell keeps its word and the next turn asks again.
			if (anchor.answeredFor() !== cwd) return false;
			readFor = cwd;
			name = root === undefined ? null : basename(root) || null;
			return name !== before;
		},
		clear: () => {
			name = null;
			readFor = undefined;
			anchor.forget();
		},
	};
}
