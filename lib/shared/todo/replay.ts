/**
 * The todo list as the active branch published it.
 *
 * The list is a whole-list replacement stored in each `todo` tool result's `details`,
 * so folding the branch in order is how an extension reads it without importing the
 * todo extension: `plan` merges an approval into it and `goal` counts what is open.
 * `todo` replays through the same fold, so the tool, `plan` and `goal` cannot disagree
 * about which write is a state write.
 *
 * A write that fails validation is ignored whole — the previous list stays, exactly as
 * the tool keeps it on a refused call — because a half-applied list is worse than a
 * stale one. `toolResultDetails` has already dropped a rejected call, another tool's
 * result, and a tampered entry, so this fold sees only candidate writes.
 *
 * Value-only: no module state, no host access.
 */

import { TODO_TOOL } from "../../kernel/host/tool-names.ts";
import { toolResultDetails } from "../../kernel/host/tool-result.ts";
import type { TodoItem } from "./item.ts";
import { readList } from "./read.ts";

/** The last valid todo list written on the branch, or an empty list. */
export function lastList(entries: Iterable<unknown>): TodoItem[] {
	let items: TodoItem[] = [];
	for (const entry of entries) {
		const details = toolResultDetails(entry, TODO_TOOL);
		if (!details || !Array.isArray(details.todos)) continue;
		const read = readList(details.todos);
		if (read.ok) items = read.items;
	}
	return items;
}
