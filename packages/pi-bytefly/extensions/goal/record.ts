/**
 * The one write of the session goal: the entry, then the rail.
 *
 * Every writer goes through this — the `goal` tool, every `/goal` verb, and the settle that
 * promotes a draft when plan mode ends — because the record is published as a `goal` custom
 * entry and a writer that only updated the runtime would leave the branch behind, which is
 * what `/resume` and `/tree` read. Append first, then sync, so the rail never shows a goal
 * the branch does not hold.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { entryOf, type Goal, GOAL_ENTRY_TYPE } from "@gavin-hu/pi-bytefly/lib/record/goal/record.ts";
import type { GoalRuntime } from "./runtime.ts";

/** Record the goal on the branch and show it. */
export function recordGoal(
	pi: Pick<ExtensionAPI, "appendEntry">,
	runtime: Pick<GoalRuntime, "setGoal">,
	goal: Goal | null,
	ctx?: ExtensionContext,
): void {
	pi.appendEntry(GOAL_ENTRY_TYPE, entryOf(goal));
	runtime.setGoal(goal, ctx);
}
