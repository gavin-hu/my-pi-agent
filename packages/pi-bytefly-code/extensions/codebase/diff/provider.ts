/**
 * What the browse page reads from git: the checked-out branch, and one comparison's change list.
 *
 * Provider interfaces only, over the comparison vocabulary, so the page contract can name them
 * without depending on the git implementation.
 */

import type { DiffMode } from "./modes.ts";
import type { ChangedFile } from "./status.ts";

export interface GitStatus {
	/** Checked-out branch, when HEAD is attached. */
	branch?: string;
	/** Short object id, when HEAD is detached. */
	head?: string;
}

export type GitStatusProvider = () => Promise<GitStatus | undefined>;

/** One comparison scope's change list. */
export interface DiffList {
	/**
	 * The comparison the numbers were taken in, which is not always the one asked for: with no commit
	 * yet, `head` falls to the index when anything is staged and to the working tree when nothing is
	 * (`git diff HEAD` cannot run at all). A page that links to this list opens the comparison it
	 * names.
	 */
	mode: DiffMode;
	files: ChangedFile[];
	/** `git diff --stat` output for the scope, or an empty string. */
	stat: string;
	/** Added lines in the scope. */
	insertions: number;
	/** Removed lines in the scope. */
	deletions: number;
}

/**
 * The change list for the browse pages. Like `createGitStatus`, it never
 * throws: a non-repository, a failed git call, or a timeout yields `undefined`,
 * and the page simply omits the change chrome.
 */
export interface GitDiffProvider {
	list(mode: DiffMode): Promise<DiffList | undefined>;
}
