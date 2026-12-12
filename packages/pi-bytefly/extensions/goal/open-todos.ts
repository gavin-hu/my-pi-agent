/**
 * The open todo count a completing goal names.
 *
 * `todo` is the *how* to the goal's *what*, so both paths that complete a goal — the tool
 * and `/goal done` — consult this count before closing the *what* over an unfinished list.
 * The list is replayed from the branch through `lib/record/todo/`, never by importing the todo
 * extension, and both modules load when a goal closes rather than at registration, so a
 * session that never completes a goal pays nothing for the list.
 */

/** How many items the branch's todo list still has open. */
export async function openTodoCount(entries: Iterable<unknown>): Promise<number> {
	const { progressOf } = await import("@gavin-hu/pi-bytefly/lib/record/todo/list.ts");
	const { lastList } = await import("@gavin-hu/pi-bytefly/lib/record/todo/replay.ts");
	return progressOf(lastList(entries)).open;
}
