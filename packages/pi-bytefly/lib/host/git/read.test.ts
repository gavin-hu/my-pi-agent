/**
 * The filesystem probe that lets a caller skip git, and `repoRoot`'s use of it.
 *
 * A directory outside a repository must cost zero git spawns; one inside a repository still asks
 * git. `GIT_DIR` overrides discovery, so the probe defers to git when git says where the repository
 * is.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { insideRepository, repoRoot } from "./read.ts";
import type { RunGit } from "./runner.ts";

describe("insideRepository", () => {
	let dir = "";
	let previousGitDir: string | undefined;
	let previousWorkTree: string | undefined;

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "pi-git-read-"));
		previousGitDir = process.env.GIT_DIR;
		previousWorkTree = process.env.GIT_WORK_TREE;
		delete process.env.GIT_DIR;
		delete process.env.GIT_WORK_TREE;
	});

	afterEach(() => {
		if (previousGitDir === undefined) delete process.env.GIT_DIR;
		else process.env.GIT_DIR = previousGitDir;
		if (previousWorkTree === undefined) delete process.env.GIT_WORK_TREE;
		else process.env.GIT_WORK_TREE = previousWorkTree;
		rmSync(dir, { recursive: true, force: true });
	});

	test("is false outside a repository and true in an ancestor's repository", () => {
		expect(insideRepository(dir)).toBe(false);
		mkdirSync(join(dir, ".git"));
		expect(insideRepository(dir)).toBe(true);
		const nested = join(dir, "a", "b");
		mkdirSync(nested, { recursive: true });
		expect(insideRepository(nested)).toBe(true);
	});

	test("a .git pointer file counts, as a linked worktree has", () => {
		writeFileSync(join(dir, ".git"), "gitdir: /elsewhere/.git/worktrees/x\n");
		expect(insideRepository(dir)).toBe(true);
	});

	test("defers to git when GIT_DIR or GIT_WORK_TREE is set", () => {
		process.env.GIT_DIR = join(dir, "elsewhere");
		expect(insideRepository(dir)).toBe(true);
		delete process.env.GIT_DIR;
		process.env.GIT_WORK_TREE = join(dir, "tree");
		expect(insideRepository(dir)).toBe(true);
	});
});

describe("repoRoot", () => {
	let dir = "";
	let previousGitDir: string | undefined;
	let previousWorkTree: string | undefined;

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "pi-git-root-"));
		previousGitDir = process.env.GIT_DIR;
		previousWorkTree = process.env.GIT_WORK_TREE;
		delete process.env.GIT_DIR;
		delete process.env.GIT_WORK_TREE;
	});

	afterEach(() => {
		if (previousGitDir === undefined) delete process.env.GIT_DIR;
		else process.env.GIT_DIR = previousGitDir;
		if (previousWorkTree === undefined) delete process.env.GIT_WORK_TREE;
		else process.env.GIT_WORK_TREE = previousWorkTree;
		rmSync(dir, { recursive: true, force: true });
	});

	test("answers undefined without calling the runner outside a repository", async () => {
		let calls = 0;
		const run: RunGit = async () => {
			calls += 1;
			return { stdout: `${dir}\n`, stderr: "", code: 0 };
		};
		expect(await repoRoot(run, dir)).toBeUndefined();
		expect(calls).toBe(0);
	});

	test("still asks git inside a repository and canonicalizes its answer", async () => {
		mkdirSync(join(dir, ".git"));
		let calls = 0;
		const run: RunGit = async (args) => {
			calls += 1;
			expect(args).toEqual(["rev-parse", "--show-toplevel"]);
			return { stdout: `${dir}\n`, stderr: "", code: 0 };
		};
		expect(await repoRoot(run, dir)).toBe(realpathSync.native(dir));
		expect(calls).toBe(1);
	});
});
