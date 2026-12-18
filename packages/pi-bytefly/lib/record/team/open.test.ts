/**
 * Opening the round's root without asking git when there is no repository, or when a seam says
 * `fromGit: false`.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { repoKeyOf } from "../store/repo-key.ts";
import { openTeamStore } from "./open.ts";

type Pi = Pick<ExtensionAPI, "exec">;

function countingPi(): { pi: Pi; calls: number } {
	const state = { calls: 0 };
	const pi: Pi = {
		exec: async () => {
			state.calls += 1;
			return { stdout: "", stderr: "", code: 1, killed: false, truncated: false };
		},
	};
	return {
		pi,
		get calls() {
			return state.calls;
		},
	};
}

describe("openTeamStore", () => {
	let base = "";
	let cwd = "";
	let agentDir = "";
	let previousRoot: string | undefined;
	let previousCheckout: string | undefined;

	beforeEach(() => {
		base = mkdtempSync(join(tmpdir(), "pi-team-open-"));
		cwd = join(base, "repo");
		agentDir = join(base, "agent");
		mkdirSync(cwd, { recursive: true });
		mkdirSync(agentDir, { recursive: true });
		// The effective root follows the developer's session when set; this case is about its own cwd.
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

	test("opens outside a repository with zero git execs", async () => {
		const counting = countingPi();
		const located = await openTeamStore(counting.pi, cwd, agentDir);
		expect(counting.calls).toBe(0);
		expect(located.id).toBe(`local-${repoKeyOf(cwd)}`);
		expect(located.dir).toBe(join(agentDir, "repos", located.id, "team"));
	});

	test("a fromGit: false seam opens the supplied identity with zero git execs", async () => {
		const counting = countingPi();
		const repo = { root: cwd, key: "e2e", fromGit: false };
		const located = await openTeamStore(counting.pi, cwd, agentDir, { repo });
		expect(counting.calls).toBe(0);
		expect(located.id).toBe("local-e2e");
		expect(located.repo).toEqual(repo);
		expect(located.dir).toBe(join(agentDir, "repos", "local-e2e", "team"));
	});
});
