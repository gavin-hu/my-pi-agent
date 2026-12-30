/**
 * The tool-guide hooks: deferred and codemode rules reach the system prompt's rules while their own
 * guideline cannot render, the rules leave once the tool is active, the session carries one retained
 * `tool-guide-context` brief, and a bash result whose command a tool owns carries one reminder per
 * tool per session — never a block. No `tool_call` hook is registered.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { routeNudge, routeOf, routeRule } from "@gavin-hu/pi-bytefly/lib/host/routing.ts";
import {
	CODE_TOOL,
	CODEMODE_TOOL,
	GIT_TOOL,
	JOB_TOOL,
	OPEN_PATH_TOOL,
	READ_DOC_TOOL,
	TOOL_SEARCH_TOOL,
	WEB_FETCH_TOOL,
	WEB_SEARCH_TOOL,
	WORKTREE_TOOL,
} from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import {
	CODEMODE_INLINE_CODE_GUIDELINE,
	INLINE_CODE_GUIDELINE,
	INLINE_CODE_NUDGE,
} from "./advisory.ts";
import toolGuide, { TOOL_GUIDE_CONTEXT_TYPE, isToolGuideContext } from "./index.ts";
import { missingLine } from "./register.ts";

type Exposure = "direct" | "model-only" | "codemode" | "deferred" | "hidden";
interface FakeTool {
	name: string;
	exposure: Exposure;
}

interface PromptOptions {
	promptGuidelines: string[];
	hiddenTools: string[];
}
interface BeforeStartEvent {
	type: "before_agent_start";
	systemPromptOptions: PromptOptions;
}
interface Ctx {
	cwd: string;
}
interface ToolResultEvent {
	toolName: string;
	input?: Record<string, unknown>;
	content: { type: "text"; text: string }[];
	isError: boolean;
	structuredContent?: unknown;
}
interface ToolResultPatch {
	content?: { type?: string; text?: string }[];
	structuredContent?: unknown;
}
type RawHandler = (event: unknown, ctx: unknown) => unknown;

const ALL_TOOLS: readonly FakeTool[] = [
	{ name: GIT_TOOL, exposure: "direct" },
	{ name: WORKTREE_TOOL, exposure: "direct" },
	{ name: CODE_TOOL, exposure: "deferred" },
	{ name: JOB_TOOL, exposure: "direct" },
	{ name: READ_DOC_TOOL, exposure: "deferred" },
	{ name: WEB_FETCH_TOOL, exposure: "deferred" },
	{ name: WEB_SEARCH_TOOL, exposure: "deferred" },
	{ name: OPEN_PATH_TOOL, exposure: "codemode" },
	{ name: TOOL_SEARCH_TOOL, exposure: "model-only" },
];
const WITH_CODEMODE: readonly FakeTool[] = [...ALL_TOOLS, { name: CODEMODE_TOOL, exposure: "model-only" }];
const ACTIVE_TOOLS: readonly string[] = [GIT_TOOL, WORKTREE_TOOL, JOB_TOOL, TOOL_SEARCH_TOOL];
const ACTIVE_WITH_CODEMODE: readonly string[] = [...ACTIVE_TOOLS, CODEMODE_TOOL];

const tempDir = mkdtempSync(join(tmpdir(), "bytefly-tool-guide-routing-"));
afterAll(() => rmSync(tempDir, { recursive: true, force: true }));

function harness(tools: readonly FakeTool[] = ALL_TOOLS, active: readonly string[] = ACTIVE_TOOLS) {
	const handlers = new Map<string, RawHandler>();
	const commands: string[] = [];
	const pi = {
		on: (name: string, fn: RawHandler) => {
			handlers.set(name, fn);
			return () => {};
		},
		registerCommand: (name: string) => {
			commands.push(name);
		},
		getAllTools: () => tools,
		getActiveTools: () => active,
		exec: async () => {
			throw new Error("unexpected exec");
		},
	} as unknown as ExtensionAPI;
	toolGuide(pi);
	const handler = (name: string): RawHandler => {
		const found = handlers.get(name);
		if (found === undefined) throw new Error(`tool-guide registered no ${name} handler`);
		return found;
	};
	return {
		before: async (event: BeforeStartEvent, ctx: Ctx = { cwd: tempDir }) =>
			(await handler("before_agent_start")(event, ctx)) as
				| { message?: { customType?: unknown; content?: unknown; display?: unknown } }
				| undefined,
		result: (event: ToolResultEvent) => handler("tool_result")(event, undefined) as ToolResultPatch | undefined,
		context: (messages: unknown[]) =>
			handler("context")({ messages }, undefined) as { messages?: unknown[] } | undefined,
		handler,
		has: (name: string) => handlers.has(name),
		commands,
	};
}

function beforeEvent(promptGuidelines: string[] = [], hiddenTools: string[] = []): BeforeStartEvent {
	return { type: "before_agent_start", systemPromptOptions: { promptGuidelines, hiddenTools } };
}

function bashEvent(command: string, overrides: Partial<ToolResultEvent> = {}): ToolResultEvent {
	return {
		toolName: "bash",
		input: { command },
		content: [{ type: "text", text: "ok" }],
		isError: false,
		...overrides,
	};
}

const loadable = (tool: string): string => `${routeRule(tool)} Load it with \`tool_search\` first.`;
const matchOf = (command: string): string => {
	const words = command.split(" ");
	const program = words[0] === "codegraph" ? "codegraph" : "git";
	const match = routeOf(program, words.slice(1));
	if (match === undefined) throw new Error(`${command} did not route`);
	return routeNudge(match);
};

describe("before_agent_start routing rules", () => {
	test("writes the deferred and codemode rules into promptGuidelines while they are inactive", async () => {
		const { before } = harness();
		const existing = ["existing rule"];
		const event = beforeEvent(existing);
		const result = await before(event);
		expect(result?.message?.customType).toBe(TOOL_GUIDE_CONTEXT_TYPE);
		expect(result?.message?.content).toBe(missingLine());
		expect(result?.message?.display).toBe(false);
		expect(event.systemPromptOptions.promptGuidelines).toEqual([
			"existing rule",
			loadable(CODE_TOOL),
			loadable(READ_DOC_TOOL),
			loadable(WEB_FETCH_TOOL),
			loadable(WEB_SEARCH_TOOL),
			loadable(OPEN_PATH_TOOL),
			INLINE_CODE_GUIDELINE,
		]);
		expect(existing).toEqual(["existing rule"]);
	});

	test("drops a rule once its tool is active, without repeating the others", async () => {
		const { before } = harness(ALL_TOOLS, [...ACTIVE_TOOLS, READ_DOC_TOOL]);
		const event = beforeEvent();
		await before(event);
		expect(event.systemPromptOptions.promptGuidelines).toEqual([
			loadable(CODE_TOOL),
			loadable(WEB_FETCH_TOOL),
			loadable(WEB_SEARCH_TOOL),
			loadable(OPEN_PATH_TOOL),
			INLINE_CODE_GUIDELINE,
		]);
	});

	test("does not inject a direct tool's rule even when a mode deactivated it", async () => {
		const { before } = harness(ALL_TOOLS, [TOOL_SEARCH_TOOL]);
		const event = beforeEvent();
		await before(event);
		for (const tool of [GIT_TOOL, WORKTREE_TOOL, JOB_TOOL]) {
			expect(event.systemPromptOptions.promptGuidelines.some((rule) => rule.startsWith(routeRule(tool)))).toBe(false);
		}
		expect(event.systemPromptOptions.promptGuidelines).toHaveLength(6);
	});

	test("posts the advisory brief even when every tool is active", async () => {
		const { before } = harness(
			ALL_TOOLS,
			ALL_TOOLS.map((tool) => tool.name),
		);
		const event = beforeEvent();
		const result = await before(event);
		expect(event.systemPromptOptions.promptGuidelines).toEqual([INLINE_CODE_GUIDELINE]);
		expect(result?.message).toMatchObject({
			customType: TOOL_GUIDE_CONTEXT_TYPE,
			content: missingLine(),
			display: false,
		});
	});

	test("does not duplicate the inline-code guideline when the prompt already carries it", async () => {
		const { before } = harness(
			ALL_TOOLS,
			ALL_TOOLS.map((tool) => tool.name),
		);
		const event = beforeEvent([INLINE_CODE_GUIDELINE]);
		await before(event);
		expect(event.systemPromptOptions.promptGuidelines).toEqual([INLINE_CODE_GUIDELINE]);
	});

	test("points inline code at codemode while codemode is active", async () => {
		const { before } = harness(WITH_CODEMODE, ACTIVE_WITH_CODEMODE);
		const event = beforeEvent();
		await before(event);
		expect(event.systemPromptOptions.promptGuidelines).toContain(CODEMODE_INLINE_CODE_GUIDELINE);
		expect(event.systemPromptOptions.promptGuidelines).not.toContain(INLINE_CODE_GUIDELINE);
	});

	test("keeps the declared-tools rule while codemode is offered but inactive", async () => {
		const { before } = harness(WITH_CODEMODE, ACTIVE_TOOLS);
		const event = beforeEvent();
		await before(event);
		expect(event.systemPromptOptions.promptGuidelines).toContain(INLINE_CODE_GUIDELINE);
		expect(event.systemPromptOptions.promptGuidelines).not.toContain(CODEMODE_INLINE_CODE_GUIDELINE);
	});

	test("uses the hidden snapshot for the inline rule and reminder", async () => {
		const { before, result } = harness(WITH_CODEMODE, ACTIVE_WITH_CODEMODE);
		const event = beforeEvent([], [CODEMODE_TOOL]);
		await before(event);
		expect(event.systemPromptOptions.promptGuidelines).toContain(INLINE_CODE_GUIDELINE);
		expect(event.systemPromptOptions.promptGuidelines).not.toContain(CODEMODE_INLINE_CODE_GUIDELINE);
		expect(result(bashEvent("python -c 'print(1)'"))).toBeUndefined();
	});
});

describe("the advisory boundary", () => {
	test("registers no tool_call hook and no command", () => {
		const { has, commands } = harness();
		expect(has("tool_call")).toBe(false);
		expect(commands).toEqual([]);
	});
});

describe("tool-guide context retention", () => {
	test("keeps only the newest tool-guide brief and leaves other context alone", () => {
		const { context } = harness();
		const user = { role: "user", content: "hi" };
		const first = { customType: TOOL_GUIDE_CONTEXT_TYPE, content: "one" };
		const other = { customType: "plan-mode-context", content: "plan" };
		const second = { customType: TOOL_GUIDE_CONTEXT_TYPE, content: "two" };
		expect(isToolGuideContext(first)).toBe(true);
		expect(isToolGuideContext(other)).toBe(false);
		expect(context([user, first, other, second])?.messages).toEqual([user, other, second]);
		expect(context([user])).toBeUndefined();
		expect(context([user, first])).toBeUndefined();
	});
});

describe("tool_result route nudge", () => {
	test("reminds once per route tool per session, on success and on failure", () => {
		const { result } = harness();
		const first = result(bashEvent("git status"));
		expect(first?.content?.[0]?.text).toBe(`ok\n\n${matchOf("git status")}`);
		expect(result(bashEvent("git diff"))).toBeUndefined();
		const worktree = result(bashEvent("git worktree list"));
		expect(worktree?.content?.[0]?.text).toBe(`ok\n\n${matchOf("git worktree list")}`);
		const staged = harness().result(bashEvent("git add a.ts"));
		expect(staged?.content?.[0]?.text).toBe(`ok\n\n${matchOf("git add a.ts")}`);
		const merged = harness().result(bashEvent("git merge main"));
		expect(merged?.content?.[0]?.text).toBe(`ok\n\n${matchOf("git merge main")}`);
		const failedGit = harness().result(
			bashEvent("git log", { isError: true, content: [{ type: "text", text: "fatal: bad revision" }] }),
		);
		expect(failedGit?.content?.[0]?.text).toBe(`fatal: bad revision\n\n${matchOf("git log")}`);
	});

	test("leaves unowned subcommands and quoted text alone", () => {
		for (const command of [
			"git branch",
			"git branch -d old",
			'echo "git status"',
			"codegraph init",
			"codegraph sync",
			"codegraph context auth",
		]) {
			const { result } = harness();
			expect(result(bashEvent(command)), command).toBeUndefined();
		}
	});

	test("reminds a codegraph query once, maps query to search and carries the loader hint", () => {
		const { result } = harness();
		const first = result(bashEvent("codegraph query auth"));
		expect(first?.content?.[0]?.text).toBe(
			"ok\n\nUse the `code` tool's `search` action for `codegraph query` instead of `bash`. Load it with `tool_search` first.",
		);
		expect(result(bashEvent("codegraph explore auth"))).toBeUndefined();
		const { result: chained } = harness();
		expect(chained(bashEvent("cd repo && codegraph impact login"))?.content?.[0]?.text).toContain(
			"Use the `code` tool's `impact` action for `codegraph impact`",
		);
	});

	test("skips a route reminder when the session does not offer the tool", () => {
		const noCode = harness(
			ALL_TOOLS.filter((tool) => tool.name !== CODE_TOOL),
			ACTIVE_TOOLS,
		);
		expect(noCode.result(bashEvent("codegraph query auth"))).toBeUndefined();
		const noGit = harness(
			ALL_TOOLS.filter((tool) => tool.name !== GIT_TOOL),
			ACTIVE_TOOLS,
		);
		expect(noGit.result(bashEvent("git status"))).toBeUndefined();
	});

	test("skips a direct route tool the mode deactivated", () => {
		const { result } = harness(ALL_TOOLS, [TOOL_SEARCH_TOOL]);
		expect(result(bashEvent("git status"))).toBeUndefined();
	});

	test("finds the git command after global options and in a chained command", () => {
		const cases: readonly (readonly [string, string])[] = [
			["git -C repo diff --stat", "git diff"],
			["cd repo && git status", "git status"],
		];
		for (const [command, expected] of cases) {
			const { result } = harness();
			const patch = result(bashEvent(command));
			expect(patch?.content?.[0]?.text, command).toBe(`ok\n\n${matchOf(expected)}`);
		}
	});

	test("keeps structuredContent untouched and appends after a missing-program repair", () => {
		const { result } = harness();
		const structured = { output: "x", truncated: false, exit_code: 127 };
		const patch = result(
			bashEvent("git status && ffmpeg -i a.mp4 b.mp4", {
				isError: true,
				content: [{ type: "text", text: "/bin/sh: 1: ffmpeg: not found" }],
				structuredContent: structured,
			}),
		);
		expect(patch?.structuredContent).toBe(structured);
		const text = patch?.content?.[0]?.text ?? "";
		expect(text.indexOf("`ffmpeg` is not installed.")).toBeGreaterThan(0);
		expect(text.indexOf(matchOf("git status"))).toBeGreaterThan(text.indexOf("`ffmpeg` is not installed."));
	});

	test("does not nudge a job result", () => {
		const { result } = harness();
		expect(
			result({
				toolName: "job",
				input: { action: "start", command: "git status" },
				content: [{ type: "text", text: "started" }],
				isError: false,
				structuredContent: { action: "start", job: { id: "j1", exitCode: 0 } },
			}),
		).toBeUndefined();
	});

	test("resets the once-per-tool reminder on session_start and clears on session_shutdown", () => {
		const { result, handler } = harness();
		expect(result(bashEvent("git status"))?.content?.[0]?.text).toContain("Use the `git` tool");
		handler("session_start")(undefined, undefined);
		expect(result(bashEvent("git status"))?.content?.[0]?.text).toContain("Use the `git` tool");
		handler("session_shutdown")(undefined, undefined);
		expect(result(bashEvent("git status"))?.content?.[0]?.text).toContain("Use the `git` tool");
	});
});

describe("tool_result inline-code nudge", () => {
	const active = (): ReturnType<typeof harness> => harness(WITH_CODEMODE, ACTIVE_WITH_CODEMODE);

	test("reminds once per session when bash runs inline interpreter code", () => {
		const { result } = active();
		expect(result(bashEvent("python -c 'print(1)'"))?.content?.[0]?.text).toBe(`ok\n\n${INLINE_CODE_NUDGE}`);
		expect(result(bashEvent("node -e 'console.log(1)'"))).toBeUndefined();
	});

	test("recognises the common interpreters and wrapped inline commands", () => {
		for (const command of [
			"python3.12 -c 'print(1)'",
			"node -e '1'",
			"bun --eval '1'",
			"deno eval '1'",
			"ruby -e 'puts 1'",
			"php -r 'echo 1;'",
			"sudo python -c 'print(1)'",
			"sh -c 'node -e 1'",
		]) {
			const { result } = active();
			expect(result(bashEvent(command))?.content?.[0]?.text, command).toContain(INLINE_CODE_NUDGE);
		}
	});

	test("leaves scripts, tool commands and quoted text alone", () => {
		for (const command of [
			"python script.py",
			"node build.js",
			"bun test",
			"node --version",
			"echo python -c 1",
			"python -m pytest",
		]) {
			const { result } = active();
			expect(result(bashEvent(command)), command).toBeUndefined();
		}
	});

	test("does not nudge while codemode is inactive", () => {
		const { result } = harness();
		expect(result(bashEvent("python -c 'print(1)'"))).toBeUndefined();
	});

	test("carries both reminders when the command also routes to a tool", () => {
		const { result } = active();
		const text = result(bashEvent("git status && python -c 'print(1)'"))?.content?.[0]?.text ?? "";
		expect(text).toContain(INLINE_CODE_NUDGE);
		expect(text).toContain(matchOf("git status"));
	});
});
