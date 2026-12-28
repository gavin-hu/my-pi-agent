/**
 * The `git commit` execution contract: named paths stage new files before the commit, omitting
 * paths commits the staged index, an add failure stays under the commit action, more than twenty
 * paths stay one commit, and the empty-index failure carries a hint.
 */

import { describe, expect, test } from "bun:test";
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
const HEAD = "abcdef1234567890abcdef1234567890abcdef12";

describe("git commit execution", () => {
	test("stages named paths before committing them", async () => {
		const { tool, calls } = gitPi([{ stdout: "" }, { stdout: "[main abc] msg\n" }, { stdout: `${HEAD}\n` }]);
		const result = await tool.execute(
			"call",
			{ action: "commit", message: "msg", paths: ["new.ts", "src/b.ts"] },
			undefined,
			undefined,
			ctx,
		);
		expect(result.isError).toBeUndefined();
		expect(result.structuredContent?.sha).toBe(HEAD);
		expect(calls).toEqual([
			["add", "--", "new.ts", "src/b.ts"],
			["commit", "-m", "msg", "--", "new.ts", "src/b.ts"],
			["rev-parse", "--verify", "--quiet", "HEAD"],
		]);
	});

	test("commits the staged index when paths is omitted", async () => {
		const { tool, calls } = gitPi([{ stdout: "[main abc] msg\n" }, { stdout: `${HEAD}\n` }]);
		const result = await tool.execute("call", { action: "commit", message: "msg" }, undefined, undefined, ctx);
		expect(result.isError).toBeUndefined();
		expect(result.structuredContent?.sha).toBe(HEAD);
		expect(calls).toEqual([
			["commit", "-m", "msg"],
			["rev-parse", "--verify", "--quiet", "HEAD"],
		]);
	});

	test("returns a failed add under the commit action and stops before commit", async () => {
		const { tool, calls } = gitPi([
			{ code: 1, stderr: "error: pathspec 'new.ts' did not match any file(s) known to git\n" },
		]);
		const result = await tool.execute(
			"call",
			{ action: "commit", message: "msg", paths: ["new.ts"] },
			undefined,
			undefined,
			ctx,
		);
		expect(result.isError).toBe(true);
		expect(result.structuredContent?.action).toBe("commit");
		expect(result.structuredContent?.argv).toEqual(["add", "--", "new.ts"]);
		expect(result.structuredContent?.error).toContain("pathspec");
		expect(calls).toEqual([["add", "--", "new.ts"]]);
	});

	test("commits more than twenty written paths in one call", async () => {
		const paths = Array.from({ length: 25 }, (_, index) => `src/f${index}.ts`);
		const { tool, calls } = gitPi([{ stdout: "" }, { stdout: "[main abc] big\n" }, { stdout: `${HEAD}\n` }]);
		const result = await tool.execute("call", { action: "commit", message: "big", paths }, undefined, undefined, ctx);
		expect(result.isError).toBeUndefined();
		expect(calls).toHaveLength(3);
		expect(calls[0]).toEqual(["add", "--", ...paths]);
		expect(calls[1]).toEqual(["commit", "-m", "big", "--", ...paths]);
	});

	test("hints paths or add when nothing is staged", async () => {
		const { tool } = gitPi([{ code: 1, stderr: "nothing to commit, working tree clean\n" }]);
		const result = await tool.execute("call", { action: "commit", message: "msg" }, undefined, undefined, ctx);
		expect(result.isError).toBe(true);
		expect(result.structuredContent?.hint).toContain("nothing staged");
		expect(result.structuredContent?.error).toContain("nothing staged");
	});
});
