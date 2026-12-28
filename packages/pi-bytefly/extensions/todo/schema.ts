/**
 * Parameter schema for the `todo` tool.
 *
 * The schema is the host-facing shape; the semantic validation and the branch
 * replay live together in `lib/record/todo/`, so the tool, `plan`, and `goal` read the same
 * rules. Invalid input is refused by `readList` before any state changes.
 *
 * The input item omits `planStep`: a plan approval owns that marker, and resending a
 * row without it keeps the stored marker through `preservePlanSteps`. The stored and
 * output item keeps it, so replay and rendering see which plan step a row came from.
 */

import { Type, type Static } from "typebox";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import { MAX_CONTENT, MAX_PLAN_PATH, MAX_TODOS, TODO_STATUSES } from "@gavin-hu/pi-bytefly/lib/record/todo/item.ts";

/** What a call does with `todos`: `replace` defaults to the whole-list replacement. */
export const TODO_ACTIONS = ["replace", "add", "update"] as const;

export type TodoAction = (typeof TODO_ACTIONS)[number];

/** The fields each action reads, for the stray-field guard and the surface gate. */
export const TODO_FIELDS: Record<TodoAction, readonly string[]> = {
	replace: ["todos"],
	add: ["todos"],
	update: ["todos"],
};

const TodoItemFields = {
	content: Type.String({ maxLength: MAX_CONTENT, description: "Imperative description of the task" }),
	status: StringEnum(TODO_STATUSES, {
		description: "pending, in_progress or completed; at most one item may be in_progress.",
	}),
	activeForm: Type.Optional(
		Type.String({
			maxLength: MAX_CONTENT,
			description:
				'Present-continuous label shown while the row is in progress, e.g. "Running tests"; the content otherwise.',
		}),
	),
};

/** One item the model sends: no `planStep`, because a plan approval owns that marker. */
export const TodoInputItem = Type.Object(TodoItemFields);

/** One stored item in the tool's output and details, carrying the plan marker when one seeded it. */
export const TodoItem = Type.Object({
	...TodoItemFields,
	planStep: Type.Optional(
		Type.Object({
			path: Type.String({ maxLength: MAX_PLAN_PATH }),
			step: Type.Integer(),
		}),
	),
});

export const TodoParams = Type.Object({
	action: Type.Optional(
		StringEnum(TODO_ACTIONS, {
			description:
				"`replace` (default) sends the whole list; `add` appends rows; `update` replaces the rows with the same `content`.",
		}),
	),
	todos: Type.Array(TodoInputItem, {
		maxItems: MAX_TODOS,
		description:
			"The whole list for `replace` (pass [] to clear), or the rows to add or update. It replaces the previous list.",
	}),
});

/**
 * Structured result returned as `structuredContent`, mirroring the `details`
 * payload so codemode/scripts can read the list as data.
 */
export const TodoResult = Type.Object({
	todos: Type.Array(TodoItem, { maxItems: MAX_TODOS }),
	action: StringEnum(["write", "clear"] as const),
	error: Type.Optional(Type.String()),
});

export type TodoArgs = Static<typeof TodoParams>;
