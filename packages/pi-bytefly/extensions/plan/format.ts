/**
 * Pure text for the plan tools' results and approval message.
 *
 * No host calls and no theme: the registrations in `tools/` use these to keep
 * the cap diagnosis, the step-source note, and the merge summary in one place.
 */

import { MAX_STEP_LENGTH, MAX_STEPS, type PlanStep } from "./doc/projections.ts";
import type { TodoMerge } from "./todos.ts";

/**
 * Whether an approval sets the session goal at all: the goal extension is loaded.
 *
 * It lives here, beside the other sentences about an approval, because two modules ask it — the
 * review's facts (does the question promise a goal?) and the sign (does it write one?) — and an
 * answer kept in either would be the other's copy.
 */
export function setsGoal(pi: { getAllTools(): Array<{ name: string }> }): boolean {
	return pi.getAllTools().some((tool) => tool.name === "goal");
}

/**
 * How every message names the one record of progress. The plan file no longer carries a step's
 * state, so a message that still spelled `plan` action `steps` would teach the model a verb that
 * does not exist.
 */
export const TICK_CALL = "`todo`";

/**
 * One sentence when a step is longer than the display cap. The text stays in the
 * plan file either way; only the todo list and the approval listing shorten it.
 */
export function stepElisionNote(elided: number): string {
	if (elided === 0) return "";
	const plural = elided === 1 ? " is" : "s are";
	return ` Note: ${elided} step${plural} longer than ${MAX_STEP_LENGTH} characters and will be shortened in the todo list.`;
}

/**
 * The diagnosis both cap refusals share: a step list longer than approval can
 * track. Each caller appends the fix that is available from where it stands.
 */
export function overCap(total: number): string {
	return `The plan has ${total} top-level steps but approval tracks at most ${MAX_STEPS}.`;
}

/** What the merge did, for the approval message; `steps` is the plan's step count. */
export function mergeSummary(merged: TodoMerge, steps: PlanStep[]): string {
	const total = steps.length;
	const counted = `${merged.added + merged.skipped} of ${total} plan step${total === 1 ? "" : "s"}`;
	const notes = [
		merged.replaced > 0
			? `${merged.replaced} stale item${merged.replaced === 1 ? "" : "s"} from the earlier approval replaced`
			: "",
		merged.skipped > 0 ? `${merged.skipped} already present` : "",
		merged.kept > 0 ? `${merged.kept} existing kept` : "",
		merged.deferred > 0 ? `${merged.deferred} deferred, list full` : "",
	].filter(Boolean);
	const suffix = notes.length > 0 ? ` (${notes.join(", ")})` : "";
	const tick = `Tick each one off with ${TICK_CALL} as you finish it.`;
	const touched =
		merged.stale > 0
			? ` ${merged.stale} older item${merged.stale === 1 ? "" : "s"} no longer match${merged.stale === 1 ? "es" : ""} this plan but ${merged.stale === 1 ? "was" : "were"} left alone: ${merged.stale === 1 ? "it was" : "they were"} started or finished, so check ${merged.stale === 1 ? "it" : "them"} yourself.`
			: "";
	if (merged.added === 0 && merged.skipped === 0) {
		return ` The todo list is full, so no plan steps were added${suffix}.${touched} Keep these steps in mind. ${tick}`;
	}
	if (merged.added === 0)
		return ` ${total === 1 ? "The plan's step is" : "Every plan step is"} already in the todo list${suffix}.${touched} ${tick}`;
	return ` Merged ${counted} into the todo list${suffix}.${touched} ${tick}`;
}
