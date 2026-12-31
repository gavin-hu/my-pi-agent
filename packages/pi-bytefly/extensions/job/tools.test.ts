import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { DEFAULT_CONFIG } from "./config.ts";
import { registerTools } from "./tools.ts";
import type { Job, JobRecord, JobsRuntime, WaitResult } from "./types.ts";

interface RegisteredTool {
	execute: (
		callId: string,
		params: Record<string, unknown>,
		signal: undefined,
		onUpdate: undefined,
		ctx: ExtensionContext,
	) => Promise<{
		content: Array<{ type: string; text?: string }>;
		details: Record<string, unknown>;
		isError?: boolean;
	}>;
}

function record(overrides: Partial<JobRecord> = {}): JobRecord {
	return {
		id: "j1",
		label: "build",
		command: "bun run build",
		cwd: "/repo",
		pid: 123,
		status: "running",
		exitCode: null,
		signal: null,
		startedAt: 1000,
		finishedAt: null,
		logPath: "/repo/jobs/j1/log",
		droppedBytes: 0,
		detached: false,
		wake: false,
		stdin: false,
		sessionId: "me",
		seen: false,
		held: false,
		lastLine: "",
		statusPath: null,
		startToken: null,
		...overrides,
	};
}

function setup(runtime: Partial<JobsRuntime>): RegisteredTool {
	const tools: RegisteredTool[] = [];
	const pi = {
		registerTool: (tool: RegisteredTool) => {
			tools.push(tool);
		},
	} as unknown as ExtensionAPI;
	const base: Partial<JobsRuntime> = {
		sessionId: "me",
		config: DEFAULT_CONFIG,
		ready: async () => undefined,
		pendingCompletions: () => [],
		runningCount: () => 0,
		...runtime,
	};
	registerTools(pi, base as unknown as JobsRuntime);
	const tool = tools[0];
	if (tool === undefined) throw new Error("job tool was not registered");
	return tool;
}

const ctx = {} as ExtensionContext;

describe("job tool execute", () => {
	test("kill on a settled job answers as a no-op instead of an error", async () => {
		let killed = false;
		const settled = record({ status: "exited", exitCode: 0, finishedAt: 1500 });
		const tool = setup({
			get: () => settled as Job,
			kill: async () => {
				killed = true;
				return { job: settled as Job, signalled: true, signal: "SIGTERM" as const };
			},
		});
		const result = await tool.execute("call", { action: "kill", id: "j1" }, undefined, undefined, ctx);
		expect(result.isError).toBeUndefined();
		expect(result.details).toMatchObject({ action: "kill", signalled: false });
		expect(result.content[0]?.text).toBe("j1 already exited; nothing to kill.");
		expect(killed).toBe(false);
	});

	test("kill on a running job still signals it and says so", async () => {
		const running = record();
		const killed = record({ status: "killed", signal: "SIGTERM", finishedAt: 1200 });
		const tool = setup({
			get: () => running as Job,
			kill: async () => ({ job: killed as Job, signalled: true, signal: "SIGTERM" as const }),
		});
		const result = await tool.execute(
			"call",
			{ action: "kill", id: "j1", signal: "SIGTERM" },
			undefined,
			undefined,
			ctx,
		);
		expect(result.isError).toBeUndefined();
		expect(result.details).toMatchObject({ action: "kill", signalled: true, signal: "SIGTERM" });
		expect(result.content[0]?.text).toContain("Sent SIGTERM to j1");
	});

	test("kill reports no signal when the daemon only settled a stale running row", async () => {
		const running = record();
		const adopted = record({ status: "unknown", finishedAt: 1200 });
		const tool = setup({
			get: () => running as Job,
			kill: async () => ({ job: adopted as Job, signalled: false }),
		});
		const result = await tool.execute("call", { action: "kill", id: "j1" }, undefined, undefined, ctx);
		expect(result.isError).toBeUndefined();
		expect(result.details).toMatchObject({ action: "kill", signalled: false });
		expect(result.content[0]?.text).toBe("j1 already unknown; nothing to kill.");
	});

	test("wait prints the last line once, not twice", async () => {
		const done = record({
			status: "killed",
			signal: "SIGTERM",
			finishedAt: 2200,
			lastLine: "hello",
		});
		const waited: WaitResult = { job: done as Job, timedOut: false, cancelled: false };
		const tool = setup({ wait: async () => waited });
		const result = await tool.execute("call", { action: "wait", id: "j1" }, undefined, undefined, ctx);
		const text = result.content[0]?.text ?? "";
		expect(text).toBe("j1 killed after 1.2s (build) — hello");
		expect(text.match(/hello/g)).toHaveLength(1);
	});

	test("refuses a field the action never reads, keeping the action in details", async () => {
		const tool = setup({});
		const result = await tool.execute("call", { action: "list", command: "ls" }, undefined, undefined, ctx);
		expect(result.isError).toBe(true);
		expect(result.details).toMatchObject({ action: "list", error: expect.stringContaining("list does not act on") });
	});
});
