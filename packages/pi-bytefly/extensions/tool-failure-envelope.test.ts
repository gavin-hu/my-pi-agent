/**
 * Refusals and failures across the first-party tools: each one answers with `isError`, keeps
 * its details, and — where the tool declares an output schema — mirrors the same facts in
 * `structuredContent` with an `error` string, so codemode callers receive the reason too.
 */

import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { TSchema } from "typebox";
import { Check, Errors } from "typebox/value";
import type { GitResult } from "../lib/host/git/runner.ts";
import { registerCodeTool } from "./code/tool.ts";
import { indexPath } from "./code/workspace.ts";
import { registerReadTool } from "./file-read/tool.ts";
import fileOpen from "./file-open/index.ts";
import { GIT_NOT_A_REPOSITORY, registerGitTool } from "./git/tool.ts";
import { createWorktreeRuntime } from "./git/worktree/runtime.ts";
import { registerTools as registerWorktreeTools } from "./git/worktree/tools.ts";
import { registerTools as registerGoalTools } from "./goal/tools.ts";
import type { GoalRuntime } from "./goal/runtime.ts";
import { registerTools as registerMemoryTools } from "./memory/tools.ts";
import type { MemoryRuntime } from "./memory/runtime.ts";
import { registerTools as registerJobTools } from "./job/tools.ts";
import { registerTools as registerPlanTools } from "./plan/tools/register.ts";
import type { PlanRuntime } from "./plan/runtime.ts";
import type { JobsRuntime } from "./job/types.ts";
import { registerTools as registerQuestionTools } from "./question/tools.ts";
import subagent from "./subagent/index.ts";
import { registerTools as registerTodoTools } from "./todo/tools.ts";
import type { TodoRuntime } from "./todo/runtime.ts";
import type { Todo } from "./todo/types.ts";
import type { Goal } from "./goal/types.ts";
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
	outputSchema?: unknown;
	execute: (
		toolCallId: string,
		params: unknown,
		signal?: AbortSignal,
		onUpdate?: unknown,
		ctx?: unknown,
	) => Promise<ToolOutcome>;
}

/** Every result a tool returns must carry structuredContent matching its declared outputSchema. */
function assertStructured(toolName: string, outputSchema: unknown, result: ToolOutcome): void {
	if (result.structuredContent === undefined) throw new Error(`${toolName} returned no structuredContent`);
	if (outputSchema === undefined) throw new Error(`${toolName} declares no outputSchema`);
	const schema = outputSchema as TSchema;
	if (Check(schema, result.structuredContent)) return;
	const detail = Errors(schema, result.structuredContent)
		.map((error) => `${error.instancePath || "/"} ${error.message}`)
		.join("; ");
	throw new Error(`${toolName} structuredContent does not match its outputSchema: ${detail}`);
}

function capturePi(exec?: (command: string, args: string[]) => Promise<GitResult>): {
	pi: ExtensionAPI;
	tools: Map<string, RegisteredTool>;
} {
	const tools = new Map<string, RegisteredTool>();
	const pi = {
		registerTool: (tool: unknown) => {
			const registered = tool as RegisteredTool;
			const execute = registered.execute.bind(registered);
			tools.set(registered.name, {
				...registered,
				async execute(toolCallId, params, signal, onUpdate, ctx) {
					const result = await execute(toolCallId, params, signal, onUpdate, ctx);
					assertStructured(registered.name, registered.outputSchema, result);
					return result;
				},
			});
		},
		registerCommand: () => {},
		appendEntry: () => {},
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

describe("job refusal envelopes", () => {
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

	test("memory refuses a field its action does not read", async () => {
		const { pi, tools } = capturePi();
		const runtime = {
			ready: async () => {},
			refresh: () => ({ changed: [] }),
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

	test("code refuses a field its action does not read", async () => {
		const { pi, tools } = capturePi();
		registerCodeTool(pi, { config: () => ({ autoIndex: "off", autoSync: false }) });
		const result = await toolOf(tools, "code").execute(
			"call",
			{ action: "status", query: "not a status field" },
			undefined,
			undefined,
			cwdCtx,
		);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({
			action: "status",
			argv: [],
			exitCode: 1,
			error: expect.stringContaining("status does not act on query"),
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
			action: "set",
			error: expect.stringContaining("objective is required"),
		});
	});

	test("subagent refuses malformed workflow steps with a structured reason", async () => {
		const { pi, tools } = capturePi();
		subagent(pi);
		const result = await toolOf(tools, "subagent").execute("call", { steps: [{}] }, undefined, undefined, cwdCtx);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({
			mode: "workflow",
			results: [],
			error: expect.stringContaining("needs an id"),
		});
	});

	test("subagent refuses a workflow reference that has no parent before spawning", async () => {
		const { pi, tools } = capturePi();
		subagent(pi);
		const result = await toolOf(tools, "subagent").execute(
			"call",
			{ steps: [{ id: "scan", agent: "worker", task: "read it", when: { field: "flag", value: true } }] },
			undefined,
			undefined,
			cwdCtx,
		);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({
			mode: "workflow",
			results: [],
			error: expect.stringContaining("`scan` declares a `when` guard but waits on no parent"),
		});
	});

	test("subagent refuses a workflow cycle and still names the workflow mode", async () => {
		const { pi, tools } = capturePi();
		subagent(pi);
		const result = await toolOf(tools, "subagent").execute(
			"call",
			{
				steps: [
					{ id: "a", agent: "worker", task: "a", from: ["b"] },
					{ id: "b", agent: "worker", task: "b", from: ["a"] },
				],
			},
			undefined,
			undefined,
			cwdCtx,
		);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({
			mode: "workflow",
			results: [],
			error: expect.stringContaining("cycle"),
		});
	});
});

describe("worktree refusal envelopes", () => {
	test("an unknown action refuses instead of returning nothing", async () => {
		const { pi, tools } = capturePi();
		registerWorktreeTools(pi, createWorktreeRuntime(pi));
		const result = await toolOf(tools, "worktree").execute("call", { action: "nope" }, undefined, undefined, cwdCtx);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({
			action: "unknown",
			error: expect.stringContaining('unknown action "nope"'),
		});
	});

	test("a stray field refuses with the action that read none of it", async () => {
		const { pi, tools } = capturePi();
		registerWorktreeTools(pi, createWorktreeRuntime(pi));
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

describe("successful results match their schemas", () => {
	test("todo writes, clears, and refuses a missing list", async () => {
		const { pi, tools } = capturePi();
		let current: Todo[] = [];
		const runtime = {
			getTodos: () => current,
			setTodos: (next: Todo[]) => {
				current = next;
			},
		} as unknown as TodoRuntime;
		registerTodoTools(pi, runtime);

		const write = await toolOf(tools, "todo").execute(
			"call",
			{ todos: [{ content: "Ship it", status: "in_progress", activeForm: "Shipping" }] },
			undefined,
			undefined,
			cwdCtx,
		);
		expect(write.isError).toBeUndefined();
		expect(write.structuredContent).toMatchObject({ action: "write", todos: [{ status: "in_progress" }] });

		const clear = await toolOf(tools, "todo").execute("call", { todos: [] }, undefined, undefined, cwdCtx);
		expect(clear.isError).toBeUndefined();
		expect(clear.structuredContent).toEqual({ todos: [], action: "clear" });

		const refused = await toolOf(tools, "todo").execute("call", {}, undefined, undefined, cwdCtx);
		expect(refused.isError).toBe(true);
		expect(refused.structuredContent).toEqual({
			todos: [],
			action: "write",
			error: expect.stringContaining("todos must be an array"),
		});
	});

	test("goal sets and clears with schema-valid mirrors", async () => {
		const { pi, tools } = capturePi();
		let current: Goal | null = null;
		const runtime = {
			getGoal: () => current,
			setGoal: (next: Goal | null) => {
				current = next;
			},
		} as unknown as GoalRuntime;
		registerGoalTools(pi, runtime);

		const set = await toolOf(tools, "goal").execute(
			"call",
			{ objective: "Ship the tool gate" },
			undefined,
			undefined,
			cwdCtx,
		);
		expect(set.isError).toBeUndefined();
		expect(set.structuredContent).toEqual({
			goal: { objective: "Ship the tool gate", status: "active" },
			action: "set",
		});

		const clear = await toolOf(tools, "goal").execute("call", { objective: "" }, undefined, undefined, cwdCtx);
		expect(clear.isError).toBeUndefined();
		expect(clear.structuredContent).toEqual({ goal: null, action: "clear" });
	});

	test("memory and job list calls match their schemas", async () => {
		const { pi, tools } = capturePi();
		const memory = {
			ready: async () => {},
			refresh: () => ({ changed: [] }),
			entries: () => ({ project: [], global: [] }),
		} as unknown as MemoryRuntime;
		registerMemoryTools(pi, memory);
		const listed = await toolOf(tools, "memory").execute("call", { action: "list" }, undefined, undefined, cwdCtx);
		expect(listed.isError).toBeUndefined();
		expect(listed.structuredContent).toMatchObject({ action: "list", changed: false });

		registerJobTools(pi, {
			ready: async () => {},
			list: () => [],
			sessionId: "s1",
		} as unknown as JobsRuntime);
		const jobs = await toolOf(tools, "job").execute("call", { action: "list" }, undefined, undefined, cwdCtx);
		expect(jobs.isError).toBeUndefined();
		expect(jobs.structuredContent).toMatchObject({ action: "list", jobs: [] });
	});

	test("open_path and plan exit successes match their schemas", async () => {
		const { pi, tools } = capturePi();
		fileOpen(pi, { open: async () => {} });
		const opened = await toolOf(tools, "open_path").execute(
			"call",
			{ path: "README.md" },
			undefined,
			undefined,
			cwdCtx,
		);
		expect(opened.isError).toBeUndefined();
		expect(opened.structuredContent).toMatchObject({ reveal: false, target: expect.stringContaining("README.md") });

		registerPlanTools(pi, { isEnabled: () => true, disable: () => {} } as unknown as PlanRuntime);
		const exited = await toolOf(tools, "plan").execute("call", { action: "exit" }, undefined, undefined, cwdCtx);
		expect(exited.isError).toBeUndefined();
		expect(exited.structuredContent).toEqual({ action: "exit", exited: true });
	});

	test("web_search and web_fetch successes match their schemas", async () => {
		const { pi, tools } = capturePi();
		const searchBody = JSON.stringify({
			Answer: "An answer",
			Results: [{ FirstURL: "https://example.com/", Text: "Example" }],
			RelatedTopics: [],
		});
		registerSearchTool(pi, {
			http: async (request) => ({
				status: 200,
				body: searchBody,
				contentType: "application/json",
				finalUrl: request.url,
				sizeBytes: searchBody.length,
				bytes: new TextEncoder().encode(searchBody),
			}),
			throttle: { wait: async () => {} },
		});
		const searched = await toolOf(tools, "web_search").execute(
			"call",
			{ query: "example" },
			undefined,
			undefined,
			cwdCtx,
		);
		expect(searched.isError).toBeUndefined();
		expect(searched.structuredContent).toMatchObject({ query: "example", provider: "duckduckgo" });

		const html = "<html><head><title>Example</title></head><body><p>Hello</p></body></html>";
		const bytes = new TextEncoder().encode(html);
		registerFetchTool(pi, {
			http: async (request) => ({
				status: 200,
				body: html,
				contentType: "text/html; charset=utf-8",
				finalUrl: request.url,
				sizeBytes: bytes.byteLength,
				bytes,
			}),
		});
		const fetched = await toolOf(tools, "web_fetch").execute(
			"call",
			{ url: "https://1.1.1.1/" },
			undefined,
			undefined,
			cwdCtx,
		);
		expect(fetched.isError).toBeUndefined();
		expect(fetched.structuredContent).toMatchObject({ url: "https://1.1.1.1/" });
		expect((fetched.structuredContent as { error?: unknown }).error).toBeUndefined();
	});
});

describe("code refusal and structured results", () => {
	test("refuses a missing codegraph CLI with a mirrored reason", async () => {
		const { pi, tools } = capturePi();
		registerCodeTool(pi, {
			codegraphAvailable: () => false,
			config: () => ({ autoIndex: "off", autoSync: false }),
		});
		const result = await toolOf(tools, "code").execute(
			"call",
			{ action: "search", query: "login" },
			undefined,
			undefined,
			cwdCtx,
		);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({
			action: "search",
			argv: [],
			exitCode: 1,
			error: expect.stringContaining("codegraph is not installed"),
		});
	});

	test("a successful query matches its output schema and omits absent fields", async () => {
		const root = mkdtempSync(join(tmpdir(), "pi-code-envelope-"));
		const previousRoot = process.env.PI_WORKTREE_ROOT;
		const previousCheckout = process.env.PI_WORKTREE_MAIN;
		delete process.env.PI_WORKTREE_ROOT;
		delete process.env.PI_WORKTREE_MAIN;
		try {
			mkdirSync(join(root, ".codegraph"), { recursive: true });
			writeFileSync(indexPath(root), "index");
			const payload = [{ node: { name: "login", filePath: "auth.ts", startLine: 12 } }];
			const { pi, tools } = capturePi(async () => ({
				stdout: JSON.stringify(payload),
				stderr: "",
				code: 0,
				killed: false,
			}));
			registerCodeTool(pi, {
				config: () => ({ autoIndex: "off", autoSync: false }),
				codegraphAvailable: () => true,
			});
			const result = await toolOf(tools, "code").execute(
				"call",
				{ action: "search", query: "login" },
				undefined,
				undefined,
				{ cwd: root } as unknown as ExtensionContext,
			);
			expect(result.isError).toBeUndefined();
			expect(result.structuredContent).toEqual({
				action: "search",
				argv: ["query", "login", "--path", root, "--json"],
				exitCode: 0,
				output: JSON.stringify(payload),
				data: payload,
			});
		} finally {
			if (previousRoot === undefined) delete process.env.PI_WORKTREE_ROOT;
			else process.env.PI_WORKTREE_ROOT = previousRoot;
			if (previousCheckout === undefined) delete process.env.PI_WORKTREE_MAIN;
			else process.env.PI_WORKTREE_MAIN = previousCheckout;
			rmSync(root, { recursive: true, force: true });
		}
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
			argv: ["status", "--short", "--branch", "--untracked-files=all"],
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
			argv: ["status", "--short", "--branch", "--untracked-files=all"],
			exitCode: 128,
			error: "fatal: not a repository",
		});
	});

	test("a refused verb mirrors the refusal without running git", async () => {
		const { tools, calls } = gitPi([]);
		const result = await toolOf(tools, "git").execute(
			"call",
			{ action: "push", ref: "feature:main" },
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
			error: expect.stringContaining("not a refspec"),
		});
	});

	test("outside a git repository every verb refuses with no process spawned", async () => {
		const dir = mkdtempSync(join(tmpdir(), "pi-git-tool-"));
		const previousRoot = process.env.PI_WORKTREE_ROOT;
		const previousCheckout = process.env.PI_WORKTREE_MAIN;
		delete process.env.PI_WORKTREE_ROOT;
		delete process.env.PI_WORKTREE_MAIN;
		try {
			let calls = 0;
			const { pi, tools } = capturePi(async () => {
				calls += 1;
				return { stdout: "", stderr: "", code: 0, killed: false };
			});
			registerGitTool(pi);
			const result = await toolOf(tools, "git").execute("call", { action: "status" }, undefined, undefined, {
				cwd: dir,
			} as unknown as ExtensionContext);
			expect(calls).toBe(0);
			expect(result.isError).toBe(true);
			expect(result.structuredContent).toEqual({
				action: "status",
				argv: [],
				exitCode: 1,
				error: GIT_NOT_A_REPOSITORY,
			});
		} finally {
			if (previousRoot === undefined) delete process.env.PI_WORKTREE_ROOT;
			else process.env.PI_WORKTREE_ROOT = previousRoot;
			if (previousCheckout === undefined) delete process.env.PI_WORKTREE_MAIN;
			else process.env.PI_WORKTREE_MAIN = previousCheckout;
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
