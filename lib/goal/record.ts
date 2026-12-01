/**
 * The session's goal as a value: its shape, its cap, its phase, and the rules a write is
 * held to.
 *
 * A session has one goal, and it is published as a `goal` custom entry — `goal` writes it,
 * `plan` reads it back from the branch, and [`replay.ts`](./replay.ts) is the fold that
 * turns the branch into this value. A reader re-validates what it finds, because branch
 * data can be tampered with, migrated, or written by an older build.
 *
 * Three rules live here because a surface would otherwise spell each one again:
 * {@link resolveGoal} is the gate every write passes — the model may never open a draft, and
 * an `achieved` goal must carry the objective it completes — while {@link mayPromote} is the
 * approval rule and {@link settle} is the repair a draft gets when the plan it was waiting
 * for is gone. `plan` asks all three rather than testing a status by hand.
 *
 * Value-only: no module state, no host access.
 */

import { sanitizeLine } from "../core/format.ts";

/** Every phase a goal can hold: being designed, final and pursued, or done. */
export const GOAL_STATUSES = ["planning", "active", "achieved"] as const;

/** One phase of a goal. */
export type GoalStatus = (typeof GOAL_STATUSES)[number];

/**
 * The phases a `goal` call may send.
 *
 * `planning` is the plan workflow's to open: it means a plan is being designed and the
 * objective is still a draft, so a single call can never claim a plan that does not exist.
 */
export const MODEL_STATUSES = ["active", "achieved"] as const;

/** Longest objective a write accepts, and the most a reader will replay. */
export const MAX_OBJECTIVE = 2000;

/** Custom-entry type a goal is published under. */
export const GOAL_ENTRY_TYPE = "goal";

/** The session's one goal. */
export interface Goal {
	/** The objective, sanitized to a single line. */
	objective: string;
	/** Where the goal is in its life. */
	status: GoalStatus;
}

/** Who is writing: the model's call, or the workflow around it. */
export type GoalWriter = "model" | "workflow";

/** What a write would store, before it is validated. */
export interface GoalDraft {
	/** The objective, already sanitized to one line. */
	objective: string;
	/** The phase to record; absent means `active`. */
	status?: GoalStatus;
}

/** One reason a write is refused. */
export type GoalRefusal = "model-cannot-draft" | "blank-achieve";

const STATUS_SET: ReadonlySet<string> = new Set(GOAL_STATUSES);

/**
 * The payload one write appends: the same envelope the replay folds.
 *
 * The writer and the reader share it, so a write cannot store a shape its reader does not
 * know — which is why it lives with the record rather than with the fold.
 */
export function entryOf(goal: Goal | null): { goal: Goal | null } {
	return { goal };
}

/** Whether a stored value is still a goal: the shape every read is held to. */
export function isGoal(value: unknown): value is Goal {
	const goal = readGoal(value);
	return goal !== undefined && goal !== null;
}

/**
 * A stored goal: `undefined` when it cannot be read, `null` for an explicit clear,
 * otherwise the validated value.
 *
 * The three answers are deliberately different: a tampered or older payload changes
 * nothing, while `null` is a clear a reader must honour.
 */
export function readGoal(value: unknown): Goal | null | undefined {
	if (value === null) return null;
	if (!value || typeof value !== "object") return undefined;
	const goal = value as { objective?: unknown; status?: unknown };
	if (typeof goal.objective !== "string") return undefined;
	if (typeof goal.status !== "string" || !STATUS_SET.has(goal.status)) return undefined;
	const objective = sanitizeLine(goal.objective);
	if (!objective || objective.length > MAX_OBJECTIVE) return undefined;
	return { objective, status: goal.status as GoalStatus };
}

/**
 * True while the goal steers the session: `planning` or `active`, never `achieved`.
 *
 * The reminder, the widget and plan's context all ask this, so a draft being designed is
 * restated like one being executed.
 */
export function isPursued(goal: Goal | null): goal is Goal {
	return goal?.status === "planning" || goal?.status === "active";
}

/**
 * Whether this writer may record this draft, and what it becomes.
 *
 * `null` is the clear signal and is only reachable with a blank objective — an `achieved`
 * goal with no objective is refused instead, so completing a goal can never be mistaken for
 * clearing it, and the model cannot open a draft it would then have to design.
 */
export function resolveGoal(draft: GoalDraft, by: GoalWriter): { goal: Goal | null } | { refusal: GoalRefusal } {
	const status = draft.status ?? "active";
	if (status === "planning" && by === "model") return { refusal: "model-cannot-draft" };
	if (!draft.objective) return status === "achieved" ? { refusal: "blank-achieve" } : { goal: null };
	return { goal: { objective: draft.objective, status } };
}

/**
 * Whether an approval may set the session's goal from the plan.
 *
 * Approving the plan *is* the decision: a draft is promoted and a session with none is
 * given one, while a goal the user already finalised is never rewritten by ordinary work.
 */
export function mayPromote(current: Goal | null): boolean {
	return current === null || current.status === "planning";
}

/**
 * A draft whose plan phase has ended is the objective the user chose to act on.
 *
 * Plan mode can be left by the toggle, the shortcut, or a resumed branch, and none of those
 * can call a tool, so a draft still waiting for a plan is settled when the branch is next
 * read. Returns `null` when there is nothing to settle.
 */
export function settle(goal: Goal | null, planModeOn: boolean): Goal | null {
	if (goal?.status !== "planning" || planModeOn) return null;
	return { objective: goal.objective, status: "active" };
}
