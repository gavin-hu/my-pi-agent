/**
 * Keep the plan marker on a todo row the model resends without it.
 *
 * `planStep` is not a model-authored field: a plan approval seeds it, the input schema omits it,
 * and the model-facing result text never prints it. So a status update that resends the same row's
 * text carries the marker from the stored row, and any marker a programmatic caller sends is
 * ignored. Text identity is the todo's own (`itemKey`), matching the plan merge.
 */

import { itemKey } from "@gavin-hu/pi-bytefly/lib/record/todo/item.ts";
import type { Todo } from "./types.ts";

/** The row with no incoming marker, leaving only the fields the model owns. */
function withoutPlanStep(todo: Todo): Todo {
	const row: Todo = { content: todo.content, status: todo.status };
	if (todo.activeForm !== undefined) row.activeForm = todo.activeForm;
	return row;
}

/** Carry each stored row's `planStep` onto an incoming row with the same content; ignore incoming markers. */
export function preservePlanSteps(incoming: readonly Todo[], previous: readonly Todo[]): Todo[] {
	const byContent = new Map<string, NonNullable<Todo["planStep"]>>();
	for (const todo of previous) {
		if (todo.planStep !== undefined) byContent.set(itemKey(todo.content), todo.planStep);
	}
	return incoming.map((todo) => {
		const plain = withoutPlanStep(todo);
		const carried = byContent.get(itemKey(todo.content));
		return carried === undefined ? plain : { ...plain, planStep: carried };
	});
}
