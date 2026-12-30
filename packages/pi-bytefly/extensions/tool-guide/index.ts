/**
 * The tool guide: advisory hooks that keep the model on declared tools.
 *
 * Advisory only: it registers no `tool_call` hook, never blocks a call, and reads no policy
 * config. The pure modules own the guideline/reminder policy (`advisory.ts`) and the shell command
 * walk (`command.ts`); this entry only wires them into Pi's hooks. The session prompt gains the
 * routing and inline-code guidelines while their host guideline cannot render, and a bash result
 * whose command a tool owns carries one reminder per route tool per session.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/environment.ts";
import type { RouteToolsInfo } from "@gavin-hu/pi-bytefly/lib/host/routing.ts";
import { BASH_TOOL, TOOL_SEARCH_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { remindersOf, sessionGuidelines } from "./advisory.ts";

/** The factory: it only registers. Advisory state is the per-session nudged set and hidden snapshot. */
export default function toolGuide(pi: ExtensionAPI): void {
	if (!isExtensionEnabled("tool-guide")) return;
	/** Route tools already reminded this session, so a habit of bash git is answered once per tool. */
	const nudged = new Set<string>();
	/** The session's last hidden tools, so result-time reminders use the same visibility as the prompt. */
	let hiddenTools: readonly string[] = [];

	const toolInfo = (): RouteToolsInfo => {
		const all = pi.getAllTools();
		return {
			all,
			active: pi.getActiveTools(),
			hidden: hiddenTools,
			toolSearch: all.some((tool) => tool.name === TOOL_SEARCH_TOOL),
		};
	};

	pi.on("session_start", () => {
		nudged.clear();
		hiddenTools = [];
	});

	pi.on("session_shutdown", () => {
		nudged.clear();
		hiddenTools = [];
	});

	pi.on("before_agent_start", (event) => {
		hiddenTools = event.systemPromptOptions.hiddenTools ?? [];
		const guidelines = sessionGuidelines(toolInfo());
		const existing = event.systemPromptOptions.promptGuidelines;
		const additions = guidelines.filter((rule) => !existing.includes(rule));
		if (additions.length > 0) event.systemPromptOptions.promptGuidelines = [...existing, ...additions];
	});

	pi.on("tool_result", (event) => {
		if (event.toolName !== BASH_TOOL) return undefined;
		const command = commandOf(event.input);
		if (command === undefined) return undefined;
		const reminders = remindersOf(command, nudged, toolInfo());
		for (const reminder of reminders) nudged.add(reminder.key);
		if (reminders.length === 0) return undefined;
		const nudge = reminders.map((reminder) => reminder.text).join("\n\n");
		const text = event.content.map((part) => (part.type === "text" ? part.text : "")).join("\n");
		const routed = text.includes(nudge) ? text : `${text.trimEnd()}\n\n${nudge}`;
		// `structuredContent` is returned unchanged: replaced `content` alone would drop it.
		return {
			content: [{ type: "text" as const, text: routed }],
			...(event.structuredContent === undefined ? {} : { structuredContent: event.structuredContent }),
		};
	});
}

/** The bash command a call would run. */
function commandOf(input: unknown): string | undefined {
	const command = (input as { command?: unknown } | undefined)?.command;
	return typeof command === "string" ? command : undefined;
}
