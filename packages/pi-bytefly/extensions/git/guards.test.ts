/**
 * The git tool's execution guards: stray fields, the managed-worktree and read-only refusals, the
 * per-verb timeout and network environment wiring, and the output cap.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { ENV_GIT_READ_ONLY, ENV_ROOT } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { formatGitResult, MAX_GIT_OUTPUT, registerGitTool } from "./tool.ts";

interface RegisteredTool {
	description?: string;
	promptGuidelines?: string[];
	annotations?: Record<string, boolean>;
	execute: (
		toolCallId: string,
		params: Record<string, unknown>,
		signal: unknown,
		onUpdate: unknown,
		ctx: ExtensionContext,
	) => Promise<{
		isError?: boolean;
		details?: Record<string, unknown>;
		structuredContent?: Record<string, unknown>;
	}>;
}

interface Reply {
	stdout?: string;
	stderr?: string;
	code?: number;
}

interface CapturedCall {
	args: string[];
	options: Record<string, unknown>;
	terminalPrompt: string | undefined;
}

function gitPi(replies: Reply[]): { tool: RegisteredTool; calls: CapturedCall[] } {
	const calls: CapturedCall[] = [];
	const queue = [...replies];
	const tools: RegisteredTool[] = [];
	const pi = {
		registerTool: (tool: RegisteredTool) => tools.push(tool),
		exec: async (_command: string, args: string[], options: Record<string, unknown> = {}) => {
			calls.push({ args, options, terminalPrompt: process.env.GIT_TERMINAL_PROMPT });
			const reply = queue.shift() ?? {};
			return {
				stdout: reply.stdout ?? "",
				stderr: reply.stderr ?? "",
				code: reply.code ?? 0,
				killed: false,
				truncated: false,
			};
		},
	} as unknown as ExtensionAPI;
	registerGitTool(pi);
	const tool = tools[0];
	if (tool === undefined) throw new Error("git tool was not registered");
	return { tool, calls };
}

const ctx = { cwd: process.cwd() } as ExtensionContext;

let previousRoot: string | undefined;
let previousReadOnly: string | undefined;
let previousPrompt: string | undefined;

beforeEach(() => {
	previousRoot = process.env[ENV_ROOT];
	previousReadOnly = process.env[ENV_GIT_READ_ONLY];
	previousPrompt = process.env.GIT_TERMINAL_PROMPT;
	delete process.env[ENV_ROOT];
	delete process.env[ENV_GIT_READ_ONLY];
	delete process.env.GIT_TERMINAL_PROMPT;
});

afterEach(() => {
	if (previousRoot === undefined) delete process.env[ENV_ROOT];
	else process.env[ENV_ROOT] = previousRoot;
	if (previousReadOnly === undefined) delete process.env[ENV_GIT_READ_ONLY];
	else process.env[ENV_GIT_READ_ONLY] = previousReadOnly;
	if (previousPrompt === undefined) delete process.env.GIT_TERMINAL_PROMPT;
	else process.env.GIT_TERMINAL_PROMPT = previousPrompt;
});

describe("git execution guards", () => {
	test("refuses a stray field and names the verb that takes it", async () => {
		const { tool, calls } = gitPi([]);
		const result = await tool.execute("call", { action: "status", message: "nope" }, undefined, undefined, ctx);
		expect(result.isError).toBe(true);
		expect(result.structuredContent?.error).toContain("status does not act on message");
		expect(result.structuredContent?.error).toContain("`commit` and `merge` take it");
		expect(calls).toEqual([]);
	});

	test("refuses switch and branch creation inside a managed worktree but allows deleting another branch", async () => {
		process.env[ENV_ROOT] = process.cwd();
		for (const action of ["switch", "branch"]) {
			const { tool, calls } = gitPi([]);
			const result = await tool.execute("call", { action, ref: "feature" }, undefined, undefined, ctx);
			expect(result.isError, action).toBe(true);
			expect(result.structuredContent?.error, action).toContain("refused inside a managed worktree");
			expect(calls, action).toEqual([]);
		}
		const deletion = gitPi([{ stdout: "" }]);
		const deleted = await deletion.tool.execute(
			"call",
			{ action: "branch", ref: "old", delete: true },
			undefined,
			undefined,
			ctx,
		);
		expect(deleted.isError).toBeUndefined();
		expect(deletion.calls.map((call) => call.args)).toEqual([["branch", "-d", "old"]]);
	});

	test("refuses a writing verb in a read-only delegated child", async () => {
		process.env[ENV_GIT_READ_ONLY] = "1";
		const { tool, calls } = gitPi([]);
		const result = await tool.execute(
			"call",
			{ action: "commit", message: "msg", paths: ["a.ts"] },
			undefined,
			undefined,
			ctx,
		);
		expect(result.isError).toBe(true);
		expect(result.structuredContent?.error).toContain("read-only in this delegated child");
		expect(calls).toEqual([]);
	});

	test("gives a local verb its timeout and leaves the prompt environment alone", async () => {
		const { tool, calls } = gitPi([{ stdout: "## main\n" }]);
		const controller = new AbortController();
		await tool.execute("call", { action: "status" }, controller.signal, undefined, ctx);
		expect(calls).toHaveLength(1);
		expect(calls[0]?.options.timeout).toBe(60_000);
		expect(calls[0]?.options.signal).toBe(controller.signal);
		expect(calls[0]?.terminalPrompt).toBeUndefined();
	});

	test("gives a network verb a longer timeout and disables terminal prompts during the call", async () => {
		const { tool, calls } = gitPi([{ stdout: "" }]);
		await tool.execute("call", { action: "fetch", ref: "main" }, undefined, undefined, ctx);
		expect(calls).toHaveLength(1);
		expect(calls[0]?.options.timeout).toBe(120_000);
		expect(calls[0]?.terminalPrompt).toBe("0");
		expect(process.env.GIT_TERMINAL_PROMPT).toBeUndefined();
	});

	test("uses a caller's remote for fetch and refuses remote on another verb", async () => {
		const { tool, calls } = gitPi([{ stdout: "" }]);
		const result = await tool.execute(
			"call",
			{ action: "fetch", remote: "upstream", ref: "main" },
			undefined,
			undefined,
			ctx,
		);
		expect(result.isError).toBeUndefined();
		expect(calls.map((call) => call.args)).toEqual([["fetch", "--no-tags", "upstream", "main"]]);
		const stray = await tool.execute("call", { action: "status", remote: "upstream" }, undefined, undefined, ctx);
		expect(stray.isError).toBe(true);
		expect(stray.structuredContent?.error).toContain("status does not act on remote");
		expect(stray.structuredContent?.error).toContain("`fetch` and `push` take it");
		expect(calls).toHaveLength(1);
	});

	test("resolves push's ref from the current branch and reports the remote sha", async () => {
		const { tool, calls } = gitPi([{ stdout: "main\n" }, { stdout: "" }, { stdout: "abc1234\n" }]);
		const result = await tool.execute("call", { action: "push" }, undefined, undefined, ctx);
		expect(result.isError).toBeUndefined();
		expect(result.structuredContent?.branch).toBe("main");
		expect(result.structuredContent?.sha).toBe("abc1234");
		expect(calls.map((call) => call.args.join(" "))).toEqual([
			"rev-parse --abbrev-ref HEAD",
			"push origin main:main",
			"rev-parse --verify --quiet refs/remotes/origin/main",
		]);
	});

	test("refuses push without ref when HEAD is detached", async () => {
		const { tool, calls } = gitPi([{ stdout: "HEAD\n" }]);
		const result = await tool.execute("call", { action: "push" }, undefined, undefined, ctx);
		expect(result.isError).toBe(true);
		expect(result.structuredContent?.error).toContain("HEAD is detached");
		expect(calls.map((call) => call.args)).toEqual([["rev-parse", "--abbrev-ref", "HEAD"]]);
	});

	test("hints the remote sha on a stale-info push failure", async () => {
		const { tool, calls } = gitPi([
			{
				code: 1,
				stderr:
					"To github.com:gavin-hu/my-pi-agent.git\n ! [rejected] main -> main (stale info)\nerror: failed to push some refs\n",
			},
		]);
		const result = await tool.execute(
			"call",
			{ action: "push", ref: "main", expectedRemote: "abc1234" },
			undefined,
			undefined,
			ctx,
		);
		expect(result.isError).toBe(true);
		expect(result.structuredContent?.hint).toContain("remote sha");
		expect(result.structuredContent?.error).toContain("remote sha");
		expect(calls.map((call) => call.args)).toEqual([
			["push", "--force-with-lease=main:abc1234", "origin", "main:main"],
		]);
	});

	test("hints resolve-and-commit or abort on a conflicted merge failure", async () => {
		const { tool, calls } = gitPi([
			{
				code: 1,
				stderr:
					"CONFLICT (content): Merge conflict in a.ts\nAutomatic merge failed; fix conflicts and then commit the result.\n",
			},
		]);
		const result = await tool.execute("call", { action: "merge", ref: "feature" }, undefined, undefined, ctx);
		expect(result.isError).toBe(true);
		expect(result.structuredContent?.hint).toContain("abort: true");
		expect(calls.map((call) => call.args)).toEqual([["merge", "--no-edit", "feature"]]);
	});

	test("documents repository hooks and keeps the conservative annotations", () => {
		const { tool } = gitPi([]);
		expect(tool.promptGuidelines).toContain(
			"`commit` and `push` may run the repository's own hooks; the tool itself never starts a shell.",
		);
		expect(tool.annotations).toEqual({
			readOnlyHint: false,
			destructiveHint: true,
			idempotentHint: false,
			openWorldHint: true,
		});
	});
});

describe("git output cap", () => {
	test("marks a capped stdout and keeps the prefix", () => {
		const long = "x".repeat(MAX_GIT_OUTPUT + 10);
		const output = formatGitResult({ stdout: long, stderr: "", code: 0 });
		expect(output.isError).toBe(false);
		expect(output.text.endsWith("\n… output truncated")).toBe(true);
		expect(output.text.startsWith("xxx")).toBe(true);
	});
});
