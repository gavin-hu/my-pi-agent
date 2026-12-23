/**
 * Keep the plan marker on a todo row the model resends without it.
 *
 * `todo` is whole-list replacement, and `planStep` is not a model-authored field: a plan approval
 * seeds it, and the model-facing result text never prints it. So a status update that resends the
 * same row's text would drop the marker unless the tool carries it from the stored row. Text
 * identity is the todo's own (`itemKey`), matching the plan merge.
 */

import { itemKey } from "@gavin-hu/pi-bytefly/lib/record/todo/item.ts";
import type { Todo } from "./types.ts";

/** Carry each stored row's `planStep` onto an incoming row with the same content. */
export function preservePlanSteps(incoming: readonly Todo[], previous: readonly Todo[]): Todo[] {
	const byContent = new Map<string, NonNullable<Todo["planStep"]>>();
	for (const todo of previous) {
		if (todo.planStep !== undefined) byContent.set(itemKey(todo.content), todo.planStep);
	}
	return incoming.map((todo) => {
		if (todo.planStep !== undefined) return todo;
		const carried = byContent.get(itemKey(todo.content));
		return carried === undefined ? todo : { ...todo, planStep: carried };
	});
}
