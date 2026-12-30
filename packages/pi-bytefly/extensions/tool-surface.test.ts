/**
 * The first-party tool surface against the contract in `CONTRIBUTING.md#tool-and-prompt-surface`:
 * every registered tool carries a prompt snippet, declared annotations, a valid execution mode
 * and exposure, an output schema, and an error shape somewhere in that schema so a refused call
 * can mirror its reason. The gate instantiates every tool here rather than trusting source scans,
 * so a tool added tomorrow is held to the same surface.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import {
	type Component,
	getKeybindings,
	KeybindingsManager,
	setKeybindings,
	stripTerminalSequences,
	Text,
	TUI_KEYBINDINGS,
	visibleWidth,
} from "@earendil-works/pi-tui";
import { expandHint } from "../lib/surface/tui/glyphs.ts";
import { registerCodeTool } from "./code/tool.ts";
import { registerProjectTool } from "./bytefly/project/tool.ts";
import { registerReadTool } from "./file-read/tool.ts";
import fileOpen from "./file-open/index.ts";
import { registerGitTool } from "./git/tool.ts";
import { createWorktreeRuntime } from "./git/worktree/runtime.ts";
import { registerTools as registerWorktreeTools } from "./git/worktree/tools.ts";
import { registerTools as registerGoalTools } from "./goal/tools.ts";
import type { GoalRuntime } from "./goal/runtime.ts";
import { registerTools as registerJobTools } from "./job/tools.ts";
import type { JobRecord, JobsRuntime } from "./job/types.ts";
import { registerTools as registerMemoryTools } from "./memory/tools.ts";
import type { MemoryRuntime } from "./memory/runtime.ts";
import { registerTools as registerPlanTools } from "./plan/tools/register.ts";
import type { PlanRuntime } from "./plan/runtime.ts";
import type { PlanWebReview } from "./plan/web/server.ts";
import { registerTools as registerQuestionTools } from "./question/tools.ts";
import subagent from "./subagent/index.ts";
import { registerTools as registerTodoTools } from "./todo/tools.ts";
import type { TodoRuntime } from "./todo/runtime.ts";
import { registerFetchTool } from "./web-access/fetch/tool.ts";
import { registerSearchTool } from "./web-access/search/tool.ts";
import { isClassified } from "../lib/host/policy.ts";
import { ROUTE_EXEMPT, ROUTES } from "../lib/host/routing.ts";

interface Annotations {
	readOnlyHint?: boolean;
	destructiveHint?: boolean;
	idempotentHint?: boolean;
	openWorldHint?: boolean;
}

interface CapturedTool {
	name: string;
	label?: unknown;
	description?: unknown;
	promptSnippet?: unknown;
	promptGuidelines?: unknown;
	parameters?: unknown;
	outputSchema?: unknown;
	annotations?: Annotations;
	executionMode?: unknown;
	exposure?: unknown;
	defaultActive?: unknown;
	renderCall?: unknown;
	renderResult?: unknown;
}

const EXPECTED_TOOLS = [
	"code",
	"git",
	"goal",
	"job",
	"memory",
	"open_path",
	"plan",
	"project",
	"question",
	"read_doc",
	"subagent",
	"todo",
	"web_fetch",
	"web_search",
	"worktree",
] as const;

const ACTION_TOOLS = ["code", "git", "job", "memory", "plan", "project", "todo", "worktree"] as const;

const VALID_EXPOSURES = new Set(["codemode", "model-only", "deferred", "hidden"]);

function captureTools(): CapturedTool[] {
	const tools: CapturedTool[] = [];
	const record = (tool: unknown): void => {
		tools.push(tool as CapturedTool);
	};
	const pi = {
		registerTool: record,
		registerCommand: () => {},
		registerShortcut: () => {},
		registerEntryRenderer: () => {},
		registerMessageRenderer: () => {},
		registerToolRenderer: () => {},
		registerMarkdownTransformer: () => {},
		registerFlag: () => {},
		getFlag: () => false,
		on: () => () => {},
		events: { on: () => () => {}, emit: () => {} },
		appendEntry: () => {},
		sendMessage: () => {},
		sendUserMessage: () => {},
		getActiveTools: () => tools.map((tool) => tool.name),
		setActiveTools: () => {},
		getAllTools: () => tools,
		setSessionName: () => {},
		getSessionName: () => "tool-surface-test",
		getSettings: () => ({}),
		exec: async () => ({ stdout: "", stderr: "", code: 0 }),
	} as unknown as ExtensionAPI;

	registerGoalTools(pi, {} as unknown as GoalRuntime);
	registerTodoTools(pi, {} as unknown as TodoRuntime);
	registerPlanTools(pi, { plans: {} } as unknown as PlanRuntime, { web: {} as unknown as PlanWebReview });
	registerProjectTool(pi, { gitAvailable: () => false });
	registerQuestionTools(pi);
	registerJobTools(pi, {} as unknown as JobsRuntime);
	registerMemoryTools(pi, {} as unknown as MemoryRuntime);
	registerGitTool(pi);
	registerWorktreeTools(pi, createWorktreeRuntime(pi));
	registerCodeTool(pi);
	registerReadTool(pi);
	fileOpen(pi);
	registerSearchTool(pi);
	registerFetchTool(pi);
	subagent(pi);
	return tools;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Whether any object schema in a (possibly union) output declares an `error` property. */
function declaresError(schema: unknown): boolean {
	if (Array.isArray(schema)) return schema.some(declaresError);
	if (!isRecord(schema)) return false;
	const properties = schema.properties;
	if (isRecord(properties) && "error" in properties) return true;
	return Object.values(schema).some(declaresError);
}

function nonEmptyString(value: unknown): boolean {
	return typeof value === "string" && value.trim() !== "";
}

/** Input properties in a schema (including array items and nested objects) with no description. */
function missingParameterDescriptions(schema: unknown, at = "", out: string[] = []): string[] {
	if (!isRecord(schema)) return out;
	const properties = schema.properties;
	if (isRecord(properties)) {
		for (const [key, value] of Object.entries(properties)) {
			const path = at === "" ? key : `${at}.${key}`;
			if (!isRecord(value) || !nonEmptyString(value.description)) out.push(path);
			missingParameterDescriptions(value, path, out);
		}
	}
	if (isRecord(schema.items)) missingParameterDescriptions(schema.items, `${at}[]`, out);
	return out;
}

function actionEnumOf(tool: CapturedTool): string[] | undefined {
	if (!isRecord(tool.parameters) || !isRecord(tool.parameters.properties)) return undefined;
	const action = tool.parameters.properties.action;
	if (!isRecord(action) || !Array.isArray(action.enum)) return undefined;
	return action.enum.filter((value): value is string => typeof value === "string");
}

const previousKeybindings = getKeybindings();
setKeybindings(
	new KeybindingsManager({
		...TUI_KEYBINDINGS,
		"app.tools.expand": { defaultKeys: "ctrl+o", description: "Toggle tool output" },
	}),
);
afterAll(() => setKeybindings(previousKeybindings));

const RULES = [
	"call-line",
	"outcome",
	"compact",
	"expand",
	"streaming",
	"width",
	"sanitize",
	"error",
	"artifact",
	"height",
] as const;
type RuleId = (typeof RULES)[number];
type ToolName = (typeof EXPECTED_TOOLS)[number];

interface Sample {
	args: Record<string, unknown>;
	details: unknown;
	text: string;
	outcome: RegExp;
	untrusted: readonly string[];
	air?: boolean;
	longPath?: string;
	partial?: unknown;
}

const JOB_USAGE = { input: 100, output: 20, cacheRead: 0, cacheWrite: 0, cost: 0, contextTokens: 0, turns: 1 };

function jobRecord(index: number, patch: Partial<JobRecord> = {}): JobRecord {
	return {
		id: `j${index}`,
		label: `job ${index}`,
		command: `echo ${index}`,
		cwd: "/repo",
		pid: null,
		status: "exited",
		exitCode: 0,
		signal: null,
		startedAt: 1000,
		finishedAt: 2200,
		logPath: `/tmp/j${index}.log`,
		droppedBytes: 0,
		detached: false,
		wake: false,
		stdin: false,
		sessionId: "s1",
		seen: false,
		held: false,
		lastLine: "",
		statusPath: null,
		startToken: null,
		...patch,
	};
}

const SUBAGENT_OUTPUT = Array.from(
	{ length: 5 },
	(_, i) => `Report line ${i + 1}: the gate checks the ten rules against every captured tool.`,
).join("\n");
const SUBAGENT_RESULT = {
	agent: "worker",
	task: "Fix the gate",
	exitCode: 0,
	items: [{ type: "text", text: SUBAGENT_OUTPUT }],
	omittedItems: 1,
	finalOutput: SUBAGENT_OUTPUT,
	stderrExcerpt: "",
	usage: JOB_USAGE,
	model: "deepseek-flash",
	startedAt: 1000,
	finishedAt: 2500,
	logPath: "/tmp/subagent.log",
};
const SUBAGENT_RUNNING = {
	mode: "single",
	total: 1,
	results: [
		{
			...SUBAGENT_RESULT,
			exitCode: -1,
			items: [],
			omittedItems: 0,
			finalOutput: "",
			startedAt: undefined,
			finishedAt: undefined,
			usage: { ...JOB_USAGE, turns: 0 },
		},
	],
};
const READ_TEXT = Array.from({ length: 25 }, (_, i) => `Line ${i + 1} of the report`).join("\n");
const READ_PATH = "/repo/packages/pi-bytefly/docs/long-report.pdf";
const OPEN_PATH = "packages/pi-bytefly/extensions/file-open/index.ts";
const TODO_ITEMS = [
	{ content: "Ship the gate", status: "in_progress" },
	{ content: "Run checks", status: "pending" },
];
const QUESTION = {
	id: "q1",
	header: "Color",
	question: "Which ink?",
	options: [{ label: "Blue" }, { label: "Green" }],
	allowOther: true,
	multiSelect: false,
};
const ANSWER = {
	id: "q1",
	header: "Color",
	question: "Which ink?",
	values: ["Blue"],
	labels: ["Blue"],
	wasCustom: false,
	indices: [0],
};
const MANAGED = Array.from({ length: 7 }, (_, i) => {
	const name = `card-${1877 + i}`;
	return {
		name,
		path: `.pi/worktrees/${name}`,
		branch: `worktree-${name}`,
		marks: i === 0 ? ["current", "clean"] : ["clean"],
	};
});

const SAMPLES: Record<ToolName, Sample> = {
	code: {
		args: { action: "explore", query: "auth" },
		details: {
			action: "explore",
			argv: ["explore", "auth", "--path", "/repo"],
			exitCode: 0,
			output: "auth.ts:12-120 login session\nsession.ts:4-40 createSession",
		},
		text: "auth.ts:12-120 login session\nsession.ts:4-40 createSession",
		outcome: /explore auth/,
		untrusted: ["args.query", "details.output"],
	},
	git: {
		args: { action: "commit", message: "Hold the rubric" },
		details: {
			action: "commit",
			argv: ["commit", "-m", "Hold the rubric"],
			exitCode: 0,
			sha: "abcdef1234567",
			branch: "main",
		},
		text: "",
		outcome: /commit abcdef1/,
		untrusted: ["args.message", "details.branch"],
	},
	goal: {
		args: { objective: "" },
		details: { action: "clear", goal: null },
		text: "Goal cleared.",
		outcome: /Cleared the goal/,
		untrusted: ["args.objective"],
	},
	job: {
		args: { action: "list" },
		details: {
			action: "list",
			sessionId: "s1",
			jobs: Array.from({ length: 9 }, (_, i) => {
				const n = i + 1;
				return n === 9
					? jobRecord(n, { label: "verify", status: "failed", exitCode: 1, startedAt: 9000, finishedAt: 9500 })
					: jobRecord(n);
			}),
		},
		text: "Jobs (9)",
		outcome: /exit 1/,
		untrusted: ["details.jobs.0.label", "details.jobs.8.label"],
	},
	memory: {
		args: { action: "list" },
		details: {
			action: "list",
			scope: "project",
			project: Array.from({ length: 13 }, (_, i) => `note ${i + 1}`),
			global: ["global note"],
			changed: false,
		},
		text: "Memory (13 project, 1 global).",
		outcome: /13 project/,
		untrusted: ["details.project.0", "details.global.0"],
	},
	open_path: {
		args: { path: OPEN_PATH },
		details: { target: `/repo/${OPEN_PATH}`, reveal: false },
		text: `Opened /repo/${OPEN_PATH}`,
		outcome: /Opened/,
		untrusted: ["args.path", "details.target"],
		longPath: OPEN_PATH,
	},
	plan: {
		args: { action: "present", file: "/home/gavin/.pi/plans/2026-12-25-gate.md" },
		details: {
			action: "present",
			answer: "approved",
			signed: true,
			plan: "# Gate\n\nShip the gate.\n",
			planPath: "/home/gavin/.pi/plans/2026-12-25-gate.md",
			relativePath: "~/.pi/plans/2026-12-25-gate.md",
		},
		text: "Plan approved.",
		outcome: /Plan approved/,
		untrusted: ["args.file", "details.relativePath", "details.planPath"],
	},
	project: {
		args: { action: "verify", command: "bun run check" },
		details: {
			action: "verify",
			ok: true,
			message: "Recorded project.check = bun run check in /repo/.pi/bytefly.json",
			command: "bun run check",
			path: "/repo/.pi/bytefly.json",
		},
		text: "Recorded project.check = bun run check in /repo/.pi/bytefly.json",
		outcome: /Recorded project\.check/,
		untrusted: ["args.command", "details.command", "details.path", "details.message"],
	},
	question: {
		args: {
			questions: [{ question: "Which ink?", header: "Color", options: [{ label: "Blue" }, { label: "Green" }] }],
		},
		details: { questions: [QUESTION], answers: [ANSWER], cancelled: false },
		text: "Color: Blue",
		outcome: /Color: Blue/,
		untrusted: [
			"args.questions.0.header",
			"args.questions.0.question",
			"details.questions.0.header",
			"details.questions.0.options.0.label",
			"details.answers.0.header",
			"details.answers.0.labels.0",
		],
	},
	read_doc: {
		args: { path: READ_PATH },
		details: {
			path: READ_PATH,
			format: "pdf",
			bytes: 2048,
			chars: 1200,
			startIndex: 0,
			nextIndex: 1200,
			truncated: false,
			text: READ_TEXT,
		},
		text: "Path: long-report.pdf",
		outcome: /PDF.*chars/,
		untrusted: ["args.path", "details.text"],
		longPath: READ_PATH,
	},
	subagent: {
		args: { agent: "worker", task: "Fix the gate" },
		details: { mode: "single", total: 1, results: [SUBAGENT_RESULT] },
		text: SUBAGENT_OUTPUT,
		outcome: /✓.*worker/,
		untrusted: [
			"args.agent",
			"args.task",
			"details.results.0.agent",
			"details.results.0.task",
			"details.results.0.finalOutput",
			"details.results.0.logPath",
		],
		partial: SUBAGENT_RUNNING,
	},
	todo: {
		args: { todos: TODO_ITEMS },
		details: { todos: TODO_ITEMS, action: "write" },
		text: "1/2 completed",
		outcome: /Ship the gate/,
		untrusted: ["args.todos.0.content", "details.todos.0.content", "details.todos.1.content"],
	},
	web_fetch: {
		args: { url: "https://example.com/docs" },
		details: {
			url: "https://example.com/docs",
			finalUrl: "https://example.com/docs",
			title: "Example Docs",
			status: 200,
			contentType: "text/html",
			text: "Hello world",
			totalChars: 1200,
			startIndex: 0,
			nextIndex: 1200,
			truncated: false,
			cached: false,
			matches: [],
			matchesTruncated: false,
			fetchedAt: "2026-12-25T00:00:00.000Z",
		},
		text: "Example Docs",
		outcome: /Example Docs.*200/,
		untrusted: ["args.url", "details.title", "details.finalUrl"],
	},
	web_search: {
		args: { query: "transcript rubric" },
		details: {
			query: "transcript rubric",
			provider: "duckduckgo",
			answer: "A rubric holds ten rules.",
			results: Array.from({ length: 7 }, (_, i) => ({
				title: `Result ${i + 1}`,
				url: `https://example.com/${i + 1}`,
				snippet: `Snippet ${i + 1}`,
			})),
			truncated: false,
			fetchedAt: "2026-12-25T00:00:00.000Z",
		},
		text: "Search results",
		outcome: /7 results/,
		untrusted: [
			"args.query",
			"details.query",
			"details.answer",
			"details.results.0.title",
			"details.results.0.url",
			"details.results.0.snippet",
		],
	},
	worktree: {
		args: { action: "list" },
		details: { action: "list", active: null, inactiveOverrides: [], managed: MANAGED },
		text: "No worktrees",
		outcome: /card-1877/,
		untrusted: ["details.managed.0.name", "details.managed.0.branch", "details.managed.1.name"],
	},
};

const GAPS: Record<RuleId, readonly ToolName[]> = {
	"call-line": [],
	outcome: [],
	compact: [],
	expand: [],
	streaming: [],
	width: [],
	sanitize: [],
	error: [],
	artifact: [],
	height: [],
};

const COLLAPSED_ROWS: Record<ToolName, number> = {
	code: 1,
	git: 1,
	goal: 1,
	job: 10,
	memory: 17,
	open_path: 1,
	plan: 2,
	project: 1,
	question: 1,
	read_doc: 1,
	subagent: 5,
	todo: 1,
	web_fetch: 1,
	web_search: 14,
	worktree: 7,
};

const CWD = "/repo";
const ERROR_TEXT = "Error: first sentence. Second sentence.\nThird line.";
const HOSTILE = "\n\u001b[31m\u0007";
const PROGRESS_TOOLS = new Set<ToolName>(["code", "git", "job", "read_doc", "subagent", "web_fetch", "web_search"]);
const plainTheme = {
	fg: (_token: string, text: string) => text,
	bold: (text: string) => text,
	bg: (_token: string, text: string) => text,
} as unknown as Theme;
const EXPAND_HINT = expandHint(plainTheme);

interface Draw {
	component: Component;
	lines: readonly string[];
	roles: Set<string>;
	width: number;
}

type CallRenderer = (args: unknown, theme: Theme, context: Record<string, unknown>) => Component;
type ResultRenderer = (
	result: { content: ReadonlyArray<{ type: string; text?: string }>; details: unknown; isError?: boolean },
	options: Record<string, unknown>,
	theme: Theme,
	context: Record<string, unknown>,
) => Component;

function recordingTheme(): { theme: Theme; roles: Set<string> } {
	const roles = new Set<string>();
	const theme = {
		fg: (token: string, text: string) => {
			roles.add(token);
			return text;
		},
		bold: (text: string) => text,
		bg: (_token: string, text: string) => text,
	} as unknown as Theme;
	return { theme, roles };
}

function renderToolCall(tool: CapturedTool, args: unknown, width: number, argsComplete: boolean): Draw {
	const { theme, roles } = recordingTheme();
	const context = { lastComponent: undefined, argsComplete, cwd: CWD, state: undefined, invalidate: () => {} };
	const component = (tool.renderCall as CallRenderer)(args, theme, context);
	const lines = component.render(width);
	return { component, lines, roles, width };
}

function renderToolResult(
	tool: CapturedTool,
	sample: Sample,
	width: number,
	options: { expanded: boolean; isPartial?: boolean; details?: unknown; text?: string; isError?: boolean },
): Draw {
	const { theme, roles } = recordingTheme();
	const details = "details" in options ? options.details : sample.details;
	const result = {
		content: [{ type: "text", text: options.text ?? sample.text }],
		details,
		isError: options.isError,
	};
	const hostOptions: Record<string, unknown> = {
		expanded: options.expanded,
		isPartial: options.isPartial === true,
		...(tool.name === "subagent" ? { now: 0 } : {}),
	};
	const context = {
		lastComponent: undefined,
		args: sample.args,
		state: undefined,
		invalidate: () => {},
		isError: options.isError === true,
		cwd: CWD,
		durationMs: undefined,
	};
	const component = (tool.renderResult as ResultRenderer)(result, hostOptions, theme, context);
	const lines = component.render(width);
	return { component, lines, roles, width };
}

interface Draws {
	tool: CapturedTool;
	name: ToolName;
	sample: Sample;
	call40: Draw;
	call80: Draw;
	callIncomplete: Draw;
	collapsed80: Draw;
	expanded80: Draw;
	collapsed40: Draw;
	expanded40: Draw;
	errorCollapsed: Draw;
	errorExpanded: Draw;
}

function buildDraws(tool: CapturedTool, name: ToolName, sample: Sample): Draws {
	return {
		tool,
		name,
		sample,
		call40: renderToolCall(tool, sample.args, 40, true),
		call80: renderToolCall(tool, sample.args, 80, true),
		callIncomplete: renderToolCall(tool, sample.args, 80, false),
		collapsed80: renderToolResult(tool, sample, 80, { expanded: false }),
		expanded80: renderToolResult(tool, sample, 80, { expanded: true }),
		collapsed40: renderToolResult(tool, sample, 40, { expanded: false }),
		expanded40: renderToolResult(tool, sample, 40, { expanded: true }),
		errorCollapsed: renderToolResult(tool, sample, 80, {
			expanded: false,
			text: ERROR_TEXT,
			details: {},
			isError: true,
		}),
		errorExpanded: renderToolResult(tool, sample, 80, {
			expanded: true,
			text: ERROR_TEXT,
			details: {},
			isError: true,
		}),
	};
}

function hostileSample(sample: Sample): Sample {
	const root = structuredClone({ args: sample.args, details: sample.details, text: sample.text }) as {
		args: Record<string, unknown>;
		details: unknown;
		text: string;
	};
	for (const path of sample.untrusted) {
		const keys = path.split(".");
		let node = root as Record<string, unknown>;
		for (const key of keys.slice(0, -1)) node = node[key] as Record<string, unknown>;
		const last = keys[keys.length - 1] ?? "";
		node[last] = `${String(node[last] ?? "")}${HOSTILE}`;
	}
	return { ...sample, args: root.args, details: root.details, text: root.text };
}

function fits(draw: Draw): boolean {
	return draw.lines.every((line) => visibleWidth(line) <= draw.width);
}

function firstNonEmpty(lines: readonly string[]): string | undefined {
	return lines.find((line) => line.trim() !== "");
}

function hasExpandHint(text: string): boolean {
	return text.includes(EXPAND_HINT);
}

type RuleCheck = (draws: Draws) => boolean;

const CHECKS: Record<RuleId, RuleCheck> = {
	"call-line": ({ tool, call40, call80 }) => {
		const ok = (draw: Draw) => {
			const line = draw.lines[0] ?? "";
			return draw.lines.length === 1 && fits(draw) && line.includes(tool.name) && line.trim().length > tool.name.length;
		};
		return ok(call40) && ok(call80);
	},
	outcome: ({ sample, collapsed80 }) => {
		const first = firstNonEmpty(collapsed80.lines);
		return first !== undefined && sample.outcome.test(first);
	},
	compact: ({ sample, call80, collapsed80 }) => {
		const lines = collapsed80.lines.map((line) => line.trim());
		const call = call80.lines.map((line) => line.trim()).join(" ");
		const first = lines.findIndex((line) => line !== "");
		const last = lines.findLastIndex((line) => line !== "");
		if (!sample.air && first >= 0 && lines.slice(first, last + 1).some((line) => line === "")) return false;
		let previous = "";
		for (const line of lines) {
			if (line === "") continue;
			if (line === call || line === previous) return false;
			previous = line;
		}
		return true;
	},
	expand: ({ collapsed80, expanded80 }) => {
		const collapsed = collapsed80.lines.join("\n");
		const expanded = expanded80.lines.join("\n");
		return (collapsed !== expanded) === hasExpandHint(collapsed);
	},
	streaming: ({ tool, name, sample, callIncomplete }) => {
		if (callIncomplete.lines.length !== 1) return false;
		if (!(callIncomplete.lines[0] ?? "").trimEnd().endsWith("…")) return false;
		if (!PROGRESS_TOOLS.has(name)) return true;
		const partial = renderToolResult(tool, sample, 80, {
			expanded: false,
			isPartial: true,
			details: sample.partial,
		});
		const text = partial.lines.join("\n");
		const working = partial.lines.some((line) => line.trim() !== "");
		return working && !partial.roles.has("error") && !/Error:/.test(text);
	},
	width: ({ sample, call40, collapsed80, expanded80, collapsed40, expanded40 }) => {
		const notBareText = !(collapsed80.component instanceof Text) && !(expanded80.component instanceof Text);
		const fitAll = fits(call40) && fits(collapsed80) && fits(expanded80) && fits(collapsed40) && fits(expanded40);
		const longPath = sample.longPath;
		const callText = stripTerminalSequences(call40.lines[0] ?? "");
		const pathClipped =
			longPath === undefined || (call40.lines.length === 1 && !callText.includes(longPath) && callText.includes("…"));
		return notBareText && fitAll && pathClipped;
	},
	sanitize: ({ tool, sample }) => {
		const hostile = hostileSample(sample);
		const call = renderToolCall(tool, hostile.args, 80, true);
		const collapsed = renderToolResult(tool, hostile, 80, { expanded: false });
		const expanded = renderToolResult(tool, hostile, 80, { expanded: true });
		const clean = (draw: Draw) => draw.lines.every((line) => !/\u001b\[31m|\u0007/.test(line));
		return call.lines.length === 1 && clean(call) && clean(collapsed) && clean(expanded);
	},
	error: ({ errorCollapsed, errorExpanded }) => {
		const collapsed = errorCollapsed.lines.join("\n");
		const expanded = errorExpanded.lines.join("\n");
		return (
			errorCollapsed.roles.has("error") &&
			errorExpanded.roles.has("error") &&
			collapsed.includes("first sentence.") &&
			collapsed.includes(EXPAND_HINT) &&
			!collapsed.includes("Third line.") &&
			expanded.includes("first sentence.") &&
			expanded.includes("Second sentence.") &&
			expanded.includes("Third line.")
		);
	},
	artifact: ({ tool, call80, collapsed80, expanded80 }) => {
		const call = call80.lines.join(" ").trim();
		const rows = [...collapsed80.lines, ...expanded80.lines].map((line) => line.trim()).filter(Boolean);
		const label = typeof tool.label === "string" ? tool.label : "";
		const metadata = [tool.description, tool.promptSnippet].filter(
			(value): value is string => typeof value === "string" && value.length >= 20,
		);
		if (rows.some((row) => row === call || row === tool.name || (label !== "" && row === label))) return false;
		return !metadata.some((text) => rows.some((row) => row.includes(text)));
	},
	height: ({ name, collapsed80 }) => COLLAPSED_ROWS[name] === collapsed80.lines.length,
};

interface Analysis {
	gaps: Record<RuleId, ToolName[]>;
	heights: Record<ToolName, number>;
	notes: string[];
}

function analyze(tools: readonly CapturedTool[]): Analysis {
	const byName = new Map(tools.map((tool) => [tool.name, tool]));
	const gaps: Record<RuleId, ToolName[]> = {
		"call-line": [],
		outcome: [],
		compact: [],
		expand: [],
		streaming: [],
		width: [],
		sanitize: [],
		error: [],
		artifact: [],
		height: [],
	};
	const heights = {} as Record<ToolName, number>;
	const notes: string[] = [];
	for (const name of EXPECTED_TOOLS) {
		const tool = byName.get(name);
		const sample = SAMPLES[name];
		if (tool === undefined) throw new Error(`${name} was not captured`);
		const draws = buildDraws(tool, name, sample);
		heights[name] = draws.collapsed80.lines.length;
		for (const rule of RULES) {
			let passed = false;
			try {
				passed = CHECKS[rule](draws);
			} catch (error) {
				notes.push(`${name}/${rule} threw: ${error instanceof Error ? error.message : String(error)}`);
			}
			if (!passed) gaps[rule].push(name);
		}
	}
	return { gaps, heights, notes };
}

describe("first-party tool surface", () => {
	const tools = captureTools();
	const byName = new Map(tools.map((tool) => [tool.name, tool]));

	test("registers every tool once and no unlisted tool", () => {
		expect(tools.map((tool) => tool.name).sort()).toEqual([...EXPECTED_TOOLS].sort());
		expect(new Set(tools.map((tool) => tool.name)).size).toBe(tools.length);
	});

	test("classifies every registered tool in the shared effect table", () => {
		for (const tool of tools) expect(isClassified(tool.name), tool.name).toBe(true);
	});

	test("keeps the declared exposure and activation exceptions", () => {
		const exposures = new Map<string, unknown>([
			["code", "deferred"],
			["job", "deferred"],
			["open_path", "deferred"],
			["project", "deferred"],
			["question", "model-only"],
			["read_doc", "deferred"],
			["web_fetch", "deferred"],
			["web_search", "deferred"],
		]);
		for (const tool of tools) {
			expect(tool.exposure, tool.name).toBe(exposures.get(tool.name));
			expect(tool.defaultActive, tool.name).toBeUndefined();
		}
	});

	for (const tool of tools) {
		describe(tool.name, () => {
			test("has prompt metadata on every channel", () => {
				expect(nonEmptyString(tool.label)).toBe(true);
				expect(nonEmptyString(tool.description)).toBe(true);
				expect(nonEmptyString(tool.promptSnippet)).toBe(true);
				expect(tool.promptGuidelines).toBeInstanceOf(Array);
				const guidelines = tool.promptGuidelines as unknown[];
				expect(guidelines.length).toBeGreaterThan(0);
				for (const guideline of guidelines) expect(nonEmptyString(guideline)).toBe(true);
				const route = ROUTES.find((row) => row.tool === tool.name);
				if (route !== undefined) expect(guidelines).toContain(route.rule);
				if (tool.exposure === "deferred" || tool.exposure === "codemode") {
					expect(route !== undefined || Object.prototype.hasOwnProperty.call(ROUTE_EXEMPT, tool.name), tool.name).toBe(
						true,
					);
				}
			});

			test("declares the annotations the permission surface reads", () => {
				expect(isRecord(tool.annotations)).toBe(true);
				const annotations = tool.annotations ?? {};
				expect(typeof annotations.readOnlyHint).toBe("boolean");
				expect(typeof annotations.openWorldHint).toBe("boolean");
				if (annotations.readOnlyHint === true) {
					expect(annotations.idempotentHint).toBeUndefined();
				} else {
					expect(typeof annotations.destructiveHint).toBe("boolean");
				}
				if (annotations.idempotentHint !== undefined) expect(typeof annotations.idempotentHint).toBe("boolean");
			});

			test("uses only the declared execution mode and non-default exposure", () => {
				expect(tool.executionMode === undefined || tool.executionMode === "sequential").toBe(true);
				expect(tool.exposure === undefined || VALID_EXPOSURES.has(String(tool.exposure))).toBe(true);
				expect(tool.defaultActive === undefined || tool.defaultActive === false).toBe(true);
			});

			test("publishes an object parameter schema and an output schema that can carry error", () => {
				expect(isRecord(tool.parameters)).toBe(true);
				const parameters = tool.parameters as Record<string, unknown>;
				expect(parameters.type).toBe("object");
				expect(isRecord(parameters.properties)).toBe(true);
				expect(Object.keys(parameters.properties as Record<string, unknown>).length).toBeGreaterThan(0);
				expect(tool.outputSchema).toBeDefined();
				expect(declaresError(tool.outputSchema)).toBe(true);
			});

			test("describes every published parameter", () => {
				const missing = missingParameterDescriptions(tool.parameters).sort();
				expect(missing, tool.name).toEqual([]);
			});

			test("owns both transcript renderers", () => {
				expect(typeof tool.renderCall).toBe("function");
				expect(typeof tool.renderResult).toBe("function");
			});
		});
	}

	test("every action-shaped tool is covered by the action-fields guard", () => {
		const actionTools = tools
			.filter((tool) => actionEnumOf(tool) !== undefined)
			.map((tool) => tool.name)
			.sort();
		expect(actionTools).toEqual([...ACTION_TOOLS].sort());
	});

	test("the action enum names are unique non-empty verbs", () => {
		for (const tool of tools) {
			const actions = actionEnumOf(tool);
			if (actions === undefined) continue;
			expect(actions.length).toBeGreaterThan(0);
			expect(new Set(actions).size).toBe(actions.length);
			for (const action of actions) expect(action.trim()).not.toBe("");
		}
	});

	test("every captured tool has an output schema", () => {
		for (const name of EXPECTED_TOOLS) {
			expect(byName.get(name)?.outputSchema).toBeDefined();
		}
	});

	test("states the ten rule ids in order in the README", () => {
		const readme = readFileSync(new URL("../lib/surface/tui/README.md", import.meta.url), "utf8");
		const section = readme.split("### The ten-point block rubric")[1]?.split("\n### ")[0] ?? "";
		const ids = [...section.matchAll(/^\d+\.\s+\*\*`([a-z-]+)`\*\*/gm)].map((match) => match[1]);
		expect(ids).toEqual([...RULES]);
	});

	test("declares one sample for every captured tool", () => {
		expect(Object.keys(SAMPLES).sort()).toEqual([...EXPECTED_TOOLS].sort());
	});

	const analysis = analyze(tools);

	test("holds every captured tool to the ten-point block rubric", () => {
		const measured = Object.fromEntries(RULES.map((rule) => [rule, analysis.gaps[rule].slice().sort()]));
		const seeded = Object.fromEntries(RULES.map((rule) => [rule, [...GAPS[rule]].sort()]));
		expect(measured, `gap ledger${analysis.notes.length > 0 ? ` (${analysis.notes.join("; ")})` : ""}`).toEqual(seeded);
	});

	test("pins collapsed heights at 80 columns", () => {
		expect(analysis.heights).toEqual(COLLAPSED_ROWS);
	});

	const WIDTH_BUILT = [
		"code",
		"goal",
		"memory",
		"open_path",
		"question",
		"read_doc",
		"todo",
		"web_fetch",
		"web_search",
	] as const satisfies readonly ToolName[];

	test("builds converted results at 20 and 40 columns with the width kit", () => {
		for (const name of WIDTH_BUILT) {
			const tool = byName.get(name);
			if (tool === undefined) throw new Error(`${name} was not captured`);
			for (const width of [20, 40]) {
				for (const expanded of [false, true]) {
					const draw = renderToolResult(tool, SAMPLES[name], width, { expanded });
					expect(draw.component instanceof Text, `${name}/${width}/${expanded}`).toBe(false);
					expect(fits(draw), `${name}/${width}/${expanded}: ${draw.lines.join(" | ")}`).toBe(true);
				}
			}
		}
	});

	test("clips rows with … and wraps prose at narrow columns", () => {
		const openPath = byName.get("open_path");
		if (openPath === undefined) throw new Error("open_path was not captured");
		const row = renderToolResult(openPath, SAMPLES.open_path, 20, { expanded: false });
		expect(row.lines.join("\n")).toContain("…");
		expect(row.lines.join("\n")).toContain("index.ts");

		const memory = byName.get("memory");
		if (memory === undefined) throw new Error("memory was not captured");
		const narrow = renderToolResult(memory, SAMPLES.memory, 20, { expanded: false });
		const wide = renderToolResult(memory, SAMPLES.memory, 80, { expanded: false });
		expect(narrow.lines.length).toBeGreaterThan(wide.lines.length);
		expect(narrow.lines.join("\n")).not.toContain("…");

		const readDoc = byName.get("read_doc");
		if (readDoc === undefined) throw new Error("read_doc was not captured");
		const previewWide = renderToolResult(readDoc, SAMPLES.read_doc, 80, { expanded: true });
		const previewNarrow = renderToolResult(readDoc, SAMPLES.read_doc, 20, { expanded: true });
		expect(previewNarrow.lines.length).toBeGreaterThan(previewWide.lines.length);
		expect(fits(previewNarrow)).toBe(true);
	});

	test("todo's expanded rail caps long lists with an omitted count", () => {
		const todo = byName.get("todo");
		if (todo === undefined) throw new Error("todo was not captured");
		const todos = Array.from({ length: 30 }, (_, i) => ({ content: `Task ${i + 1}`, status: "pending" }));
		const draw = renderToolResult(todo, { ...SAMPLES.todo, args: { todos }, details: { todos, action: "write" } }, 80, {
			expanded: true,
		});
		const text = draw.lines.join("\n");
		expect(text).toContain("Task 12");
		expect(text).not.toContain("Task 13");
		expect(text).toContain("… 18 more");
		expect(fits(draw)).toBe(true);
	});

	test("memory add duplicate omits the stored note", () => {
		const memory = byName.get("memory");
		if (memory === undefined) throw new Error("memory was not captured");
		const stored = "Run the check from the repo root with bun.";
		const duplicate: Sample = {
			...SAMPLES.memory,
			args: { action: "add", note: stored },
			details: {
				action: "add",
				scope: "project",
				project: [],
				global: [],
				changed: false,
				entry: stored,
				existing: stored,
			},
			text: `Already in project memory: ${stored}`,
		};
		const duplicateDraw = renderToolResult(memory, duplicate, 80, { expanded: false });
		const duplicateText = duplicateDraw.lines.join("\n");
		expect(duplicateDraw.component instanceof Text).toBe(false);
		expect(duplicateText).toContain("Already in project memory");
		expect(duplicateText).not.toContain(stored);

		const near: Sample = {
			...duplicate,
			details: {
				...(duplicate.details as Record<string, unknown>),
				entry: "Run the check from the repo root",
				existing: `[gavin] ${stored}`,
			},
		};
		const nearDraw = renderToolResult(memory, near, 80, { expanded: false });
		expect(nearDraw.lines.join("\n")).toContain("Already in project memory (near-duplicate)");
		expect(nearDraw.lines.join("\n")).not.toContain(stored);
	});

	test("web_fetch and read_doc expansions show every returned line", () => {
		const fetch = byName.get("web_fetch");
		if (fetch === undefined) throw new Error("web_fetch was not captured");
		const collapsed = renderToolResult(fetch, SAMPLES.web_fetch, 80, { expanded: false });
		const expanded = renderToolResult(fetch, SAMPLES.web_fetch, 80, { expanded: true });
		expect(collapsed.lines.join("\n")).toContain(EXPAND_HINT);
		expect(collapsed.lines.join("\n")).not.toContain("Hello world");
		expect(expanded.lines.join("\n")).toContain("Hello world");
		expect(expanded.lines.join("\n")).not.toContain(EXPAND_HINT);

		const text = Array.from({ length: 30 }, (_, i) => `Body line ${i + 1}`).join("\n");
		const long: Sample = {
			...SAMPLES.web_fetch,
			details: { ...(SAMPLES.web_fetch.details as Record<string, unknown>), text },
		};
		const full = renderToolResult(fetch, long, 80, { expanded: true });
		const drawn = full.lines.join("\n");
		expect(drawn).toContain("Body line 20");
		expect(drawn).toContain("Body line 30");
		expect(drawn).not.toContain("more lines");
		expect(fits(full)).toBe(true);

		const truncated: Sample = {
			...long,
			details: { ...(long.details as Record<string, unknown>), totalChars: 3000, nextIndex: 800, truncated: true },
		};
		expect(renderToolResult(fetch, truncated, 80, { expanded: false }).lines.join("\n")).toContain("next at 800");

		const readDoc = byName.get("read_doc");
		if (readDoc === undefined) throw new Error("read_doc was not captured");
		const readCollapsed = renderToolResult(readDoc, SAMPLES.read_doc, 80, { expanded: false });
		const readExpanded = renderToolResult(readDoc, SAMPLES.read_doc, 80, { expanded: true });
		expect(readCollapsed.lines.join("\n")).not.toContain("Line 1 of the report");
		expect(readExpanded.lines.join("\n")).toContain("Line 25 of the report");
		expect(readExpanded.lines.join("\n")).not.toContain("more lines");
	});

	test("web_fetch expands find matches as numbered rows", () => {
		const fetch = byName.get("web_fetch");
		if (fetch === undefined) throw new Error("web_fetch was not captured");
		const found: Sample = {
			...SAMPLES.web_fetch,
			args: { url: "https://example.com/docs", find: ["rubric"] },
			details: {
				...(SAMPLES.web_fetch.details as Record<string, unknown>),
				text: "1. [offset 10] a rubric holds ten rules",
				matches: [
					{ query: "rubric", offset: 10, passage: "a rubric holds ten rules" },
					{ query: "rubric", offset: 120, passage: "another rubric row" },
				],
			},
		};
		const expanded = renderToolResult(fetch, found, 80, { expanded: true });
		const drawn = expanded.lines.join("\n");
		expect(drawn).toContain("2 match(es)");
		expect(drawn).toContain("1. [offset 10] a rubric holds ten rules");
		expect(drawn).toContain("2. [offset 120] another rubric row");
		expect(fits(expanded)).toBe(true);
	});

	test("web_fetch expands its own reported error", () => {
		const fetch = byName.get("web_fetch");
		if (fetch === undefined) throw new Error("web_fetch was not captured");
		const failed: Sample = {
			...SAMPLES.web_fetch,
			details: {
				...(SAMPLES.web_fetch.details as Record<string, unknown>),
				error: "first sentence. Second sentence.\nThird line.",
			},
			text: ERROR_TEXT,
		};
		const collapsed = renderToolResult(fetch, failed, 80, { expanded: false });
		const expanded = renderToolResult(fetch, failed, 80, { expanded: true });
		expect(collapsed.lines.join("\n")).toContain("first sentence.");
		expect(collapsed.lines.join("\n")).toContain(EXPAND_HINT);
		expect(collapsed.lines.join("\n")).not.toContain("Third line.");
		expect(expanded.lines.join("\n")).toContain("Third line.");
	});

	test("web_fetch drops whole meta cells at narrow width", () => {
		const fetch = byName.get("web_fetch");
		if (fetch === undefined) throw new Error("web_fetch was not captured");
		const draw = renderToolResult(fetch, SAMPLES.web_fetch, 30, { expanded: false });
		const row = draw.lines[0] ?? "";
		expect(row).toContain("Example Docs");
		expect(row).toContain("200");
		expect(row).toContain("…");
		expect(row).not.toContain("1,200");
		expect(fits(draw)).toBe(true);
	});

	test("web_search wraps the answer row instead of clipping it", () => {
		const search = byName.get("web_search");
		if (search === undefined) throw new Error("web_search was not captured");
		const long: Sample = {
			...SAMPLES.web_search,
			details: {
				...(SAMPLES.web_search.details as Record<string, unknown>),
				answer: "A rubric holds ten rules and every row of the answer stays readable at the edge.",
				results: [],
			},
		};
		const narrow = renderToolResult(search, long, 20, { expanded: false });
		const text = narrow.lines.join("\n");
		expect(text).toContain("Answer:");
		expect(text).toContain("edge.");
		expect(narrow.lines.length).toBeGreaterThan(3);
		expect(fits(narrow)).toBe(true);
	});

	test("web_search keeps the result structure when the provider is none", () => {
		const search = byName.get("web_search");
		if (search === undefined) throw new Error("web_search was not captured");
		const none: Sample = {
			...SAMPLES.web_search,
			details: {
				...(SAMPLES.web_search.details as Record<string, unknown>),
				provider: "none",
				answer: "",
				results: [],
			},
		};
		const draw = renderToolResult(search, none, 80, { expanded: false });
		expect(draw.lines[0]).toBe("");
		const first = firstNonEmpty(draw.lines);
		expect(first).toBeDefined();
		expect(first ?? "").toContain("via none");
		expect(first ?? "").toContain("0 results");
		expect(fits(draw)).toBe(true);
	});

	test("keeps a streaming marker's escapes under a painted theme", () => {
		const sentinel = (code: string) => `\u001b[${code}m`;
		const theme = {
			fg: (token: string, text: string) => `${sentinel(token === "dim" ? "2" : "90")}${text}${sentinel("0")}`,
			bold: (text: string) => `${sentinel("1")}${text}${sentinel("0")}`,
			bg: (_token: string, text: string) => text,
		} as unknown as Theme;
		const tool = byName.get("goal");
		if (tool === undefined) throw new Error("goal was not captured");
		const context = { lastComponent: undefined, argsComplete: false, cwd: CWD, state: undefined, invalidate: () => {} };
		const lines = (tool.renderCall as CallRenderer)({ objective: "Ship the gate" }, theme, context).render(80);
		const line = lines[0] ?? "";
		expect(line.trimEnd().endsWith(`${sentinel("2")}…${sentinel("0")}`)).toBe(true);
		expect(line.replace(/\u001b\[[0-9;]*m/g, "")).not.toContain("[2m");
	});

	test("puts an incomplete workflow call's marker on its headline", () => {
		const tool = byName.get("subagent");
		if (tool === undefined) throw new Error("subagent was not captured");
		const args = {
			steps: [
				{ id: "scan", agent: "worker" },
				{ id: "fix", agent: "worker", from: "scan" },
			],
		};
		const context = { lastComponent: undefined, argsComplete: false, cwd: CWD, state: undefined, invalidate: () => {} };
		const lines = (tool.renderCall as CallRenderer)(args, plainTheme, context).render(80);
		expect(lines.length).toBeGreaterThan(1);
		expect(lines[0]?.trimEnd().endsWith("…")).toBe(true);
		expect(lines.at(-1)?.trimEnd().endsWith("…")).toBe(false);
	});
});
