import type { GoalTodoSummary } from "./format.ts";

/**
 * What the goal reads about the todo list beside it.
 *
 * `todo` is the *how* to the goal's *what*: the active context restates the list's progress,
 * and both completion paths consult its open count before closing the *what* over an
 * unfinished list. The list is replayed from the branch through `lib/record/todo/`, never by
 * importing the todo extension, and the modules load only once a goal needs them rather than
 * at registration, so a session that never uses the goal pays nothing for the list.
 */

/** The todo summary a restated goal carries, or `undefined` when the list is empty. */
export async function todoSummary(entries: Iterable<unknown>): Promise<GoalTodoSummary | undefined> {
	const { progressOf, currentItem } = await import("@gavin-hu/pi-bytefly/lib/record/todo/list.ts");
	const { labelOf } = await import("@gavin-hu/pi-bytefly/lib/record/todo/item.ts");
	const { lastList } = await import("@gavin-hu/pi-bytefly/lib/record/todo/replay.ts");
	const list = lastList(entries);
	if (list.length === 0) return undefined;
	const progress = progressOf(list);
	const current = currentItem(list);
	return current === undefined ? progress : { ...progress, current: labelOf(current) };
}

/** How many items the branch's todo list still has open. */
export async function openTodoCount(entries: Iterable<unknown>): Promise<number> {
	return (await todoSummary(entries))?.open ?? 0;
}
