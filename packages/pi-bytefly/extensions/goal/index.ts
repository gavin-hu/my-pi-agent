/**
 * goal — a persistent session objective for Pi.
 *
 * Registers a single `goal` tool that records the high-level objective for the
 * session, plus a `/goal` command and a widget that mirror it. The goal is
 * `active` while it is pursued and `done` once it is finished. While it is
 * active it is re-injected before each turn so the model stays on task; once it
 * is done it stops being restated and leaves the rail. The goal is stored in a
 * `goal` custom entry, so it follows the active session branch and is restored
 * on `/resume` and `/tree`.
 *
 * Load with:  pi --extension ./extensions/goal
 */

import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/environment.ts";
import { isPursued } from "@gavin-hu/pi-bytefly/lib/record/goal/record.ts";
import { registerCommands } from "./commands.ts";
import { formatGoalTodoLine, type GoalTodoSummary } from "./format.ts";
import { todoSummary } from "./open-todos.ts";
import { createGoalRuntime } from "./runtime.ts";
import type { Goal } from "./types.ts";
import { registerTools } from "./tools.ts";

/** Marker embedded in the injected prompt, so it is recognizable in the transcript. */
export const GOAL_CONTEXT_MARKER = "[SESSION GOAL]";

/** Custom-entry type used for the injected context message. */
export const GOAL_CONTEXT_TYPE = "goal-context";

export function buildGoalContext(goal: Goal, todo?: GoalTodoSummary): string {
	const lines = [
		GOAL_CONTEXT_MARKER,
		goal.objective,
		'When this objective is finished, call the goal tool with the same objective and status "done".',
	];
	if (todo !== undefined) lines.push(formatGoalTodoLine(todo));
	return lines.join("\n");
}

function isGoalContext(message: AgentMessage): boolean {
	// Only the injected message carries this custom type. Matching on the marker
	// text would also capture (and drop) a real user message that contains it.
	return (message as AgentMessage & { customType?: string }).customType === GOAL_CONTEXT_TYPE;
}

export default function goal(pi: ExtensionAPI): void {
	if (!isExtensionEnabled("goal")) return;
	const runtime = createGoalRuntime(pi);
	// The retention rule, loaded by the first request that needs it: a `context`
	// filter is not a surface a session start should pay for.
	let retention: Promise<typeof import("@gavin-hu/pi-bytefly/lib/host/notice.ts")> | undefined;

	registerTools(pi, runtime);
	registerCommands(pi, runtime);

	// Rebuild the goal from the branch on every path that re-reads it.
	pi.on("session_start", (_event, ctx) => runtime.reconstruct(ctx));
	pi.on("session_tree", (_event, ctx) => runtime.reconstruct(ctx));
	pi.on("session_shutdown", (_event, ctx) => runtime.clear(ctx));

	// Restate the goal at the start of each turn while it is active.
	pi.on("before_agent_start", async (_event, ctx) => {
		const goal = runtime.getGoal();
		if (!isPursued(goal)) return undefined;
		const todo = await todoSummary(ctx.sessionManager.getBranch());
		return { message: { customType: GOAL_CONTEXT_TYPE, content: buildGoalContext(goal, todo), display: false } };
	});

	// Keep stale goal restatements out of later turns (for example after the goal
	// is cleared or done, or when /resume replays old history).
	pi.on("context", async (event) => {
		// The state is read before the deferred load, so the flag describes the request
		// being filtered rather than whatever the goal became while the module loaded.
		const active = isPursued(runtime.getGoal());
		const { retainNewest } = await (retention ??= import("@gavin-hu/pi-bytefly/lib/host/notice.ts"));
		const kept = retainNewest(event.messages, isGoalContext, { active });
		return kept ? { messages: kept } : undefined;
	});
}
