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
import {
	bare,
	isAssignment,
	SHELL_WRAPPERS,
	splitShellSegments,
	stripHeredocs,
	wordsOf,
} from "@gavin-hu/pi-bytefly/lib/host/shell.ts";
import {
	BASH_TOOL,
	CODEMODE_TOOL,
	JOB_TOOL,
	POWERSHELL_TOOL,
	TOOL_SEARCH_TOOL,
} from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { type Failure, repair } from "./missing.ts";
import { missingLine } from "./register.ts";

/** The custom type the tool-guide brief carries, so a stale copy can be pruned and a quotation kept. */
export const TOOL_GUIDE_CONTEXT_TYPE = "tool-guide-context";

/** The session-level advisory rule against inline interpreter code in the shell. */
export const INLINE_CODE_GUIDELINE =
	"Do not run inline code with `python`, `node` or another interpreter in `bash`; use the session's declared tools instead.";

/** The inline-code rule while `codemode` is active: code runs in its sandbox instead of the shell. */
export const CODEMODE_INLINE_CODE_GUIDELINE =
	"Do not run inline code with `python`, `node` or another interpreter in `bash`; use `codemode` for scripts and the session's declared tools for everything else.";

/** The reminder appended when a bash result ran inline interpreter code while `codemode` is active. */
export const INLINE_CODE_NUDGE =
	"Use the `codemode` tool for inline scripts instead of running an interpreter in `bash`.";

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
		const active = pi.getActiveTools();
		const hidden = event.systemPromptOptions.hiddenTools ?? [];
		const rules = routeRules({
			all,
			active,
			hidden,
			toolSearch: all.some((tool) => tool.name === TOOL_SEARCH_TOOL),
		});
		const inlineRule = codemodeActiveIn(active, hidden) ? CODEMODE_INLINE_CODE_GUIDELINE : INLINE_CODE_GUIDELINE;
		const existing = event.systemPromptOptions.promptGuidelines;
		const additions = [...rules, inlineRule].filter((rule) => !existing.includes(rule));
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
		const nudge = nudgeOf(event.toolName, event.input, nudged, event.toolName === BASH_TOOL && codemodeActive(pi));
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

/** Flags that make an interpreter run source from its arguments rather than a file. */
const INLINE_CODE_FLAGS: Readonly<Record<string, readonly string[]>> = {
	node: ["-e", "--eval", "-p", "--print", "-"],
	bun: ["-e", "--eval", "-p", "--print", "-"],
	ruby: ["-e"],
	perl: ["-e"],
	lua: ["-e"],
	php: ["-r"],
	tsx: ["-e", "--eval"],
	"ts-node": ["-e", "--eval"],
};

/** Whether a program name is a CPython-style interpreter (`python`, `python3`, `python3.12`, `pypy3`). */
function isPythonProgram(program: string): boolean {
	return /^(?:python(?:\d+(?:\.\d+)?)?|pypy3?)$/.test(program);
}

/** The inline interpreter in one word list, or undefined when it runs no inline source. */
function inlineInterpreterOf(words: readonly string[]): string | undefined {
	const head = words[0];
	if (head === undefined) return undefined;
	const program = bare(head);
	const args = words.slice(1);
	if (isPythonProgram(program)) return args.includes("-c") || args.includes("-") ? program : undefined;
	if (program === "deno") {
		const subcommand = args.find((word) => !word.startsWith("-"));
		return subcommand === "eval" ? program : undefined;
	}
	const flags = INLINE_CODE_FLAGS[program];
	return flags !== undefined && args.some((word) => flags.includes(word)) ? program : undefined;
}
/** The shell interpreters that execute a `-c` body. */
const SHELL_INTERPRETERS: ReadonlySet<string> = new Set(["sh", "bash", "zsh", "dash", "ksh", "fish"]);

/** Wrapper flags that take the next word with them: `sudo -u root node -e …`. */
const WRAPPER_VALUE_FLAGS: ReadonlySet<string> = new Set([
	"-u",
	"--user",
	"-g",
	"--group",
	"-C",
	"--chdir",
	"-n",
	"--adjustment",
	"-p",
	"--prompt",
]);

/** One segment's words after leading assignments, keywords, grouping and wrappers. */
function normalizedWords(words: readonly string[]): string[] {
	let index = 0;
	while (index < words.length) {
		const word = words[index] ?? "";
		if (isAssignment(word) || word === "{" || word === "!" || /^(?:if|then|else|elif|while|until|do|for)$/.test(word)) {
			index += 1;
			continue;
		}
		break;
	}
	const kept = words.slice(index);
	return kept[kept.length - 1] === "}" ? kept.slice(0, -1) : kept;
}

/** The inline interpreter in one segment, unwrapping wrappers and shell bodies. */
function inlineInterpreterOfSegment(text: string, depth = 0): string | undefined {
	if (depth > 4) return undefined;
	const words = normalizedWords(wordsOf(text));
	const head = words[0];
	if (head === undefined) return undefined;
	const program = bare(head);
	if (SHELL_INTERPRETERS.has(program)) {
		const flag = words.findIndex((word, index) => index > 0 && (word === "-c" || /^-[A-Za-z]*c[A-Za-z]*$/.test(word)));
		if (flag >= 0) {
			const body = words.slice(flag + 1).join(" ");
			if (body.trim() !== "") return inlineInterpreterOfSegment(body, depth + 1);
		}
		return undefined;
	}
	let index = 0;
	while (index < words.length && SHELL_WRAPPERS.has(bare(words[index] ?? ""))) {
		index += 1;
		while (index < words.length) {
			const word = words[index] ?? "";
			if (word.startsWith("-")) {
				index += WRAPPER_VALUE_FLAGS.has(word) ? 2 : 1;
				continue;
			}
			if (isAssignment(word)) {
				index += 1;
				continue;
			}
			break;
		}
	}
	return inlineInterpreterOf(index > 0 ? words.slice(index) : words);
}

/** The first inline interpreter a bash command runs, or undefined. */
function inlineInterpreterOfCommand(command: string): string | undefined {
	for (const segment of splitShellSegments(stripHeredocs(command))) {
		const found = inlineInterpreterOfSegment(segment.text);
		if (found !== undefined) return found;
	}
	return undefined;
}

/** Whether `codemode` is declared to the model in this session. */
function codemodeActiveIn(active: readonly string[], hidden: readonly string[]): boolean {
	return active.includes(CODEMODE_TOOL) && !hidden.includes(CODEMODE_TOOL);
}

/** Whether `codemode` is active right now, read at result time so a mid-session activation counts. */
function codemodeActive(pi: ExtensionAPI): boolean {
	return pi.getActiveTools().includes(CODEMODE_TOOL);
}

/** The reminders for one finished bash result, once per route tool per session. */
function nudgeOf(toolName: string, input: unknown, seen: Set<string>, codemode: boolean): string | undefined {
	if (toolName !== BASH_TOOL) return undefined;
	const command = commandOf(toolName, input);
	if (command === undefined) return undefined;
	const nudges: string[] = [];
	if (codemode && inlineInterpreterOfCommand(command) !== undefined && !seen.has(CODEMODE_TOOL)) {
		seen.add(CODEMODE_TOOL);
		nudges.push(INLINE_CODE_NUDGE);
	}
	const match = routeOfCommand(command);
	if (match !== undefined && !seen.has(match.route.tool)) {
		seen.add(match.route.tool);
		nudges.push(routeNudge(match));
	}
	return nudges.length === 0 ? undefined : nudges.join("\n\n");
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
