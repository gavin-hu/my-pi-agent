/**
 * The session's goal as a value: its shape, its cap, its states, and the rules a write is
 * held to.
 *
 * A session has one goal, and it is published as a `goal` custom entry — `goal` writes it,
 * `plan` reads it back from the branch, and [`replay.ts`](./replay.ts) is the fold that
 * turns the branch into this value. A reader re-validates what it finds, because branch
 * data can be tampered with, migrated, or written by an older build.
 *
 * Two states and one gate: {@link resolveGoal} is what every write passes — an empty
 * objective clears, and `done` must carry the objective it finishes. The build before this
 * one wrote a third state (`planning`) and called the finished one `achieved`, so
 * {@link readGoal} maps both; no rule survives them, because nothing but the words was left
 * to keep.
 *
 * Value-only: no module state, no host access.
 */

import { sanitizeLine } from "../../base/text.ts";

/** Every state a goal can hold: being pursued, or finished. */
export const GOAL_STATUSES = ["active", "done"] as const;

/** One state of a goal. */
export type GoalStatus = (typeof GOAL_STATUSES)[number];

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

/** What a write would store, before it is validated. */
export interface GoalDraft {
	/** The objective text; the gate sanitizes it to one line and enforces its cap. */
	objective: string;
	/** The state to record; absent means `active`. */
	status?: GoalStatus;
}

/** One reason a write is refused. */
export type GoalRefusal = "blank-done" | "over-limit";

const STATUS_SET: ReadonlySet<string> = new Set(GOAL_STATUSES);

/**
 * The states a build before this one wrote, and what each reads as now.
 *
 * A draft was being designed and a finished goal was `achieved`; here a draft is the
 * objective the user chose to act on, so it reads `active`, and a finished one reads `done`.
 */
const LEGACY_STATUS: Readonly<Record<string, GoalStatus>> = { planning: "active", achieved: "done" };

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

/** The state a stored value stands for, including the two an older build wrote. */
function storedStatus(value: unknown): GoalStatus | undefined {
	if (typeof value !== "string") return undefined;
	if (STATUS_SET.has(value)) return value as GoalStatus;
	return LEGACY_STATUS[value];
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
	const status = storedStatus(goal.status);
	if (typeof goal.objective !== "string" || status === undefined) return undefined;
	const objective = sanitizeLine(goal.objective);
	if (!objective || objective.length > MAX_OBJECTIVE) return undefined;
	return { objective, status };
}

/**
 * True while the goal steers the session: `active`, never `done`.
 *
 * The reminder, the widget and plan's context all ask this, so a finished goal stops being
 * restated without any of them testing the state by hand.
 */
export function isPursued(goal: Goal | null): goal is Goal {
	return goal?.status === "active";
}

/**
 * Whether this write may record this draft, and what it becomes.
 *
 * `null` is the clear signal and is only reachable with a blank objective — a `done` goal
 * with no objective is refused instead, so finishing a goal can never be mistaken for
 * clearing it.
 */
export function resolveGoal(draft: GoalDraft): { goal: Goal | null } | { refusal: GoalRefusal } {
	const status = draft.status ?? "active";
	const objective = sanitizeLine(draft.objective);
	if (!objective) return status === "done" ? { refusal: "blank-done" } : { goal: null };
	if (objective.length > MAX_OBJECTIVE) return { refusal: "over-limit" };
	return { goal: { objective, status } };
}
