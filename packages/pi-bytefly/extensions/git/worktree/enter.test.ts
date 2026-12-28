/**
 * Worktree entry on a host without a runnable git: the install door is named before any repository
 * probe, while a directory outside a repository still gets the ordinary refusal.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { enterWorktree } from "./enter.ts";
import { createWorktreeRuntime } from "./runtime.ts";

let dir = "";
let previousRoot: string | undefined;
let previousCheckout: string | undefined;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "pi-worktree-enter-"));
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

function ctx(): ExtensionContext {
	return {
		cwd: dir,
		hasUI: true,
		ui: { confirm: async () => false, notify: () => {} },
	} as unknown as ExtensionContext;
}

function pi(calls: string[][] = []): ExtensionAPI {
	return {
		exec: async (_command: string, args: string[]) => {
			calls.push(args);
			return { stdout: "", stderr: "", code: 1, killed: false, truncated: false };
		},
	} as unknown as ExtensionAPI;
}

describe("enterWorktree", () => {
	test("names the install door when git is not on PATH and spawns nothing", async () => {
		const calls: string[][] = [];
		const host = pi(calls);
		await expect(
			enterWorktree(createWorktreeRuntime(host), ctx(), { name: "feat" }, { gitAvailable: () => false }),
		).rejects.toThrow("git is not installed or not on PATH — install git, then restart Pi before `worktree enter`.");
		expect(calls).toEqual([]);
	});

	test("still reports a directory outside git when git is available", async () => {
		const host = pi();
		await expect(
			enterWorktree(createWorktreeRuntime(host), ctx(), { name: "feat" }, { gitAvailable: () => true }),
		).rejects.toThrow(`Not a git repository: ${dir}`);
	});
});
