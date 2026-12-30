import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG } from "./config.ts";
import { analyzeBashCommand, guardToolCwd } from "./guard.ts";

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
			guardToolCwd("subagent", { steps: [{ id: "one", agent: "worker", task: "x", cwd: "../outside" }] }, root)?.block,
		).toBe(true);
	});
});

describe("analyzeBashCommand", () => {
	test("blocks git redirection behind a wrapper and allows an in-worktree path", () => {
		expect(analyzeBashCommand(`doas git -C ${outside} status`, root, DEFAULT_CONFIG)?.block).toBe(true);
		expect(analyzeBashCommand(`git -C ${outside} status`, root, DEFAULT_CONFIG)?.block).toBe(true);
		expect(analyzeBashCommand(`git -C ${root} status`, root, DEFAULT_CONFIG)).toBeUndefined();
	});

	test("blocks a redirection that leaves the worktree", () => {
		expect(analyzeBashCommand(`echo hi > ${outside}/out.txt`, root, DEFAULT_CONFIG)?.block).toBe(true);
	});

	test("does not read commands or paths inside a heredoc body", () => {
		expect(analyzeBashCommand(`cat <<'EOF'\ngit -C ${outside} status\nEOF`, root, DEFAULT_CONFIG)).toBeUndefined();
	});

	test("still reads git redirects in unquoted heredoc substitutions and after quoted markers", () => {
		expect(analyzeBashCommand(`cat <<EOF\n$(git -C ${outside} status)\nEOF`, root, DEFAULT_CONFIG)?.block).toBe(
			true,
		);
		expect(analyzeBashCommand(`echo "<<EOF"\ngit -C ${outside} status\n`, root, DEFAULT_CONFIG)?.block).toBe(true);
	});
});
