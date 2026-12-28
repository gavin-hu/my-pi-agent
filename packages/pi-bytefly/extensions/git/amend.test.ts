/**
 * The `git commit --amend` guard: `expectedHead` names the commit the caller read, abbreviated as a
 * commit output or badge spells it, and the amend is refused when the tip moved or the sha cannot
 * resolve.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { registerGitTool } from "./tool.ts";

interface RegisteredTool {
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
		content?: Array<{ type: string; text?: string }>;
	}>;
}

interface Reply {
	stdout?: string;
	stderr?: string;
	code?: number;
}

function gitPi(replies: Reply[]): { tool: RegisteredTool; calls: string[][] } {
	const calls: string[][] = [];
	const queue = [...replies];
	const tools: RegisteredTool[] = [];
	const pi = {
		registerTool: (tool: RegisteredTool) => tools.push(tool),
		exec: async (_command: string, args: string[]) => {
			calls.push(args);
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
beforeEach(() => {
	previousRoot = process.env.PI_WORKTREE_ROOT;
	delete process.env.PI_WORKTREE_ROOT;
});
afterEach(() => {
	if (previousRoot === undefined) delete process.env.PI_WORKTREE_ROOT;
	else process.env.PI_WORKTREE_ROOT = previousRoot;
});

const CURRENT = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const MOVED = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

describe("git commit amend expectedHead", () => {
	test("resolves an abbreviated sha and amends when it names HEAD", async () => {
		const { tool, calls } = gitPi([
			{ stdout: `${CURRENT}\n` },
			{ stdout: `${CURRENT}\n` },
			{ stdout: "" },
			{ stdout: "" },
			{ stdout: `${MOVED}\n` },
		]);
		const result = await tool.execute(
			"call",
			{ action: "commit", message: "fix", paths: ["a.ts"], amend: true, expectedHead: CURRENT.slice(0, 7) },
			undefined,
			undefined,
			ctx,
		);
		expect(result.isError).toBeUndefined();
		expect(result.structuredContent?.sha).toBe(MOVED);
		expect(calls.map((args) => args.join(" "))).toEqual([
			"rev-parse --verify --quiet HEAD",
			`rev-parse --verify --quiet ${CURRENT.slice(0, 7)}`,
			"add -- a.ts",
			"commit --amend -m fix -- a.ts",
			"rev-parse --verify --quiet HEAD",
		]);
	});

	test("refuses when the abbreviated sha resolves to a different commit", async () => {
		const { tool, calls } = gitPi([{ stdout: `${CURRENT}\n` }, { stdout: `${MOVED}\n` }]);
		const result = await tool.execute(
			"call",
			{ action: "commit", message: "fix", paths: ["a.ts"], amend: true, expectedHead: MOVED.slice(0, 7) },
			undefined,
			undefined,
			ctx,
		);
		expect(result.isError).toBe(true);
		expect(result.structuredContent?.error).toContain("HEAD is at aaaa");
		expect(calls).toHaveLength(2);
		expect(calls.some((args) => args[0] === "commit")).toBe(false);
	});

	test("refuses a non-hex expected ref before spawning git", async () => {
		const { tool, calls } = gitPi([]);
		const result = await tool.execute(
			"call",
			{ action: "commit", message: "fix", paths: ["a.ts"], amend: true, expectedHead: "HEAD" },
			undefined,
			undefined,
			ctx,
		);
		expect(result.isError).toBe(true);
		expect(result.structuredContent?.error).toContain("needs `expectedHead` to be the commit sha it read");
		expect(calls).toEqual([]);
	});

	test("refuses when expected cannot be resolved, and when it is missing", async () => {
		const unresolved = gitPi([{ stdout: `${CURRENT}\n` }, { code: 128, stderr: "fatal: Needed a single revision\n" }]);
		const first = await unresolved.tool.execute(
			"call",
			{ action: "commit", message: "fix", paths: ["a.ts"], amend: true, expectedHead: "deadbeef" },
			undefined,
			undefined,
			ctx,
		);
		expect(first.isError).toBe(true);
		expect(first.structuredContent?.error).toContain("cannot resolve `expectedHead` deadbeef");

		const missing = gitPi([]);
		const second = await missing.tool.execute(
			"call",
			{ action: "commit", message: "fix", paths: ["a.ts"], amend: true },
			undefined,
			undefined,
			ctx,
		);
		expect(second.isError).toBe(true);
		expect(second.structuredContent?.error).toContain("needs the `expectedHead` sha it read");
		expect(missing.calls).toEqual([]);
	});
});
