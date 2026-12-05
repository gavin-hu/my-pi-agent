/**
 * Shared types for the goal extension.
 *
 * The record itself lives in `lib/shared/goal/record.ts` and its envelope in
 * `lib/shared/goal/replay.ts`, because `plan` reads the same value and must not import this
 * extension. This module re-exports them under the names goal's own modules use and keeps
 * what only a surface needs: the action vocabulary and the tool-result shape.
 */

/** What a call did, used by the result schema, details, and transcript renderer. */
export const GOAL_ACTIONS = ["set", "done", "clear"] as const;

export type GoalAction = (typeof GOAL_ACTIONS)[number];

import type { Goal } from "../../lib/shared/goal/record.ts";

export { GOAL_STATUSES, type Goal, type GoalStatus, GOAL_ENTRY_TYPE } from "../../lib/shared/goal/record.ts";

/** Structured result carried in the tool's `details` and used for reconstruction. */
export interface GoalDetails {
	/** The goal after the call, or `null` when it was cleared. */
	goal: Goal | null;
	action: GoalAction;
	/** Model-readable validation message when the call was rejected. */
	error?: string;
}
