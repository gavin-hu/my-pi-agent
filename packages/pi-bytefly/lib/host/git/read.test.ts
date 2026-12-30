/**
 * The filesystem probe that lets a caller skip git, and `repoRoot`'s use of it.
 *
 * A directory outside a repository must cost zero git spawns; one inside a repository still asks
 * git. `GIT_DIR` overrides discovery, so the probe defers to git when git says where the repository
 * is.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { gitOnPath, hasGitPointerFile, insideRepository } from "./probe.ts";
import { repoRoot, repoState, repoStateFor, resolvedByMerge, tracking } from "./read.ts";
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

	test("a bare repository layout counts without a .git marker", () => {
		const bare = join(dir, "bare");
		mkdirSync(join(bare, "objects"), { recursive: true });
		mkdirSync(join(bare, "refs"));
		writeFileSync(join(bare, "HEAD"), "ref: refs/heads/main\n");
		expect(insideRepository(bare)).toBe(true);
		expect(hasGitPointerFile(bare)).toBe(false);
		const nested = join(bare, "objects", "ab");
		mkdirSync(nested, { recursive: true });
		expect(insideRepository(nested)).toBe(true);
		const partial = join(dir, "partial");
		mkdirSync(join(partial, "objects"), { recursive: true });
		writeFileSync(join(partial, "HEAD"), "ref: refs/heads/main\n");
		expect(insideRepository(partial)).toBe(false);
	});

	test("defers to git when GIT_DIR or GIT_WORK_TREE is set", () => {
		process.env.GIT_DIR = join(dir, "elsewhere");
		expect(insideRepository(dir)).toBe(true);
		delete process.env.GIT_DIR;
		process.env.GIT_WORK_TREE = join(dir, "tree");
		expect(insideRepository(dir)).toBe(true);
	});
});

describe("hasGitPointerFile", () => {
	let dir = "";
	let previousGitDir: string | undefined;
	let previousWorkTree: string | undefined;

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "pi-git-pointer-"));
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

	test("is false for a directory marker and true for a pointer file above cwd", () => {
		expect(hasGitPointerFile(dir)).toBe(false);
		mkdirSync(join(dir, ".git"));
		expect(hasGitPointerFile(dir)).toBe(false);
		rmSync(join(dir, ".git"), { recursive: true });
		writeFileSync(join(dir, ".git"), "gitdir: /elsewhere/.git/worktrees/x\n");
		expect(hasGitPointerFile(dir)).toBe(true);
		const nested = join(dir, "a", "b");
		mkdirSync(nested, { recursive: true });
		expect(hasGitPointerFile(nested)).toBe(true);
	});

	test("defers to git when GIT_DIR or GIT_WORK_TREE is set", () => {
		process.env.GIT_DIR = join(dir, "elsewhere");
		expect(hasGitPointerFile(dir)).toBe(true);
		delete process.env.GIT_DIR;
		process.env.GIT_WORK_TREE = join(dir, "tree");
		expect(hasGitPointerFile(dir)).toBe(true);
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

describe("repoState", () => {
	let dir = "";
	let previousGitDir: string | undefined;
	let previousWorkTree: string | undefined;

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "pi-git-state-"));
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

	function run(state: { committed: boolean; branch?: string; worktree?: boolean }): RunGit {
		return async (args) => {
			const joined = args.join(" ");
			if (joined === "rev-parse --show-toplevel") return { stdout: `${dir}\n`, stderr: "", code: 0 };
			if (joined === "rev-parse --verify --quiet HEAD")
				return state.committed ? { stdout: "abc\n", stderr: "", code: 0 } : { stdout: "", stderr: "", code: 1 };
			if (joined === "rev-parse --abbrev-ref HEAD")
				return state.branch === undefined
					? { stdout: "HEAD\n", stderr: "", code: 0 }
					: { stdout: `${state.branch}\n`, stderr: "", code: 0 };
			if (joined === "rev-parse --absolute-git-dir")
				return {
					stdout: `${state.worktree === true ? join(dir, ".git", "worktrees", "x") : join(dir, ".git")}\n`,
					stderr: "",
					code: 0,
				};
			if (joined === "rev-parse --path-format=absolute --git-common-dir")
				return { stdout: `${join(dir, ".git")}\n`, stderr: "", code: 0 };
			return { stdout: "", stderr: "", code: 1 };
		};
	}

	test("is none outside a repository and spawns nothing", async () => {
		let calls = 0;
		const state = await repoState(async () => {
			calls += 1;
			return { stdout: "", stderr: "", code: 1 };
		}, dir);
		expect(state).toEqual({ kind: "none" });
		expect(calls).toBe(0);
	});

	test("is unborn inside a repository with no commit, with its branch when git names one", async () => {
		mkdirSync(join(dir, ".git"));
		expect(await repoState(run({ committed: false, branch: "main" }), dir)).toEqual({
			kind: "unborn",
			root: realpathSync.native(dir),
			branch: "main",
		});
	});

	test("is repo with its branch, and marks a linked worktree as one", async () => {
		mkdirSync(join(dir, ".git", "worktrees", "x"), { recursive: true });
		const main = await repoState(run({ committed: true, branch: "main" }), dir);
		expect(main).toEqual({ kind: "repo", root: realpathSync.native(dir), branch: "main" });
		const tree = await repoState(run({ committed: true, branch: "feature", worktree: true }), dir);
		expect(tree).toEqual({ kind: "repo", root: realpathSync.native(dir), branch: "feature", inWorktree: true });
	});

	test("a detached head names no branch", async () => {
		mkdirSync(join(dir, ".git"));
		const state = await repoState(run({ committed: true }), dir);
		expect(state.kind).toBe("repo");
		expect(state.branch).toBeUndefined();
	});
});

describe("gitOnPath", () => {
	let dir = "";

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "pi-git-path-"));
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	test("finds an executable git on PATH and ignores an empty or non-executable one", () => {
		const bin = join(dir, "bin");
		mkdirSync(bin);
		const file = join(bin, process.platform === "win32" ? "git.exe" : "git");
		writeFileSync(file, "");
		if (process.platform !== "win32") chmodSync(file, 0o755);
		expect(gitOnPath({ PATH: bin })).toBe(true);
		expect(gitOnPath({ PATH: join(dir, "empty") })).toBe(false);
		if (process.platform !== "win32") {
			chmodSync(file, 0o644);
			expect(gitOnPath({ PATH: bin })).toBe(false);
		}
	});
});

describe("repoStateFor", () => {
	let dir = "";

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "pi-git-state-for-"));
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	function piSpy(options: { throwOnExec?: boolean } = {}): { pi: Pick<ExtensionAPI, "exec">; calls: () => number } {
		const state = { calls: 0 };
		const pi = {
			exec: async () => {
				state.calls += 1;
				if (options.throwOnExec === true) throw new Error("spawn git ENOENT");
				return { stdout: "", stderr: "", code: 1, killed: false, truncated: false };
			},
		} as unknown as Pick<ExtensionAPI, "exec">;
		return { pi, calls: () => state.calls };
	}

	test("reports no-git without spawning when git is missing outside or inside a repository", async () => {
		const fake = piSpy();
		expect(await repoStateFor(fake.pi, dir, { gitAvailable: () => false })).toEqual({ kind: "no-git" });
		expect(fake.calls()).toBe(0);
		mkdirSync(join(dir, ".git"));
		expect(await repoStateFor(fake.pi, dir, { gitAvailable: () => false })).toEqual({ kind: "no-git" });
		expect(fake.calls()).toBe(0);
	});

	test("keeps none spawn-free outside a repository when git is present", async () => {
		const fake = piSpy();
		expect(await repoStateFor(fake.pi, dir, { gitAvailable: () => true })).toEqual({ kind: "none" });
		expect(fake.calls()).toBe(0);
	});

	test("reports no-git with the reason when the runner fails instead of claiming unborn", async () => {
		mkdirSync(join(dir, ".git"));
		const fake = piSpy({ throwOnExec: true });
		expect(await repoStateFor(fake.pi, dir, { gitAvailable: () => true })).toEqual({
			kind: "no-git",
			reason: "spawn git ENOENT",
		});
	});
});

describe("tracking", () => {
	const result =
		(stdout: string): RunGit =>
		async () => ({ stdout, stderr: "", code: 0 });

	test("reads two non-negative counts in behind/ahead order", async () => {
		expect(await tracking(result("3\t2\n"), ".")).toEqual({ behind: 3, ahead: 2 });
	});

	test("returns undefined for a missing side or a non-numeric answer", async () => {
		expect(await tracking(result("3\n"), ".")).toBeUndefined();
		expect(await tracking(result("3\t\n"), ".")).toBeUndefined();
		expect(await tracking(result("a\t2\n"), ".")).toBeUndefined();
	});
});

describe("resolvedByMerge", () => {
	function runner(diffOutputs: { own: string; landed: string }, calls: string[][] = []): RunGit {
		return async (args) => {
			calls.push(args);
			if (args.includes("merge-base")) return { stdout: "base\n", stderr: "", code: 0 };
			if (args.includes("diff")) {
				const to = args.at(-1);
				return { stdout: to === "reviewed" ? diffOutputs.own : diffOutputs.landed, stderr: "", code: 0 };
			}
			return { stdout: "", stderr: "", code: 0 };
		};
	}

	test("flags a merge resolution that changed a binary file's content", async () => {
		const own =
			"diff --git a/logo.png b/logo.png\nindex 1111..aaaa 100644\nBinary files a/logo.png and b/logo.png differ\n";
		const landed =
			"diff --git a/logo.png b/logo.png\nindex 1111..bbbb 100644\nBinary files a/logo.png and b/logo.png differ\n";
		expect(await resolvedByMerge(runner({ own, landed }), ".", "reviewed", "merged")).toEqual(["logo.png"]);
	});

	test("keeps an identical binary change and a path containing b/ matched", async () => {
		const binary =
			"diff --git a/logo.png b/logo.png\nindex 1111..aaaa 100644\nBinary files a/logo.png and b/logo.png differ\n";
		expect(await resolvedByMerge(runner({ own: binary, landed: binary }), ".", "reviewed", "merged")).toEqual([]);
		const path = "diff --git a/foo b/bar b/foo b/bar\nindex 1111..aaaa 100644\n+same\n";
		expect(await resolvedByMerge(runner({ own: path, landed: path }), ".", "reviewed", "merged")).toEqual([]);
	});

	test("keeps external diff helpers, textconv and renames out of the proof read", async () => {
		const calls: string[][] = [];
		await resolvedByMerge(runner({ own: "", landed: "" }, calls), ".", "reviewed", "merged");
		const diff = calls.find((args) => args.includes("diff"));
		expect(diff).toContain("--no-ext-diff");
		expect(diff).toContain("--no-textconv");
		expect(diff).toContain("--no-renames");
		expect(diff).toContain("--full-index");
	});
});
