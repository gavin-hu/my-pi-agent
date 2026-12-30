/**
 * The tool guide: advisory hooks that keep the model on declared tools and recover from a program
 * that is not installed.
 *
 * Advisory only: it registers no `tool_call` hook, never blocks a call, and reads no policy
 * config. Deferred and codemode route rules are injected while their own guideline cannot render,
 * beside the session rule against running inline interpreter code in `bash`; the session carries
 * one retained `tool-guide-context` brief naming the install register; a failed shell result whose
 * program is missing gets the install paragraph appended after the shell's own output, never
 * rewritten; and a bash result whose command a tool owns carries one reminder per route tool per
 * session.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/environment.ts";
import { retainNewest } from "@gavin-hu/pi-bytefly/lib/host/notice.ts";
import { type RouteMatch, routeNudge, routeOf, routeRules } from "@gavin-hu/pi-bytefly/lib/host/routing.ts";
import { bare, splitShellSegments, stripHeredocs, wordsOf } from "@gavin-hu/pi-bytefly/lib/host/shell.ts";
import { BASH_TOOL, JOB_TOOL, POWERSHELL_TOOL, TOOL_SEARCH_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { type Failure, repair } from "./missing.ts";
import { missingLine } from "./register.ts";

/** The custom type the tool-guide brief carries, so a stale copy can be pruned and a quotation kept. */
export const TOOL_GUIDE_CONTEXT_TYPE = "tool-guide-context";

/** The session-level advisory rule against inline interpreter code in the shell. */
export const INLINE_CODE_GUIDELINE =
	"Do not run inline code with `python`, `node` or another interpreter in `bash`; use the session's declared tools instead.";

/** The factory: it only registers. Advisory state is the per-session nudged set. */
export default function toolGuide(pi: ExtensionAPI): void {
	if (!isExtensionEnabled("tool-guide")) return;
	/** Route tools already reminded this session, so a habit of bash git is answered once per tool. */
	const nudged = new Set<string>();

	pi.on("session_start", () => {
		nudged.clear();
	});

	pi.on("session_shutdown", () => {
		nudged.clear();
	});

	// The brief is one message per session, so the model has the install list before it reaches for a shell.
	pi.on("before_agent_start", (event) => {
		const all = pi.getAllTools();
		const rules = routeRules({
			all,
			active: pi.getActiveTools(),
			hidden: event.systemPromptOptions.hiddenTools,
			toolSearch: all.some((tool) => tool.name === TOOL_SEARCH_TOOL),
		});
		const existing = event.systemPromptOptions.promptGuidelines;
		const additions = [...rules, INLINE_CODE_GUIDELINE].filter((rule) => !existing.includes(rule));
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
		const failure: Failure = { text, isError, exitCode };
		const answer = repair(failure, process.platform);
		const nudge = routedNudgeOf(event.toolName, event.input, nudged);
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

/** The first routed command in the bash call, so the result can carry one reminder. */
function routeOfCommand(command: string): RouteMatch | undefined {
	for (const segment of splitShellSegments(stripHeredocs(command))) {
		const words = wordsOf(segment.text);
		const head = words[0];
		if (head === undefined) continue;
		const match = routeOf(bare(head), words.slice(1));
		if (match !== undefined) return match;
	}
	return undefined;
}

/** The reminder for one finished bash result, once per route tool per session. */
function routedNudgeOf(toolName: string, input: unknown, seen: Set<string>): string | undefined {
	if (toolName !== BASH_TOOL) return undefined;
	const command = commandOf(toolName, input);
	if (command === undefined) return undefined;
	const match = routeOfCommand(command);
	if (match === undefined || seen.has(match.route.tool)) return undefined;
	seen.add(match.route.tool);
	return routeNudge(match);
}

/** The command a call would run, per tool: `bash`'s command and `job start`'s. */
function commandOf(toolName: string, input: unknown): string | undefined {
	const fields = input as { command?: unknown; action?: unknown } | undefined;
	if (toolName !== BASH_TOOL && toolName !== JOB_TOOL) return undefined;
	if (toolName === BASH_TOOL) return typeof fields?.command === "string" ? fields.command : undefined;
	if (fields?.action !== "start") return undefined;
	return typeof fields.command === "string" ? fields.command : undefined;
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
