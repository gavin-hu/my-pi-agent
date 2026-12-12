/**
 * Shared types for the todo extension.
 *
 * The item contract itself lives in `lib/record/todo/item.ts`, which owns the record, its
 * caps, and the identity and label rules `plan` and `goal` share with this extension;
 * this module re-exports it under the names the extension uses and adds the
 * tool-result shape.
 */

import type { TodoItem } from "@gavin-hu/pi-bytefly/lib/record/todo/item.ts";

export { TODO_STATUSES, type TodoStatus } from "@gavin-hu/pi-bytefly/lib/record/todo/item.ts";

/** One item in the list. */
export type Todo = TodoItem;

/** Structured result carried in the tool's `details` and used for reconstruction. */
export interface TodoDetails {
	/** The full list after the call. */
	todos: Todo[];
	/** `clear` when the call emptied the list, otherwise `write`. */
	action: "write" | "clear";
	/** Model-readable validation message when the call was rejected. */
	error?: string;
}
