/**
 * todo — a TodoWrite-style task list for Pi.
 *
 * Registers a single `todo` tool that replaces the current task list, plus a
 * `/todos` command and a persistent widget that mirror it. The list is stored
 * in tool-result `details`, so it follows the active session branch and is
 * restored on `/resume` and `/tree`. A hidden reminder is injected at the end
 * of a run that did mutating work without a todo update, forcing one
 * continuation so the list does not drift behind the work.
 *
 * Load with:  pi --extension ./extensions/todo
 */

import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/environment.ts";
import { registerCommands } from "./commands.ts";
import { loadTodoConfig } from "./config.ts";
import {
	buildPolicyTable,
	collectPolicyContributions,
	isFileWrite,
	isWork,
	type PolicyTable,
} from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { formatNudge } from "./nudge.ts";
import { createTodoRuntime } from "./runtime.ts";
import { registerTools } from "./tools.ts";

/** Custom-entry type used for the injected lag reminder. */
export const TODO_NUDGE_CONTEXT_TYPE = "todo-nudge";

function isTodoNudge(message: AgentMessage): message is AgentMessage & { customType: string } {
	// Match on the custom type, not the marker text: a real user message that
	// quotes the marker must not be dropped.
	return "customType" in message && message.customType === TODO_NUDGE_CONTEXT_TYPE;
}

export default function todo(pi: ExtensionAPI) {
	if (!isExtensionEnabled("todo")) return;
	const runtime = createTodoRuntime(pi);
	// Facet contributions arrive at session start; base policy alone answers before then.
	let policyTable: PolicyTable = buildPolicyTable();
	// The retention rule, loaded by the first request that needs it: a `context`
	// filter is not a surface a session start should pay for.
	let retention: Promise<typeof import("@gavin-hu/pi-bytefly/lib/host/notice.ts")> | undefined;

	registerTools(pi, runtime);
	registerCommands(pi, runtime);

	// Load the widget config once per session, before the first reconstruction.
	const startSession = async (ctx: ExtensionContext): Promise<void> => {
		policyTable = buildPolicyTable(collectPolicyContributions(pi));
		runtime.setConfig(loadTodoConfig(ctx.cwd));
		await runtime.reconstruct(ctx);
	};

	pi.on("session_start", (_event, ctx) => startSession(ctx));
	pi.on("session_tree", (_event, ctx) => runtime.reconstruct(ctx));
	pi.on("session_shutdown", (_event, ctx) => runtime.clearWidget(ctx));

	// A new user turn starts with a clean lag window, and any reminder injected
	// on the previous run is no longer current.
	pi.on("before_agent_start", () => {
		runtime.resetNudge();
		runtime.deactivateNudge();
	});

	// Only work that can change the working tree sets the lag flag; read-only
	// tools and the todo call itself are ignored. A failed or blocked call changed
	// nothing, so it must not force a reminder. A shell call counts as work but
	// not as a write: its name cannot tell `rg` from `git commit`.
	pi.on("tool_execution_end", (event) => {
		if (event.isError) return;
		const annotations = pi.getAllTools().find((tool) => tool.name === event.toolName)?.annotations;
		// The result is the only place a call's own record of what it did survives to this
		// event, which is why the board's read action is read from here.
		const details = (event.result as { details?: unknown } | undefined)?.details;
		if (!isWork(event.toolName, annotations, details, policyTable)) return;
		runtime.noteWork(isFileWrite(event.toolName, annotations, details, policyTable));
	});

	// When the run is about to settle with unfinished work done since the last
	// todo update, force one more request with a short reminder.
	pi.on("agent_before_settle", (event) => {
		if (event.outcome !== "completed") return undefined;
		// A continuation the host cannot run is not offered. The boundary commits
		// what this handler returns before it reads the preview, so a reminder sent
		// with no runnable context left would land on the branch unread and report
		// the continuation as an error. The guard sits above `markNudged` for the
		// same reason: consuming the turn's one reminder for a boundary that is
		// never run would lose it rather than defer it.
		if (event.context?.canContinue === false) return undefined;
		if (!runtime.nudgeDue()) return undefined;
		runtime.markNudged();
		// Append to the boundary's proposed entries: the host replaces its
		// accumulated list with this handler's return, so dropping `event.entries`
		// would discard another extension's pending boundary edits.
		return {
			entries: [
				...event.entries,
				{
					type: "custom_message",
					customType: TODO_NUDGE_CONTEXT_TYPE,
					content: formatNudge(runtime.getTodos()),
					display: false,
				},
			],
			continue: true,
		};
	});

	// Drop a reminder once it is no longer current (a new user turn, or replay),
	// and keep only the newest while it is, so reminders never accumulate.
	pi.on("context", async (event) => {
		// The flag is read before the deferred load, so it describes the request being
		// filtered rather than whatever the turn became while the module loaded.
		const active = runtime.isNudgeActive();
		const { retainNewest } = await (retention ??= import("@gavin-hu/pi-bytefly/lib/host/notice.ts"));
		const kept = retainNewest(event.messages, isTodoNudge, { active });
		return kept ? { messages: kept } : undefined;
	});
}
