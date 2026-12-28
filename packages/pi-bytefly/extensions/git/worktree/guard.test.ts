import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { guardToolCwd } from "./guard.ts";

const root = realpathSync.native(mkdtempSync(join(tmpdir(), "pi-worktree-guard-")));
const outside = realpathSync.native(mkdtempSync(join(tmpdir(), "pi-worktree-guard-outside-")));
afterAll(() => {
	rmSync(root, { recursive: true, force: true });
	rmSync(outside, { recursive: true, force: true });
});

describe("guardToolCwd", () => {
	test("allows job and subagent cwd paths inside the worktree", () => {
		expect(guardToolCwd("job", { action: "start", cwd: "sub" }, root)).toBeUndefined();
		expect(guardToolCwd("job", { action: "start", cwd: join(root, "sub") }, root)).toBeUndefined();
		expect(guardToolCwd("subagent", { agent: "worker", task: "x", cwd: "sub" }, root)).toBeUndefined();
		expect(
			guardToolCwd("subagent", { steps: [{ id: "one", agent: "worker", task: "x", cwd: "sub" }] }, root),
		).toBeUndefined();
	});

	test("blocks job start cwd paths that leave the worktree", () => {
		expect(guardToolCwd("job", { action: "start", cwd: "../outside" }, root)?.block).toBe(true);
		expect(guardToolCwd("job", { action: "start", cwd: outside }, root)?.block).toBe(true);
		expect(guardToolCwd("job", { action: "status", cwd: outside }, root)).toBeUndefined();
	});

	test("blocks subagent cwd paths that leave the worktree, including workflow steps", () => {
		expect(guardToolCwd("subagent", { agent: "worker", task: "x", cwd: outside }, root)?.block).toBe(true);
		expect(
			guardToolCwd("subagent", { steps: [{ id: "one", agent: "worker", task: "x", cwd: "../outside" }] }, root)
				?.block,
		).toBe(true);
	});
});
