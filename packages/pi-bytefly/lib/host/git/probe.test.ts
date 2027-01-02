/**
 * Filesystem repository probes: the zero-spawn facts a plain checkout, an unborn branch, a detached
 * HEAD and a linked worktree answer, and every layout git must read instead.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { hasGitPointerFile, insideRepository, probeLocalRepository } from "./probe.ts";

const SHA = "0123456789abcdef0123456789abcdef01234567";
const OTHER = "abcdef0123456789abcdef0123456789abcdef01";

let dir = "";
let previousGitDir: string | undefined;
let previousWorkTree: string | undefined;

beforeEach(() => {
	dir = realpathSync.native(mkdtempSync(join(tmpdir(), "pi-git-probe-")));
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

function write(path: string, content: string): void {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, content);
}

describe("probeLocalRepository", () => {
	test("answers none outside a repository and reports no pointer or marker", () => {
		const nested = join(dir, "a", "b");
		mkdirSync(nested, { recursive: true });
		expect(insideRepository(nested)).toBe(false);
		expect(hasGitPointerFile(nested)).toBe(false);
		expect(probeLocalRepository(nested)).toEqual({ kind: "none" });
	});

	test("reads an ordinary checkout, its branch, head and default branch from files", () => {
		const repo = join(dir, "repo");
		write(join(repo, ".git", "HEAD"), "ref: refs/heads/main\n");
		write(join(repo, ".git", "refs", "heads", "main"), `${SHA}\n`);
		write(join(repo, ".git", "refs", "remotes", "origin", "HEAD"), "ref: refs/remotes/origin/trunk\n");
		const probe = probeLocalRepository(join(repo));
		expect(probe).toMatchObject({
			kind: "repo",
			root: repo,
			branch: "main",
			head: SHA,
			inWorktree: false,
			defaultBranch: "trunk",
		});
		expect(hasGitPointerFile(repo)).toBe(false);
		expect(insideRepository(repo)).toBe(true);
	});

	test("reads an unborn branch, a detached head and a packed default branch", () => {
		const unborn = join(dir, "unborn");
		write(join(unborn, ".git", "HEAD"), "ref: refs/heads/master\n");
		expect(probeLocalRepository(unborn)).toMatchObject({ kind: "unborn", branch: "master" });
		expect(probeLocalRepository(unborn)).not.toHaveProperty("head");

		const detached = join(dir, "detached");
		write(join(detached, ".git", "HEAD"), `${OTHER}\n`);
		expect(probeLocalRepository(detached)).toMatchObject({ kind: "repo", head: OTHER });
		expect(probeLocalRepository(detached)).not.toHaveProperty("branch");

		const packed = join(dir, "packed");
		write(join(packed, ".git", "HEAD"), "ref: refs/heads/feature\n");
		write(
			join(packed, ".git", "packed-refs"),
			`# pack-refs with: peeled\n${SHA} refs/heads/feature\n${OTHER} refs/heads/main\n`,
		);
		expect(probeLocalRepository(packed)).toMatchObject({
			kind: "repo",
			branch: "feature",
			head: SHA,
			defaultBranch: "main",
		});
	});

	test("follows a linked worktree's gitdir pointer and shared commondir", () => {
		const main = join(dir, "main");
		const worktree = join(dir, "feature");
		write(join(main, ".git", "HEAD"), "ref: refs/heads/main\n");
		write(join(main, ".git", "refs", "heads", "main"), `${SHA}\n`);
		write(join(main, ".git", "refs", "remotes", "origin", "HEAD"), "ref: refs/remotes/origin/main\n");
		write(join(main, ".git", "worktrees", "feature", "HEAD"), "ref: refs/heads/worktree-feature\n");
		write(join(main, ".git", "worktrees", "feature", "commondir"), "../..\n");
		write(join(main, ".git", "refs", "heads", "worktree-feature"), `${OTHER}\n`);
		write(join(worktree, ".git"), `gitdir: ${join(main, ".git", "worktrees", "feature")}\n`);
		expect(probeLocalRepository(worktree)).toMatchObject({
			kind: "repo",
			root: worktree,
			gitDir: join(main, ".git", "worktrees", "feature"),
			commonDir: join(main, ".git"),
			branch: "worktree-feature",
			head: OTHER,
			inWorktree: true,
			defaultBranch: "main",
		});
		expect(hasGitPointerFile(worktree)).toBe(true);
	});

	test("treats a submodule pointer as a checkout, not a linked worktree", () => {
		const submodule = join(dir, "sub");
		const store = join(dir, "super", ".git", "modules", "sub");
		write(join(store, "HEAD"), "ref: refs/heads/main\n");
		write(join(store, "refs", "heads", "main"), `${SHA}\n`);
		write(join(submodule, ".git"), `gitdir: ${store}\n`);
		expect(probeLocalRepository(submodule)).toMatchObject({
			kind: "repo",
			root: submodule,
			gitDir: store,
			commonDir: store,
			branch: "main",
			inWorktree: false,
		});
	});

	test("answers unknown for layouts git must interpret", () => {
		const missingHead = join(dir, "empty");
		mkdirSync(join(missingHead, ".git"), { recursive: true });
		expect(probeLocalRepository(missingHead)).toEqual({ kind: "unknown" });

		const reftable = join(dir, "reftable");
		write(join(reftable, ".git", "HEAD"), "ref: refs/heads/main\n");
		mkdirSync(join(reftable, ".git", "reftable"), { recursive: true });
		expect(probeLocalRepository(reftable)).toEqual({ kind: "unknown" });

		const repo = join(dir, "env");
		write(join(repo, ".git", "HEAD"), "ref: refs/heads/main\n");
		write(join(repo, ".git", "refs", "heads", "main"), `${SHA}\n`);
		process.env.GIT_DIR = join(repo, ".git");
		expect(probeLocalRepository(repo)).toEqual({ kind: "unknown" });
		delete process.env.GIT_DIR;

		const bare = join(dir, "bare.git");
		mkdirSync(join(bare, "objects"), { recursive: true });
		mkdirSync(join(bare, "refs"), { recursive: true });
		write(join(bare, "HEAD"), "ref: refs/heads/main\n");
		expect(probeLocalRepository(bare)).toEqual({ kind: "unknown" });
	});
});
