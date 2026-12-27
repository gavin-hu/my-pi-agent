/**
 * The tree note at join and plan entry: unborn and detached read one sentence, the ordinary states
 * stay silent, and the host wrapper asks git without spawning outside a repository.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { repoStateNote, repoStateNoteFor } from "./tree.ts";

describe("repoStateNote", () => {
	test("names no commit yet in an unborn repository", () => {
		const note = repoStateNote({ kind: "unborn" });
		expect(note).toContain("no commit yet");
		expect(note).toContain("git commit");
		expect(note).toContain("worktree enter");
	});

	test("names a missing git on PATH and the install door", () => {
		const note = repoStateNote({ kind: "no-git" });
		expect(note).toContain("git is not on PATH");
		expect(note).toContain("install git");
	});

	test("names the detached HEAD and the branch it needs", () => {
		const note = repoStateNote({ kind: "repo", branch: undefined });
		expect(note).toContain("detached HEAD");
		expect(note).toContain("branch");
		expect(note).toContain("review");
	});

	test("is silent on a repository branch, in a worktree and outside a repository", () => {
		expect(repoStateNote({ kind: "repo", branch: "main" })).toBeUndefined();
		expect(repoStateNote({ kind: "repo", branch: "worktree-x" })).toBeUndefined();
		expect(repoStateNote({ kind: "none" })).toBeUndefined();
	});
});

describe("repoStateNoteFor", () => {
	let dir = "";
	let previousRoot: string | undefined;
	let previousCheckout: string | undefined;

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "pi-tree-note-"));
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

	function piFor(answers: { committed: boolean; branch?: string }): { pi: Pick<ExtensionAPI, "exec">; calls: number } {
		const state = { calls: 0 };
		const ok = (stdout: string) => ({ stdout, stderr: "", code: 0, killed: false, truncated: false });
		const fail = { stdout: "", stderr: "", code: 1, killed: false, truncated: false };
		const pi: Pick<ExtensionAPI, "exec"> = {
			exec: async (command, args) => {
				state.calls += 1;
				if (command !== "git") return fail;
				const joined = args.join(" ");
				if (joined === "rev-parse --show-toplevel") return ok(`${dir}\n`);
				if (joined === "rev-parse --verify --quiet HEAD") return answers.committed ? ok("abc\n") : fail;
				if (joined === "rev-parse --abbrev-ref HEAD")
					return answers.branch === undefined ? ok("HEAD\n") : ok(`${answers.branch}\n`);
				if (joined === "rev-parse --absolute-git-dir") return ok(`${join(dir, ".git")}\n`);
				if (joined === "rev-parse --path-format=absolute --git-common-dir") return ok(`${join(dir, ".git")}\n`);
				return fail;
			},
		};
		return {
			pi,
			get calls() {
				return state.calls;
			},
		};
	}

	test("spawns nothing and names nothing outside a repository", async () => {
		const fake = piFor({ committed: true, branch: "main" });
		expect(await repoStateNoteFor(fake.pi, dir)).toBeUndefined();
		expect(fake.calls).toBe(0);
	});

	test("names the unborn repository and the detached HEAD from git's answers", async () => {
		mkdirSync(join(dir, ".git"));
		expect(await repoStateNoteFor(piFor({ committed: false }).pi, dir)).toContain("no commit yet");
		expect(await repoStateNoteFor(piFor({ committed: true }).pi, dir)).toContain("detached HEAD");
		expect(await repoStateNoteFor(piFor({ committed: true, branch: "main" }).pi, dir)).toBeUndefined();
	});
});
