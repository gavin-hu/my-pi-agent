/**
 * Project probes: zero spawn outside a repository, instruction file order, and check detection from
 * manifests that already state a command.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { detectCheckCommand, instructionFileAt, probeRepo } from "./project.ts";

let dir = "";
let previousRoot: string | undefined;
let previousCheckout: string | undefined;
let previousGitDir: string | undefined;
let previousWorkTree: string | undefined;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "pi-project-probe-"));
	previousRoot = process.env.PI_WORKTREE_ROOT;
	previousCheckout = process.env.PI_WORKTREE_MAIN;
	previousGitDir = process.env.GIT_DIR;
	previousWorkTree = process.env.GIT_WORK_TREE;
	delete process.env.PI_WORKTREE_ROOT;
	delete process.env.PI_WORKTREE_MAIN;
	delete process.env.GIT_DIR;
	delete process.env.GIT_WORK_TREE;
});

afterEach(() => {
	const restore = (key: string, value: string | undefined) => {
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
	};
	restore("PI_WORKTREE_ROOT", previousRoot);
	restore("PI_WORKTREE_MAIN", previousCheckout);
	restore("GIT_DIR", previousGitDir);
	restore("GIT_WORK_TREE", previousWorkTree);
	rmSync(dir, { recursive: true, force: true });
});

function fakePi(options: { committed: boolean; branch?: string; head?: string }) {
	let calls = 0;
	const ok = (stdout: string) => ({ stdout, stderr: "", code: 0, killed: false, truncated: false });
	const fail = { stdout: "", stderr: "", code: 1, killed: false, truncated: false };
	const pi: Pick<ExtensionAPI, "exec"> = {
		exec: async (_command, args) => {
			calls += 1;
			const joined = args.join(" ");
			if (joined === "rev-parse --show-toplevel") return ok(`${dir}\n`);
			if (joined === "rev-parse --verify --quiet HEAD") return options.committed ? ok("abc\n") : fail;
			if (joined === "rev-parse --abbrev-ref HEAD")
				return options.branch === undefined ? ok("HEAD\n") : ok(`${options.branch}\n`);
			if (joined === "rev-parse --absolute-git-dir") return ok(`${join(dir, ".git")}\n`);
			if (joined === "rev-parse --path-format=absolute --git-common-dir") return ok(`${join(dir, ".git")}\n`);
			if (joined === "symbolic-ref --quiet --short HEAD") return ok(`${options.head ?? "main"}\n`);
			if (joined.startsWith("symbolic-ref")) return fail;
			if (joined.startsWith("rev-parse --verify")) return fail;
			return fail;
		},
	};
	return {
		pi,
		calls: () => calls,
	};
}

describe("instructionFileAt", () => {
	test("returns the first loaded instruction file at the root", () => {
		expect(instructionFileAt(dir)).toBeUndefined();
		writeFileSync(join(dir, "CLAUDE.md"), "x");
		expect(instructionFileAt(dir)?.endsWith("CLAUDE.md")).toBe(true);
		writeFileSync(join(dir, "AGENTS.md"), "x");
		expect(instructionFileAt(dir)?.endsWith("AGENTS.md")).toBe(true);
		writeFileSync(join(dir, "AGENTS.override.md"), "x");
		expect(instructionFileAt(dir)?.endsWith("AGENTS.override.md")).toBe(true);
	});
});

describe("detectCheckCommand", () => {
	test("prefers check, then test/typecheck/build, using the lockfile's manager", () => {
		writeFileSync(join(dir, "bun.lock"), "");
		writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { build: "tsc", test: "bun test" } }));
		expect(detectCheckCommand(dir)).toEqual({ command: "bun run test", source: "package.json", recorded: false });
		writeFileSync(join(dir, "package.json"), JSON.stringify({ scripts: { check: "bun run check" } }));
		expect(detectCheckCommand(dir)).toEqual({ command: "bun run check", source: "package.json", recorded: false });
	});

	test("falls back to a Makefile target and returns nothing when no source states one", () => {
		expect(detectCheckCommand(dir)).toBeUndefined();
		writeFileSync(join(dir, "Makefile"), "check:\n\ttrue\n");
		expect(detectCheckCommand(dir)).toEqual({ command: "make check", source: "Makefile", recorded: false });
	});

	test("suggests Cargo, Go, Deno and pyproject checks as unrecorded", () => {
		writeFileSync(join(dir, "Cargo.toml"), '[package]\nname = "demo"\n');
		expect(detectCheckCommand(dir)).toEqual({ command: "cargo test", source: "Cargo.toml", recorded: false });
		rmSync(join(dir, "Cargo.toml"));
		writeFileSync(join(dir, "go.mod"), "module example.com/demo\n");
		expect(detectCheckCommand(dir)).toEqual({ command: "go test ./...", source: "go.mod", recorded: false });
		rmSync(join(dir, "go.mod"));
		writeFileSync(join(dir, "deno.json"), JSON.stringify({ tasks: { test: "deno test", check: "deno check ." } }));
		expect(detectCheckCommand(dir)).toEqual({ command: "deno task check", source: "deno.json", recorded: false });
		writeFileSync(join(dir, "deno.json"), JSON.stringify({ tasks: {} }));
		expect(detectCheckCommand(dir)).toEqual({ command: "deno test", source: "deno.json", recorded: false });
		writeFileSync(join(dir, "deno.json"), "not json");
		expect(detectCheckCommand(dir)).toBeUndefined();
		rmSync(join(dir, "deno.json"));
		writeFileSync(join(dir, "pyproject.toml"), "[tool.pytest.ini_options]\n");
		expect(detectCheckCommand(dir)).toEqual({ command: "pytest", source: "pyproject.toml", recorded: false });
		writeFileSync(join(dir, "pyproject.toml"), '[project]\nname = "demo"\n');
		expect(detectCheckCommand(dir)).toBeUndefined();
	});
});

describe("probeRepo", () => {
	test("spawns nothing outside a repository", async () => {
		const fake = fakePi({ committed: true, branch: "main" });
		expect(await probeRepo(fake.pi, dir)).toEqual({ kind: "none" });
		expect(fake.calls()).toBe(0);
	});

	test("answers a plain checkout from its files without spawning git", async () => {
		const repo = join(dir, "plain");
		mkdirSync(join(repo, ".git", "refs", "heads"), { recursive: true });
		mkdirSync(join(repo, ".git", "refs", "remotes", "origin"), { recursive: true });
		writeFileSync(join(repo, ".git", "HEAD"), "ref: refs/heads/main\n");
		writeFileSync(join(repo, ".git", "refs", "heads", "main"), "0123456789abcdef0123456789abcdef01234567\n");
		writeFileSync(join(repo, ".git", "refs", "remotes", "origin", "HEAD"), "ref: refs/remotes/origin/main\n");
		const fake = fakePi({ committed: true, branch: "main" });
		expect(await probeRepo(fake.pi, repo, { gitAvailable: () => true })).toEqual({
			kind: "repo",
			root: realpathSync.native(repo),
			branch: "main",
			defaultBranch: "main",
		});
		expect(fake.calls()).toBe(0);
	});

	test("reports no-git without spawning when git is missing", async () => {
		const fake = fakePi({ committed: true, branch: "main" });
		expect(await probeRepo(fake.pi, dir, { gitAvailable: () => false })).toEqual({ kind: "no-git" });
		expect(fake.calls()).toBe(0);
	});

	test("reads an unborn branch through symbolic-ref and a committed branch directly", async () => {
		mkdirSync(join(dir, ".git"));
		const root = realpathSync.native(dir);
		const unborn = fakePi({ committed: false, head: "master" });
		expect(await probeRepo(unborn.pi, dir)).toEqual({ kind: "unborn", root, branch: "master" });
		const repo = fakePi({ committed: true, branch: "main" });
		expect(await probeRepo(repo.pi, dir)).toEqual({ kind: "repo", root, branch: "main" });
	});
});
