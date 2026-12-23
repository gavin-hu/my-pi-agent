/**
 * Refusals and failures across the first-party tools: each one answers with `isError`, keeps
 * its details, and — where the tool declares an output schema — mirrors the same facts in
 * `structuredContent` with an `error` string, so codemode callers receive the reason too.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { GitResult } from "../lib/host/git/runner.ts";
import { registerReadTool } from "./file-read/tool.ts";
import fileOpen from "./file-open/index.ts";
import { registerGitTool } from "./git/tool.ts";
import { registerTools as registerWorktreeTools } from "./git/worktree/tools.ts";
import { registerTools as registerGoalTools } from "./goal/tools.ts";
import type { GoalRuntime } from "./goal/runtime.ts";
import { registerTools as registerMemoryTools } from "./memory/tools.ts";
import type { MemoryRuntime } from "./memory/runtime.ts";
import { registerTools as registerJobTools } from "./job/tools.ts";
import { registerTools as registerPlanTools } from "./plan/tools.ts";
import type { PlanRuntime } from "./plan/runtime.ts";
import { registerTools as registerWatchTools } from "./job/watch/tools.ts";
import type { JobsRuntime } from "./job/types.ts";
import type { WatchRuntime } from "./job/watch/runtime.ts";
import { registerTools as registerQuestionTools } from "./question/tools.ts";
import subagent from "./subagent/index.ts";
import { registerFetchTool } from "./web-access/fetch/tool.ts";
import { registerSearchTool } from "./web-access/search/tool.ts";

interface ToolOutcome {
	content: ReadonlyArray<{ type?: string; text?: string }>;
	details?: unknown;
	structuredContent?: unknown;
	isError?: boolean;
}

interface RegisteredTool {
	name: string;
	execute: (
		toolCallId: string,
		params: unknown,
		signal?: AbortSignal,
		onUpdate?: unknown,
		ctx?: unknown,
	) => Promise<ToolOutcome>;
}

function capturePi(exec?: (command: string, args: string[]) => Promise<GitResult>): {
	pi: ExtensionAPI;
	tools: Map<string, RegisteredTool>;
} {
	const tools = new Map<string, RegisteredTool>();
	const pi = {
		registerTool: (tool: unknown) => {
			const registered = tool as RegisteredTool;
			tools.set(registered.name, registered);
		},
		registerCommand: () => {},
		on: () => () => {},
		events: { emit: () => {} },
		...(exec === undefined ? {} : { exec }),
	} as unknown as ExtensionAPI;
	return { pi, tools };
}

function toolOf(tools: Map<string, RegisteredTool>, name: string): RegisteredTool {
	const tool = tools.get(name);
	if (tool === undefined) throw new Error(`${name} was not registered`);
	return tool;
}

const cwdCtx = { cwd: process.cwd() } as unknown as ExtensionContext;

describe("job and watch refusal envelopes", () => {
	test("job keeps the action inside its schema and mirrors the reason", async () => {
		const { pi, tools } = capturePi();
		registerJobTools(pi, {} as unknown as JobsRuntime);
		const result = await toolOf(tools, "job").execute("call", { action: "nope" }, undefined, undefined, cwdCtx);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({
			action: "list",
			error: expect.stringContaining("action must be one of"),
		});
	});

	test("watch keeps the action inside its schema and mirrors the reason", async () => {
		const { pi, tools } = capturePi();
		registerWatchTools(pi, {} as unknown as WatchRuntime);
		const result = await toolOf(tools, "watch").execute("call", { action: "nope" }, undefined, undefined, cwdCtx);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({
			action: "list",
			error: expect.stringContaining("action must be one of"),
		});
	});
});

describe("action-shaped stray fields", () => {
	test("job refuses a field its action does not read", async () => {
		const { pi, tools } = capturePi();
		registerJobTools(pi, {} as unknown as JobsRuntime);
		const result = await toolOf(tools, "job").execute(
			"call",
			{ action: "list", command: "echo hi" },
			undefined,
			undefined,
			cwdCtx,
		);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({
			action: "list",
			error: expect.stringContaining("list does not act on command"),
		});
	});

	test("watch refuses a field its action does not read", async () => {
		const { pi, tools } = capturePi();
		registerWatchTools(pi, {} as unknown as WatchRuntime);
		const result = await toolOf(tools, "watch").execute(
			"call",
			{ action: "list", path: "app.log" },
			undefined,
			undefined,
			cwdCtx,
		);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({
			action: "list",
			error: expect.stringContaining("list does not act on path"),
		});
	});

	test("memory refuses a field its action does not read", async () => {
		const { pi, tools } = capturePi();
		const runtime = {
			ready: async () => {},
			entries: () => ({ project: [], global: [] }),
		} as unknown as MemoryRuntime;
		registerMemoryTools(pi, runtime);
		const result = await toolOf(tools, "memory").execute(
			"call",
			{ action: "list", note: "remembered" },
			undefined,
			undefined,
			cwdCtx,
		);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toMatchObject({
			action: "list",
			error: expect.stringContaining("list does not act on note"),
		});
	});

	test("plan refuses a field its action does not read", async () => {
		const { pi, tools } = capturePi();
		registerPlanTools(pi, {} as unknown as PlanRuntime);
		const result = await toolOf(tools, "plan").execute(
			"call",
			{ action: "exit", title: "not an exit field" },
			undefined,
			undefined,
			cwdCtx,
		);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toMatchObject({
			refused: "exit",
			error: expect.stringContaining("exit does not act on title"),
		});
	});

	test("git refuses a field its verb does not read", async () => {
		const { pi, tools } = capturePi();
		registerGitTool(pi);
		const result = await toolOf(tools, "git").execute(
			"call",
			{ action: "status", message: "not a status field" },
			undefined,
			undefined,
			cwdCtx,
		);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({
			action: "status",
			argv: [],
			exitCode: 1,
			error: expect.stringContaining("status does not act on message"),
		});
	});
});

describe("plan and goal refusal envelopes", () => {
	test("plan keeps its enter verdict and mirrors the refusal reason", async () => {
		const { pi, tools } = capturePi();
		const runtime = {
			isEnabled: () => false,
			enterAllowed: () => false,
			deferred: {
				planConfig: {
					get: async () => ({ loadPlanConfig: () => ({ enter: "manual" }) }),
				},
			},
		} as unknown as PlanRuntime;
		registerPlanTools(pi, runtime);
		const noUi = { cwd: process.cwd(), hasUI: false } as unknown as ExtensionContext;
		const result = await toolOf(tools, "plan").execute("call", { action: "enter" }, undefined, undefined, noUi);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toMatchObject({
			action: "enter",
			entered: false,
			unavailable: true,
			error: expect.stringContaining("No interactive UI"),
		});
	});

	test("goal refuses a missing objective without clearing the current goal", async () => {
		const { pi, tools } = capturePi();
		const previous = { objective: "keep this", status: "active" as const };
		registerGoalTools(pi, { getGoal: () => previous } as unknown as GoalRuntime);
		const result = await toolOf(tools, "goal").execute("call", {}, undefined, undefined, cwdCtx);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({
			goal: previous,
			action: "clear",
			error: expect.stringContaining("objective is required"),
		});
	});

	test("subagent refuses malformed workflow steps with a structured reason", async () => {
		const { pi, tools } = capturePi();
		subagent(pi);
		const result = await toolOf(tools, "subagent").execute(
			"call",
			{ steps: [{}] },
			undefined,
			undefined,
			cwdCtx,
		);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({
			mode: "single",
			results: [],
			error: expect.stringContaining("needs an id"),
		});
	});
});

describe("worktree refusal envelopes", () => {
	test("an unknown action refuses instead of returning nothing", async () => {
		const { pi, tools } = capturePi();
		registerWorktreeTools(pi);
		const result = await toolOf(tools, "worktree").execute("call", { action: "nope" }, undefined, undefined, cwdCtx);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({
			action: "unknown",
			error: expect.stringContaining('unknown action "nope"'),
		});
	});

	test("a stray field refuses with the action that read none of it", async () => {
		const { pi, tools } = capturePi();
		registerWorktreeTools(pi);
		const result = await toolOf(tools, "worktree").execute(
			"call",
			{ action: "list", name: "task" },
			undefined,
			undefined,
			cwdCtx,
		);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({
			action: "list",
			error: expect.stringContaining("list does not act on name"),
		});
	});
});

describe("file, web and question failure envelopes", () => {
	test("read_doc answers a missing file with isError and a mirrored reason", async () => {
		const { pi, tools } = capturePi();
		registerReadTool(pi);
		const result = await toolOf(tools, "read_doc").execute(
			"call",
			{ path: "definitely-missing-file-xyz.pdf" },
			undefined,
			undefined,
			cwdCtx,
		);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({ error: expect.stringContaining("File not found") });
	});

	test("open_path answers a missing path with isError and a mirrored reason", async () => {
		const { pi, tools } = capturePi();
		fileOpen(pi);
		const result = await toolOf(tools, "open_path").execute(
			"call",
			{ path: "definitely-missing-path-xyz" },
			undefined,
			undefined,
			cwdCtx,
		);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({ error: expect.stringContaining("Path does not exist") });
	});

	test("open_path answers a launcher start failure with isError and a mirrored reason", async () => {
		const { pi, tools } = capturePi();
		fileOpen(pi, { open: async () => Promise.reject(new Error("spawn failed")) });
		const result = await toolOf(tools, "open_path").execute(
			"call",
			{ path: "README.md" },
			undefined,
			undefined,
			cwdCtx,
		);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({ error: expect.stringContaining("spawn failed") });
	});

	test("web_search answers an invalid query with isError and a mirrored reason", async () => {
		const { pi, tools } = capturePi();
		registerSearchTool(pi);
		const result = await toolOf(tools, "web_search").execute("call", { query: "" }, undefined, undefined, cwdCtx);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({ query: "", error: expect.stringContaining("query is required") });
	});

	test("web_fetch answers an invalid request with isError and a mirrored reason", async () => {
		const { pi, tools } = capturePi();
		registerFetchTool(pi);
		const result = await toolOf(tools, "web_fetch").execute(
			"call",
			{ url: "https://example.com", method: "GET", body: "x" },
			undefined,
			undefined,
			cwdCtx,
		);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual(
			expect.objectContaining({ error: expect.stringContaining('body requires method "POST"') }),
		);
	});

	test("question mirrors its answer, and a refused call its reason", async () => {
		const { pi, tools } = capturePi();
		registerQuestionTools(pi);
		const noUi = { cwd: process.cwd(), hasUI: false } as unknown as ExtensionContext;
		const empty = await toolOf(tools, "question").execute("call", { questions: [] }, undefined, undefined, noUi);
		expect(empty.isError).toBe(true);
		expect(empty.structuredContent).toEqual({
			questions: [],
			answers: [],
			cancelled: false,
			error: expect.stringContaining("At least one question is required"),
		});

		const unavailable = await toolOf(tools, "question").execute(
			"call",
			{ questions: [{ question: "Pick one", options: [{ label: "A" }, { label: "B" }] }] },
			undefined,
			undefined,
			noUi,
		);
		expect(unavailable.isError).toBe(true);
		expect(unavailable.structuredContent).toMatchObject({
			questions: [expect.objectContaining({ question: "Pick one", allowOther: true })],
			answers: [],
			cancelled: false,
			unavailable: true,
			error: expect.stringContaining("No interactive UI"),
		});
	});
});

describe("git structured failure and output", () => {
	interface FakeGitPi {
		pi: ExtensionAPI;
		tools: Map<string, RegisteredTool>;
		calls: Array<[string, ...string[]]>;
	}

	function gitPi(replies: GitResult[]): FakeGitPi {
		const calls: Array<[string, ...string[]]> = [];
		const queue = [...replies];
		const { pi, tools } = capturePi(async (command, args) => {
			calls.push([command, ...args]);
			return queue.shift() ?? { stdout: "", stderr: "", code: 0, killed: false };
		});
		registerGitTool(pi);
		return { pi, tools, calls };
	}

	test("a successful read mirrors its stdout for scripts", async () => {
		const { tools } = gitPi([{ stdout: "M file.ts\n", stderr: "", code: 0, killed: false }]);
		const result = await toolOf(tools, "git").execute("call", { action: "status" }, undefined, undefined, cwdCtx);
		expect(result.isError).toBeUndefined();
		expect(result.structuredContent).toEqual({
			action: "status",
			argv: ["status", "--short", "--branch"],
			exitCode: 0,
			output: "M file.ts",
		});
	});

	test("a failed read mirrors git's failure detail", async () => {
		const { tools } = gitPi([{ stdout: "", stderr: "fatal: not a repository\n", code: 128, killed: false }]);
		const result = await toolOf(tools, "git").execute("call", { action: "status" }, undefined, undefined, cwdCtx);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({
			action: "status",
			argv: ["status", "--short", "--branch"],
			exitCode: 128,
			error: "fatal: not a repository",
		});
	});

	test("a refused verb mirrors the refusal without running git", async () => {
		const { tools, calls } = gitPi([]);
		const result = await toolOf(tools, "git").execute(
			"call",
			{ action: "push", ref: "main" },
			undefined,
			undefined,
			cwdCtx,
		);
		expect(calls).toEqual([]);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({
			action: "push",
			argv: [],
			exitCode: 1,
			error: expect.stringContaining("refuses `main`"),
		});
	});
});
