import type { Goal } from "@gavin-hu/pi-bytefly/extensions/goal/types.ts";
import { buildGoalContext, GOAL_CONTEXT_TYPE } from "@gavin-hu/pi-bytefly/extensions/goal/index.ts";
import { toolResultEntry } from "../entries.ts";

/** A stored `goal` tool-result entry, as it appears on a session branch. */
export function resultEntry(goal: Goal | null, toolName = "goal"): unknown {
	const action = goal === null ? "clear" : goal.status === "done" ? "done" : "set";
	return toolResultEntry(toolName, { goal, action });
}

/**
 * A stored goal from the build before this one, whose states were `planning` and
 * `achieved`: the fold maps them, so a suite can prove an old branch still reads.
 */
export function olderGoalEntry(objective: string, status: "planning" | "achieved"): unknown {
	return { type: "custom", customType: "goal", data: { goal: { objective, status } } };
}

/** The injected goal context message, as it appears in `context` messages. */
export function goalContextMessage(objective = "ship it"): unknown {
	return {
		role: "custom",
		customType: GOAL_CONTEXT_TYPE,
		content: buildGoalContext({ objective, status: "active" }),
		display: false,
	};
}

/** A session entry carrying one `todo` tool result, which is how the goal reads progress. */
export function todoEntry(todos: unknown): unknown {
	return { type: "message", message: { role: "toolResult", toolName: "todo", details: { todos, action: "write" } } };
}
