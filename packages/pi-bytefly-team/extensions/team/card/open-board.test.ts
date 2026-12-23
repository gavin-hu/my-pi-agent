/**
 * The board opener's repository seam: the round is a git repository's, so a `fromGit: false` seam
 * refuses with its sentence and spawns no git, while a supplied identity opens under it.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { teamNeedsGit } from "@gavin-hu/pi-bytefly/lib/record/team/open.ts";
import { openBoardSession } from "./session.ts";
import { openBoard } from "./door.ts";
import { createDeferred } from "../round.ts";

type Pi = ExtensionAPI;

function fakePi(): { pi: Pi; calls: number } {
	const state = { calls: 0 };
	const pi = {
		exec: async () => {
			state.calls += 1;
			return { stdout: "", stderr: "", code: 1 };
		},
	} as unknown as Pi;
	return {
		pi,
		get calls() {
			return state.calls;
		},
	};
}

describe("openBoard and openBoardSession repo seam", () => {
	let base = "";
	let cwd = "";
	let agentDir = "";
	let previousRoot: string | undefined;
	let previousCheckout: string | undefined;

	beforeEach(() => {
		base = mkdtempSync(join(tmpdir(), "pi-open-board-"));
		cwd = join(base, "repo");
		agentDir = join(base, "agent");
		mkdirSync(cwd, { recursive: true });
		mkdirSync(agentDir, { recursive: true });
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
		rmSync(base, { recursive: true, force: true });
	});

	test("openBoard refuses a fromGit: false seam with the git sentence and spawns no git", async () => {
		const counting = fakePi();
		const repo = { root: cwd, key: "e2e", fromGit: false };
		await expect(openBoard(counting.pi, cwd, { agentDir, defer: createDeferred(), repo })).rejects.toThrow(
			teamNeedsGit(cwd),
		);
		expect(counting.calls).toBe(0);
	});

	test("openBoardSession forwards a supplied identity to its store and bus directory without spawning git", async () => {
		const counting = fakePi();
		const repo = { root: cwd, key: "e2e" };
		const session = openBoardSession(counting.pi, { defer: createDeferred(), agentDir, repo });
		const store = await session.store(cwd);
		const busDir = await session.busDir(cwd);
		expect(counting.calls).toBe(0);
		expect(store.key).toBe("e2e");
		expect(busDir).toBe(join(agentDir, "repos", "local-e2e", "team"));
	});
});
