/**
 * The tool guide: advisory hooks that keep the model on declared tools and recover from a program
 * that is not installed.
 *
 * Advisory only: it registers no `tool_call` hook, never blocks a call, and reads no policy
 * config. The pure modules own the guideline/reminder policy (`advisory.ts`) and the shell command
 * walk (`command.ts`); this entry only wires them into Pi's hooks. The session carries one retained
 * `tool-guide-context` brief naming the install register; a failed shell result whose program is
 * missing gets the install paragraph appended after the shell's own output, never rewritten; and a
 * bash result whose command a tool owns carries one reminder per route tool per session.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/environment.ts";
import { retainNewest } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import type { RouteToolsInfo } from "@gavin-hu/pi-bytefly/lib/host/routing.ts";
import {
	BASH_TOOL,
	JOB_TOOL,
	POWERSHELL_TOOL,
	TOOL_SEARCH_TOOL,
} from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { remindersOf, sessionGuidelines } from "./advisory.ts";
import { repair } from "./missing.ts";
import { missingLine } from "./register.ts";

/** The custom type the tool-guide brief carries, so a stale copy can be pruned and a quotation kept. */
export const TOOL_GUIDE_CONTEXT_TYPE = "tool-guide-context";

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

	// The brief is one message per session, so the model has the install list before it reaches for a shell.
	pi.on("before_agent_start", (event) => {
		hiddenTools = event.systemPromptOptions.hiddenTools ?? [];
		const guidelines = sessionGuidelines(toolInfo());
		const existing = event.systemPromptOptions.promptGuidelines;
		const additions = guidelines.filter((rule) => !existing.includes(rule));
		if (additions.length > 0) event.systemPromptOptions.promptGuidelines = [...existing, ...additions];
		return {
			message: {
				customType: TOOL_GUIDE_CONTEXT_TYPE,
				content: missingLine(),
				display: false,
			},
		};
	});

	// `before_agent_start` injects one per session; a `/resume` replays the old ones, so keep the newest.
	pi.on("context", (event) => {
		const kept = retainNewest(event.messages, isToolGuideContext);
		return kept ? { messages: kept } : undefined;
	});

	pi.on("tool_result", (event) => {
		const isShell = event.toolName === BASH_TOOL || event.toolName === POWERSHELL_TOOL;
		const isBackground = event.toolName === JOB_TOOL;
		if (!isShell && !isBackground) return undefined;
		const text = event.content.map((part) => (part.type === "text" ? part.text : "")).join("\n");
		let exitCode = exitCodeOf(event.structuredContent);
		let isError = event.isError;
		if (isBackground) {
			// A background command reports its own exit in the job record; only its log tail is
			// shell output, and the record's non-zero exit is what marks a failure.
			const details = event.structuredContent as
				| {
						action?: unknown;
						job?: { exitCode?: unknown } | null;
				  }
				| undefined;
			const action = typeof details?.action === "string" ? details.action : "";
			if (action !== "logs") return undefined;
			const record = details?.job;
			if (typeof record?.exitCode !== "number") return undefined;
			exitCode = record.exitCode;
			isError = event.isError || record.exitCode !== 0;
		}
		const answer = repair({ text, isError, exitCode }, process.platform);
		const command = event.toolName === BASH_TOOL ? commandOf(event.input) : undefined;
		const reminders = command === undefined ? [] : remindersOf(command, nudged, toolInfo());
		for (const reminder of reminders) nudged.add(reminder.key);
		const nudge = reminders.length === 0 ? undefined : reminders.map((reminder) => reminder.text).join("\n\n");
		if (answer === undefined && nudge === undefined) return undefined;
		const body = answer?.text ?? text;
		const routed = nudge === undefined || body.includes(nudge) ? body : `${body.trimEnd()}\n\n${nudge}`;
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

/** Whether the message is the brief this extension injects, by custom type rather than by its text. */
export function isToolGuideContext(message: unknown): boolean {
	return (
		typeof message === "object" &&
		message !== null &&
		(message as { customType?: unknown }).customType === TOOL_GUIDE_CONTEXT_TYPE
	);
}

/** `structuredContent.exit_code`, when the host reports one. */
function exitCodeOf(structured: unknown): number | undefined {
	const code = (structured as { exit_code?: unknown } | undefined)?.exit_code;
	return typeof code === "number" ? code : undefined;
}
