/**
 * Codebase's read-only git readers skip every git spawn outside a repository and on a
 * `fromGit: false` seam, while a real repository still asks git.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { RunGit } from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import { createReviewReaderFrom, NOT_A_REPOSITORY } from "./read.ts";
import { createGitDiff, createGitStatus } from "./repo.ts";

type Pi = Pick<ExtensionAPI, "exec">;
const SHA = "1".repeat(40);

function fakePi(root: string): { pi: Pi; calls: string[][] } {
	const calls: string[][] = [];
	const ok = (stdout: string) => ({ stdout, stderr: "", code: 0, killed: false, truncated: false });
	const pi: Pi = {
		exec: async (command, args) => {
			calls.push([command, ...args]);
			if (command !== "git")
				return { stdout: "", stderr: `${command}: not found`, code: 127, killed: false, truncated: false };
			if (args[0] === "rev-parse" && args[1] === "--show-toplevel") return ok(`${root}\n`);
			if (args[0] === "rev-parse" && args[1] === "--abbrev-ref") return ok("main\n");
			if (args[0] === "rev-parse" && args.includes("--verify")) return ok("abc123\n");
			if (args[0] === "--no-optional-locks" && args[1] === "status") return ok("");
			if (args[0] === "diff") return ok("");
			return { stdout: "", stderr: "", code: 1, killed: false, truncated: false };
		},
	};
	return { pi, calls };
}

describe("codebase git readers and the repository seam", () => {
	let base = "";
	let repo = "";
	let plain = "";

	beforeEach(() => {
		base = mkdtempSync(join(tmpdir(), "pi-codebase-repo-"));
		repo = join(base, "repo");
		plain = join(base, "plain");
		mkdirSync(join(repo, ".git"), { recursive: true });
		mkdirSync(plain, { recursive: true });
	});

	afterEach(() => {
		rmSync(base, { recursive: true, force: true });
	});

	test("fromGit: false makes createGitStatus and createGitDiff perform zero git execs", async () => {
		const { pi, calls } = fakePi(repo);
		const status = createGitStatus(pi, repo, { repo: { fromGit: false } });
		expect(await status()).toBeUndefined();
		const diff = createGitDiff(pi, repo, { repo: { fromGit: false } });
		expect(await diff.list("worktree")).toBeUndefined();
		expect(calls).toHaveLength(0);
	});

	test("a directory with no .git ancestor performs zero git execs with no hint", async () => {
		const { pi, calls } = fakePi(plain);
		expect(await createGitStatus(pi, plain)()).toBeUndefined();
		expect(await createGitDiff(pi, plain).list("worktree")).toBeUndefined();
		expect(calls).toHaveLength(0);
	});

	test("inside a repository the readers still ask git", async () => {
		const { pi, calls } = fakePi(repo);
		expect(await createGitStatus(pi, repo)()).toEqual({ branch: "main", head: undefined });
		expect(await createGitDiff(pi, repo).list("worktree")).toEqual({
			mode: "worktree",
			files: [],
			stat: "",
			insertions: 0,
			deletions: 0,
		});
		expect(calls.length).toBeGreaterThan(0);
		expect(calls.some((args) => args.includes("--no-optional-locks"))).toBe(true);
	});

	test("createGitStatus bounds its git calls with a timeout", async () => {
		const seen: Array<number | undefined> = [];
		const ok = (stdout: string) => ({ stdout, stderr: "", code: 0, killed: false, truncated: false });
		const pi: Pi = {
			exec: async (_command, args, options) => {
				seen.push(options?.timeout);
				if (args[0] === "rev-parse" && args[1] === "--show-toplevel") return ok(`${repo}\n`);
				if (args[0] === "rev-parse" && args[1] === "--abbrev-ref") return ok("main\n");
				return { stdout: "", stderr: "", code: 1, killed: false, truncated: false };
			},
		};
		expect(await createGitStatus(pi, repo)()).toEqual({ branch: "main", head: undefined });
		expect(seen.length).toBeGreaterThan(0);
		expect(seen.every((timeout) => timeout === 4000)).toBe(true);
	});

	test("the review reader answers NOT_A_REPOSITORY without calling its runner outside a repository", async () => {
		let calls = 0;
		const run: RunGit = async () => {
			calls += 1;
			return { stdout: "", stderr: "", code: 1 };
		};
		const reader = createReviewReaderFrom(run, plain);
		expect(await reader.baseRef()).toEqual({ kind: "failed", message: NOT_A_REPOSITORY });
		expect(await reader.snapshot({ from: { kind: "index" }, to: { kind: "tree" } })).toEqual({
			kind: "failed",
			message: NOT_A_REPOSITORY,
		});
		expect(await reader.text("a.ts", { kind: "index" })).toEqual({
			kind: "failed",
			message: NOT_A_REPOSITORY,
		});
		expect(calls).toBe(0);
	});

	test("a fromGit: false seam makes the review reader skip git even inside a repository", async () => {
		let calls = 0;
		const run: RunGit = async () => {
			calls += 1;
			return { stdout: "", stderr: "", code: 1 };
		};
		const reader = createReviewReaderFrom(run, repo, { repo: { fromGit: false } });
		expect(await reader.snapshot({ from: { kind: "index" }, to: { kind: "tree" } })).toEqual({
			kind: "failed",
			message: NOT_A_REPOSITORY,
		});
		expect(await reader.baseRef()).toEqual({ kind: "failed", message: NOT_A_REPOSITORY });
		expect(calls).toBe(0);
	});

	test("a plain checkout answers its branch from its files with no git call", async () => {
		writeFileSync(join(repo, ".git", "HEAD"), "ref: refs/heads/main\n");
		mkdirSync(join(repo, ".git", "refs", "heads"), { recursive: true });
		writeFileSync(join(repo, ".git", "refs", "heads", "main"), `${SHA}\n`);
		const { pi, calls } = fakePi(repo);
		expect(await createGitStatus(pi, repo)()).toEqual({ branch: "main", head: undefined });
		expect(calls).toHaveLength(0);
	});

	test("a plain checkout's diff list skips the repository and commit probes and reuses its window", async () => {
		writeFileSync(join(repo, ".git", "HEAD"), "ref: refs/heads/main\n");
		mkdirSync(join(repo, ".git", "refs", "heads"), { recursive: true });
		writeFileSync(join(repo, ".git", "refs", "heads", "main"), `${SHA}\n`);
		const { pi, calls } = fakePi(repo);
		let now = 0;
		const diff = createGitDiff(pi, repo, { ttlMs: 2000, now: () => now });
		expect(await diff.list("head")).toEqual({ mode: "head", files: [], stat: "", insertions: 0, deletions: 0 });
		expect(calls.some((args) => args.includes("rev-parse"))).toBe(false);
		expect(calls.some((args) => args.includes("--no-optional-locks"))).toBe(true);
		expect(calls.some((args) => args.includes("diff") && args.includes("--stat"))).toBe(true);
		const afterFirst = calls.length;
		now = 1000;
		expect(await diff.list("head")).toEqual({ mode: "head", files: [], stat: "", insertions: 0, deletions: 0 });
		expect(calls).toHaveLength(afterFirst);
		now = 2001;
		await diff.list("head");
		expect(calls.length).toBeGreaterThan(afterFirst);
	});
});
