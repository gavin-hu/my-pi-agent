/**
 * What a list says now: how far it has got, which row it points at, and whether
 * anything is left.
 *
 * These are the derived facts every surface asks of the same list — the rail above the
 * editor, the `/todos` screen, the transcript block, the tool's own result, and `goal`'s
 * completion note, which reads the open count without importing the todo extension.
 * They are functions of the list alone, so two surfaces cannot report different progress
 * for the same write.
 *
 * Value-only: no module state, no host access.
 */

import { isOpen, type TodoItem } from "./item.ts";

/** How far a list has got. */
export interface Progress {
	/** Completed items. */
	done: number;
	/** Items in the list. */
	total: number;
	/** Items still to do. */
	open: number;
}

/** Count a list's completed, total and open items. */
export function progressOf(items: readonly TodoItem[]): Progress {
	const done = items.reduce((count, item) => (item.status === "completed" ? count + 1 : count), 0);
	return { done, total: items.length, open: items.length - done };
}

/**
 * The item the list points at: the one in progress, else the first still to do.
 *
 * A list with an item in progress has exactly one, so the second search only matters
 * when the work has not started or the row was just completed.
 */
export function currentItem(items: readonly TodoItem[]): TodoItem | undefined {
	return items.find((item) => item.status === "in_progress") ?? items.find((item) => item.status === "pending");
}

/** Whether any item is still to do. */
export function hasOpen(items: readonly TodoItem[]): boolean {
	return items.some(isOpen);
}
