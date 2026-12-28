/**
 * The `worktree` tool's published actions and the details its renderer reads.
 *
 * The action list, the row shapes and the details union live apart from the tool executor
 * (`tools.ts`) so the structured result (`result.ts`) and the tool share one contract without
 * importing each other.
 */

import type { Handoff } from "./handoff.ts";
import type { WorktreeState } from "./state.ts";

/** The tool's actions, in the order the description offers them. */
export const WORKTREE_ACTIONS = ["enter", "exit", "list", "prune"] as const;

/** One verb of the `worktree` tool. */
export type WorktreeAction = (typeof WORKTREE_ACTIONS)[number];

/** One managed worktree as the block draws it: the facts, not the sentence the model gets. */
export interface WorktreeRow {
	/** The directory's own name: the worktree is known by it everywhere else. */
	name: string;
	/** Repository-relative, so a row spends its columns on the branch and the marks. */
	path: string;
	branch: string | null;
	/** What git said about it, from the shared vocabulary: `current`, `dirty (4)`, `merged`. */
	marks: string[];
}

/** The session's own isolation, as the `list` action reports it. */
export interface WorktreeActive {
	path: string;
	branch: string | null;
	borrowed: boolean;
}

/**
 * What each action hands its renderer.
 *
 * The transcript draws from these rather than from `content`: the text is written for the
 * model (a key/value dump, an instruction to the next session), while a block is the
 * person's line among the others.
 */
export type WorktreeDetails =
	| { action: "enter"; state: WorktreeState }
	| { action: "exit"; state: WorktreeState; removed?: boolean; handoff?: Handoff }
	| { action: "list"; active: WorktreeActive | null; inactiveOverrides: string[]; managed: WorktreeRow[] }
	| { action: "prune"; removed: string[]; kept: string[] };
