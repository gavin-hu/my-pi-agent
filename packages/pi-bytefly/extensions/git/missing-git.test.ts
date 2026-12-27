/**
 * The git tool on a host without a runnable git: every verb refuses with the install sentence before
 * any repository probe or process, and the refusal is a structured tool error.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { GIT_NOT_INSTALLED, registerGitTool } from "./tool.ts";

interface CapturedTool {
	execute: (
		toolCallId: string,
		params: Record<string, unknown>,
		signal: unknown,
		onUpdate: unknown,
		ctx: ExtensionContext,
	) => Promise<{ isError?: boolean; structuredContent?: unknown }>;
}

let dir = "";
let previousRoot: string | undefined;
let previousCheckout: string | undefined;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "pi-git-missing-"));
	previousRoot = process.env.PI_WORKTREE_ROOT;
	previousCheckout = process.env.PI_WORKTREE_MAIN;
	delete process.env.PI_WORKTREE_ROOT;
	delete process.env.PI_WORKTREE_MAIN;
});

afterEach(() => {
	if (previousRoot === undefined) delete process.env.PI_WORKTREE_ROOT;
	else process.env.PI_WORKTREE_ROOT = previousRoot;
	if (previousCheckout === undefined) delete process.env.PI_WORKTREE_MAIN;
	else process.env.PI_WORKTREE_MAIN = previousCheckout;
	rmSync(dir, { recursive: true, force: true });
});

function tool(options: { gitAvailable?: () => boolean } = {}): { captured: CapturedTool; calls: () => number } {
	const state = { calls: 0 };
	let captured: CapturedTool | undefined;
	const pi = {
		registerTool: (entry: CapturedTool) => {
			captured = entry;
		},
		exec: async () => {
			state.calls += 1;
			return { stdout: "", stderr: "", code: 1, killed: false, truncated: false };
		},
	} as unknown as ExtensionAPI;
	registerGitTool(pi, options.gitAvailable === undefined ? {} : { gitAvailable: options.gitAvailable });
	if (captured === undefined) throw new Error("git tool was not registered");
	return { captured, calls: () => state.calls };
}

describe("git tool on a host without git", () => {
	test("refuses before insideRepository and spawns nothing", async () => {
		const fake = tool({ gitAvailable: () => false });
		const result = await fake.captured.execute(
			"call",
			{ action: "status" },
			undefined,
			undefined,
			{ cwd: dir } as unknown as ExtensionContext,
		);
		expect(fake.calls()).toBe(0);
		expect(result.isError).toBe(true);
		expect(result.structuredContent).toEqual({
			action: "status",
			argv: [],
			exitCode: 1,
			error: GIT_NOT_INSTALLED,
		});
	});
});
