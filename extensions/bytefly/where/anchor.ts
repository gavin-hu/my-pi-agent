/**
 * The main checkout's root — the one anchor two surfaces share.
 *
 * A session works under a repository rather than under the directory it happens to sit in: the
 * `Where` rail compares the live directory against this root to decide whether it draws at all, and
 * the footer names the repository by its last segment. Both need the same answer, so both ask here.
 *
 * The anchor costs a process — `git worktree list --porcelain`, whose first entry is the repository's
 * own directory and never the worktree the session is in — so it is read once per directory and kept:
 * a frame asks {@link AnchorReader.peek} and pays nothing, and a session that moves re-reads at the
 * moment a run settles ({@link AnchorReader.for} with the directory it moved to).
 *
 * A failed read is not a blank answer. The last root stands, because "cannot tell" and "no repository"
 * would otherwise flip a rail and a footer cell on and off every time git was slow; only a successful
 * read marks the directory as answered, so a failure is retried rather than remembered.
 */

import { realpathSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { worktrees } from "../../../lib/host/git/read.ts";
import { createExecRunner } from "../../../lib/host/git/runner.ts";

/** Host seams, injected by the composition root and by tests. */
export interface AnchorDeps {
	/**
	 * The main checkout's root for `cwd`, or `undefined` when nothing can name it.
	 *
	 * Absent, this asks git once: `git worktree list` prints the repository's own directory first,
	 * which is the anchor — the worktree a session sits in lists itself second.
	 */
	resolve?: (cwd: string) => Promise<string | undefined>;
}

/** The shared anchor: one read per directory, and the last answer when a read fails. */
export interface AnchorReader {
	/** The main checkout's root for `cwd`, read if this directory has not been answered yet. */
	for(cwd: string): Promise<string | undefined>;
	/** The last root read, or `undefined` before one landed — what a frame draws from. */
	peek(): string | undefined;
	/**
	 * The directory the last *successful* read answered for.
	 *
	 * A caller that must tell "no repository here" from "git did not answer" compares this with the
	 * directory it asked about: both leave {@link peek} at `undefined` on a first read, and only the
	 * answer marks the directory, so a failure is retried rather than remembered.
	 */
	answeredFor(): string | undefined;
	/** Forget the root and the directory it was read for. */
	forget(): void;
}

/** A path with its symlinks resolved, or the string as given when it cannot be. */
export function realPath(path: string): string {
	try {
		return realpathSync.native(path);
	} catch {
		return path;
	}
}

/** The production resolver: the first working tree of the repository containing `cwd`. */
function gitAnchor(pi: Pick<ExtensionAPI, "exec">): (cwd: string) => Promise<string | undefined> {
	return async (cwd) => {
		const entries = await worktrees(createExecRunner(pi), cwd);
		const main = entries[0]?.path;
		return main === undefined ? undefined : realPath(main);
	};
}

export function createAnchor(pi: Pick<ExtensionAPI, "exec">, deps: AnchorDeps = {}): AnchorReader {
	const resolve = deps.resolve ?? gitAnchor(pi);
	/** The anchor the last successful read answered; `undefined` means nothing answered yet. */
	let mainRoot: string | undefined;
	/** The directory the anchor was read for, so a session that has not moved pays no process. */
	let resolvedFor: string | undefined;

	return {
		for: async (cwd) => {
			if (resolvedFor !== cwd) {
				try {
					mainRoot = await resolve(cwd);
					// Marked only on success, so a failed read is retried rather than remembered.
					resolvedFor = cwd;
				} catch {
					// Keep the last answer: a failed read is not a moved session.
				}
			}
			return mainRoot;
		},
		peek: () => mainRoot,
		answeredFor: () => resolvedFor,
		forget: () => {
			mainRoot = undefined;
			resolvedFor = undefined;
		},
	};
}
