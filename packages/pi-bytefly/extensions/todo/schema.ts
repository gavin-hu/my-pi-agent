/**
 * Parameter schema for the `todo` tool.
 *
 * The schema is the host-facing shape; the semantic validation and the branch
 * replay live together in `lib/record/todo/`, so the tool, `plan`, and `goal` read the same
 * rules. Invalid input is refused by `readList` before any state changes.
 */

import { Type, type Static } from "typebox";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import { MAX_CONTENT, MAX_PLAN_PATH, MAX_TODOS, TODO_STATUSES } from "@gavin-hu/pi-bytefly/lib/record/todo/item.ts";

/**
 * One item in the tool's input and output schemas.
 *
 * The input schema (`TodoParams`) enforces `maxItems` and the status enum
 * before `execute` runs; `readList` in `lib/record/todo/read.ts` re-enforces
 * both and owns the semantic rules the schema cannot express.
 */
export const TodoItem = Type.Object({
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
	// Lookup-only, and deliberately undescribed: a prompt surface is paid for by deleting a
	// restatement, and the field is not the model's to write. It says which row a plan's tick
	// reaches; ownership stays with the plan's own record, because any caller may set it.
	planStep: Type.Optional(
		Type.Object({
			path: Type.String({ maxLength: MAX_PLAN_PATH }),
			step: Type.Integer(),
		}),
	),
});

export const TodoParams = Type.Object({
	todos: Type.Array(TodoItem, {
		maxItems: MAX_TODOS,
		description: "The complete todo list. It replaces the previous list; pass [] to clear.",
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
