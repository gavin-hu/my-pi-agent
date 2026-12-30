/**
 * Repository activation: init sets main and a private `.pi/` exclude, baseline commit stages no
 * user files, and a declined or failed git call returns a readable error with no throw.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RunGit } from "./runner.ts";
import { ensureBaselineCommit, excludePiDir, initializeRepository } from "./activate.ts";

let dir = "";
let previousRoot: string | undefined;
let previousCheckout: string | undefined;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "pi-git-activate-"));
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

function runner(options: { commits?: boolean; fail?: "init" | "commit" } = {}): { run: RunGit; calls: string[][] } {
	const calls: string[][] = [];
	const ok = (stdout = "") => ({ stdout, stderr: "", code: 0 });
	const fail = (stderr: string) => ({ stdout: "", stderr, code: 1 });
	const run: RunGit = async (args) => {
		calls.push(args);
		const joined = args.join(" ");
		if (joined === "init") return options.fail === "init" ? fail("cannot init") : ok();
		if (joined === "symbolic-ref HEAD refs/heads/main") return ok();
		if (joined === "rev-parse --show-toplevel") return ok(`${dir}\n`);
		if (joined === "rev-parse --git-path info/exclude") return ok(`${join(dir, ".git", "info", "exclude")}\n`);
		if (joined === "rev-parse --verify --quiet HEAD") return options.commits ? ok("abc\n") : fail("no head");
		if (joined.startsWith("commit --allow-empty"))
			return options.fail === "commit" ? fail("Author identity unknown") : ok();
		return fail("unexpected");
	};
	return { run, calls };
}

describe("git activation", () => {
	test("initialize sets main, writes the private exclude, and makes a baseline commit", async () => {
		const fake = runner();
		const answer = await initializeRepository(fake.run, dir);
		expect(answer).toMatchObject({ ok: true, root: dir, committed: true, ignored: true });
		expect(fake.calls.map((call) => call[0])).toContain("init");
		expect(fake.calls.map((call) => call[0])).toContain("commit");
		expect(fake.calls.find((call) => call[0] === "commit")).toContain("--only");
		const exclude = join(dir, ".git", "info", "exclude");
		expect(existsSync(exclude)).toBe(true);
		expect(readFileSync(exclude, "utf8")).toContain(".pi/");
	});

	test("a baseline-only activation still writes the private .pi/ exclude", async () => {
		const fake = runner();
		const answer = await ensureBaselineCommit(fake.run, dir);
		expect(answer).toMatchObject({ ok: true, committed: true, ignored: true });
		expect(readFileSync(join(dir, ".git", "info", "exclude"), "utf8")).toContain(".pi/");
	});

	test("an existing commit is left alone and an existing exclude is not duplicated", async () => {
		mkdirSync(join(dir, ".git", "info"), { recursive: true });
		const exclude = join(dir, ".git", "info", "exclude");
		writeFileSync(exclude, ".pi/\n");
		const before = readFileSync(exclude, "utf8");
		expect(await excludePiDir(runner().run, dir)).toBe(true);
		expect(readFileSync(exclude, "utf8")).toBe(before);
		const answer = await ensureBaselineCommit(runner({ commits: true }).run, dir);
		expect(answer).toMatchObject({ ok: true, committed: false });
	});

	test("refuses to initialize inside an existing repository without running git", async () => {
		mkdirSync(join(dir, ".git"), { recursive: true });
		const fake = runner();
		const answer = await initializeRepository(fake.run, dir);
		expect(answer).toEqual({
			ok: false,
			error: "already inside a git repository; nothing was initialized or changed",
		});
		expect(fake.calls).toEqual([]);
	});

	test("git failures return their first line rather than throwing", async () => {
		const init = await initializeRepository(runner({ fail: "init" }).run, dir);
		expect(init).toEqual({ ok: false, error: "git init failed: cannot init" });
		const commit = await ensureBaselineCommit(runner({ fail: "commit" }).run, dir);
		expect(commit).toEqual({ ok: false, error: "could not create the baseline commit: Author identity unknown" });
	});
});
