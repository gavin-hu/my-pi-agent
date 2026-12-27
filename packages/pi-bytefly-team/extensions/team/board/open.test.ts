/**
 * Opening the round's root: the round is a git repository's, so outside one the open refuses with its
 * one sentence and asks git nothing, while a supplied seam that names no git answer still opens.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { repoKeyOf } from "@gavin-hu/pi-bytefly/lib/record/store/repo-key.ts";
import { openTeamStore, teamGitRefusal, teamNeedsGit, teamNeedsGitOnPath } from "./open.ts";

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

	test("refuses outside a repository with the git sentence and zero git execs", async () => {
		const counting = countingPi();
		await expect(openTeamStore(counting.pi, cwd, agentDir, { gitAvailable: () => true })).rejects.toThrow(
			teamNeedsGit(cwd),
		);
		expect(counting.calls).toBe(0);
	});

	test("a fromGit: false seam refuses with the same sentence and zero git execs", async () => {
		const counting = countingPi();
		const repo = { root: cwd, key: "e2e", fromGit: false };
		await expect(openTeamStore(counting.pi, cwd, agentDir, { repo, gitAvailable: () => true })).rejects.toThrow(
			teamNeedsGit(cwd),
		);
		expect(counting.calls).toBe(0);
	});

	test("refuses with the install sentence when git is not on PATH and spawns no git", async () => {
		const counting = countingPi();
		expect(await teamGitRefusal(counting.pi, cwd, { gitAvailable: () => false })).toBe(teamNeedsGitOnPath());
		await expect(openTeamStore(counting.pi, cwd, agentDir, { gitAvailable: () => false })).rejects.toThrow(
			teamNeedsGitOnPath(),
		);
		expect(counting.calls).toBe(0);
	});

	test("a repo seam with no git answer opens the supplied identity with zero git execs", async () => {
		const counting = countingPi();
		const repo = { root: cwd, key: "e2e" };
		const located = await openTeamStore(counting.pi, cwd, agentDir, { repo });
		expect(counting.calls).toBe(0);
		expect(located.id).toBe("local-e2e");
		expect(located.repo).toEqual(repo);
		expect(located.dir).toBe(join(agentDir, "repos", "local-e2e", "team"));
	});

	test("carries a pre-git team store from its project root into the git identity", async () => {
		const gitRoot = join(base, "gitproj");
		mkdirSync(join(gitRoot, ".git"), { recursive: true });
		writeFileSync(join(gitRoot, "package.json"), "{}");
		const oldKey = repoKeyOf(realpathSync.native(gitRoot));
		const oldRoot = join(agentDir, "repos", `local-${oldKey}`);
		mkdirSync(join(oldRoot, "team", "cards"), { recursive: true });
		writeFileSync(join(oldRoot, "team", "cards", "0001.json"), "{}");
		const pi: Pi = {
			exec: async (command, args) => {
				const ok = (stdout: string) => ({ stdout, stderr: "", code: 0, killed: false, truncated: false });
				const joined = args.join(" ");
				if (command !== "git") return { stdout: "", stderr: "", code: 1, killed: false, truncated: false };
				if (joined === "rev-parse --show-toplevel") return ok(`${gitRoot}\n`);
				if (args.includes("--git-common-dir")) return ok(`${join(gitRoot, ".git")}\n`);
				if (joined === "config --get remote.origin.url") return ok("git@host:owner/repo.git\n");
				return { stdout: "", stderr: "", code: 1, killed: false, truncated: false };
			},
		};
		const located = await openTeamStore(pi, gitRoot, agentDir);
		expect(located.id.startsWith("local-")).toBe(false);
		expect(existsSync(join(located.dir, "cards", "0001.json"))).toBe(true);
		expect(existsSync(oldRoot)).toBe(false);
	});
});
