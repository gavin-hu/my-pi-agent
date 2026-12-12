/**
 * The todo extension's reminder for a list that has fallen behind (pure).
 *
 * The model is asked to keep the list current, but nothing forces it to; a run can end with the
 * list still showing work that is already done. The extension turns that into one forced
 * continuation with a short reminder, injected at the `agent_before_settle` boundary.
 *
 * *Which* calls count as work is not this module's question, and no longer its answer: the effect
 * table already classes every tool, and `isWork`/`isFileWrite` in `lib/policy.ts` read it. What is
 * left here is the policy of the reminder itself — how much evidence it takes, and what it says.
 */

import { labelOf } from "@gavin-hu/pi-bytefly/lib/record/todo/item.ts";
import { currentItem, hasOpen } from "@gavin-hu/pi-bytefly/lib/record/todo/list.ts";
import type { Todo } from "./types.ts";

/**
 * Successful mutating calls needed before a run with nothing in flight is worth
 * a reminder: no list at all, a cleared one, or one whose items are all
 * completed. A plan that was never started has no item to fall behind, and
 * neither has a closed list until the work adds one, and a false positive costs
 * a whole extra model request — so one edit is not enough evidence that the work
 * needed a list.
 */
export const IDLE_LIST_MUTATIONS = 3;

/** What the current turn knows about its work and the list. */
export interface NudgeState {
	/** Successful mutating calls since the turn began or the list was last written. */
	mutations: number;
	/** How many of those can change files, as opposed to a shell command that may have read. */
	writes: number;
	/** Whether the model wrote or cleared the list since the turn began. */
	touched: boolean;
	/** Whether a reminder was already sent this turn. */
	nudged: boolean;
	/** The current list. */
	todos: Todo[];
}

/**
 * Whether a reminder is due. With an unfinished item, one mutation is enough.
 * With nothing in flight, the turn must also have written something: repeated
 * inspection with no file change is not unplanned work. A list the model wrote
 * or cleared this turn is its own answer, so an explicit clear is never
 * second-guessed.
 */
export function shouldNudge({ mutations, writes, touched, nudged, todos }: NudgeState): boolean {
	if (nudged || mutations <= 0) return false;
	if (hasOpen(todos)) return true;
	return !touched && writes > 0 && mutations >= IDLE_LIST_MUTATIONS;
}

/**
 * Marker on the injected reminder, so it is recognizable and filterable.
 *
 * allow:todo the marker is text the model reads, not a to-do for a human.
 */
export const TODO_NUDGE_MARKER = "[TODO SYNC]";

/**
 * Model-facing reminder injected before settlement. For a list with unfinished
 * work it points at the item the list currently considers active, so the model
 * can correct it without rereading the whole list; with nothing in flight it asks
 * for one — the steps of this work when no list was ever recorded, or an item for
 * work that carried on after the list was closed.
 */
export function formatNudge(todos: Todo[]): string {
	if (!hasOpen(todos)) {
		if (todos.length === 0) {
			return (
				`${TODO_NUDGE_MARKER} Work happened but no todo list was recorded. ` +
				"Call the todo tool with the steps of this work, then continue."
			);
		}
		return (
			`${TODO_NUDGE_MARKER} Work happened after the todo list was closed, every item on it completed. ` +
			"Call the todo tool to record the new work as an item and set it in_progress, then continue."
		);
	}
	// `hasOpen` sent us here, so there is an item the list can point at.
	const current = currentItem(todos) as Todo;
	return (
		`${TODO_NUDGE_MARKER} Work happened since the todo list was last updated, but the list still has ` +
		`unfinished items. The list still points at "${labelOf(current)}". Call the todo ` +
		"tool to mark what is done and set the next item in_progress, then continue."
	);
}
