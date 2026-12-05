/**
 * The branch fold that reads the session goal back.
 *
 * The goal is published as a `goal` custom entry, whose envelope and type the record owns
 * (`entryOf`, `GOAL_ENTRY_TYPE`): `goal` appends it, and `plan` and `goal` fold the branch
 * to read it without importing the goal extension.
 *
 * A **legacy arm** also reads the goal a `goal` tool result carried in its `details`,
 * because a branch recorded by a build from before the entry encoding holds its goal
 * nowhere else — dropping the arm on the day the encoding changed would silently clear a
 * live goal on `/resume`. It is deleted once no supported branch can be that old; until
 * then it is the one place a second shape is read, and it is marked so a change to it is a
 * visible second solution rather than a discovery.
 *
 * A rejected call is not a write: `toolResultDetails` drops a result flagged with an error,
 * and an entry whose payload cannot be read is skipped rather than applied.
 *
 * Value-only: no module state, no host access.
 */

import { GOAL_TOOL } from "../../kernel/host/tool-names.ts";
import { type BranchEntryLike, toolResultDetails } from "../../kernel/host/tool-result.ts";
import { type Goal, GOAL_ENTRY_TYPE, readGoal } from "./record.ts";

/**
 * The last goal written on the branch, or `null` when the session has none.
 *
 * Both arms fold in branch order, so the last write wins whichever build recorded it.
 */
export function lastGoal(entries: Iterable<unknown>): Goal | null {
	let goal: Goal | null = null;
	for (const entry of entries) {
		const written = goalAt(entry);
		if (written !== undefined) goal = written;
	}
	return goal;
}

/**
 * The write one branch entry makes: `undefined` when it makes none, `null` for a clear.
 *
 * Two arms, one value: the entry a current build appends, and the details a build from
 * before that encoding left in the tool result.
 */
function goalAt(entry: unknown): Goal | null | undefined {
	const branchEntry = entry as BranchEntryLike;
	if (branchEntry?.type === "custom" && branchEntry.customType === GOAL_ENTRY_TYPE) {
		const data = branchEntry.data as { goal?: unknown } | null | undefined;
		if (!data || typeof data !== "object" || !("goal" in data)) return undefined;
		return readGoal(data.goal);
	}
	// LEGACY: the pre-entry build's write. Delete with the encoding's next release.
	const details = toolResultDetails(entry, GOAL_TOOL);
	if (!details || !("goal" in details)) return undefined;
	return readGoal(details.goal);
}
