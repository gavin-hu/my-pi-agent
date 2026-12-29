import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	bindWorktree,
	clearWorktreeBinding,
	ENV_BRANCH,
	ENV_ROOT,
	effectiveCwdOf,
	effectiveRealCwd,
	resolveEffectiveCwd,
	worktreeBranch,
	worktreeIsolated,
	worktreeRoot,
} from "./worktree.ts";
import { sessionIdOf } from "./session-context.ts";
import { withProcessEnv } from "./environment.ts";

let dir = "";
let previousRoot: string | undefined;
let previousBranch: string | undefined;
const sessions: string[] = [];

function session(id: string): string {
	sessions.push(id);
	return id;
}

beforeEach(() => {
	dir = realpathSync.native(mkdtempSync(join(tmpdir(), "pi-env-")));
	previousRoot = process.env[ENV_ROOT];
	previousBranch = process.env[ENV_BRANCH];
	delete process.env[ENV_ROOT];
	delete process.env[ENV_BRANCH];
});

afterEach(() => {
	for (const id of sessions.splice(0)) clearWorktreeBinding(id);
	if (previousRoot === undefined) delete process.env[ENV_ROOT];
	else process.env[ENV_ROOT] = previousRoot;
	if (previousBranch === undefined) delete process.env[ENV_BRANCH];
	else process.env[ENV_BRANCH] = previousBranch;
	rmSync(dir, { recursive: true, force: true });
});

describe("withProcessEnv", () => {
	test("overlays a value and restores the previous value", () => {
		const key = "PI_TEST_OVERLAY";
		const previous = process.env[key];
		try {
			delete process.env[key];
			const seen = withProcessEnv({ [key]: "overlay" }, () => process.env[key]);
			expect(seen).toBe("overlay");
			expect(process.env[key]).toBeUndefined();

			process.env[key] = "base";
			expect(withProcessEnv({ [key]: "overlay" }, () => process.env[key])).toBe("overlay");
			expect(process.env[key]).toBe("base");
		} finally {
			if (previous === undefined) delete process.env[key];
			else process.env[key] = previous;
		}
	});

	test("restores every key when the call throws", () => {
		const key = "PI_TEST_OVERLAY";
		const previous = process.env[key];
		try {
			delete process.env[key];
			expect(() =>
				withProcessEnv({ [key]: "overlay" }, () => {
					throw new Error("fail");
				}),
			).toThrow("fail");
			expect(process.env[key]).toBeUndefined();
		} finally {
			if (previous === undefined) delete process.env[key];
			else process.env[key] = previous;
		}
	});
});

describe("workspace environment", () => {
	test("ordinary checkout reports no isolated workspace or branch", () => {
		process.env[ENV_BRANCH] = "worktree-ignored";
		expect(worktreeRoot()).toBeUndefined();
		expect(worktreeIsolated()).toBe(false);
		expect(worktreeBranch()).toBeUndefined();
		expect(resolveEffectiveCwd(dir)).toBe(dir);
	});

	test("publishes root and branch for an existing worktree", () => {
		process.env[ENV_ROOT] = dir;
		process.env[ENV_BRANCH] = "worktree-feature";
		expect(worktreeRoot()).toBe(dir);
		expect(worktreeIsolated()).toBe(true);
		expect(worktreeBranch()).toBe("worktree-feature");
		expect(resolveEffectiveCwd("/main")).toBe(dir);
		expect(effectiveRealCwd("/main")).toBe(dir);
	});

	test("a detached worktree publishes no branch while still isolated", () => {
		process.env[ENV_ROOT] = dir;
		expect(worktreeIsolated()).toBe(true);
		expect(worktreeBranch()).toBeUndefined();
	});

	test("keeps a missing published root instead of falling back to the checkout", () => {
		const missing = join(dir, "gone");
		process.env[ENV_ROOT] = missing;
		process.env[ENV_BRANCH] = "worktree-missing";
		expect(worktreeRoot()).toBe(missing);
		expect(worktreeIsolated()).toBe(true);
		expect(worktreeBranch()).toBe("worktree-missing");
		expect(resolveEffectiveCwd("/main")).toBe(missing);
		expect(effectiveRealCwd("/main")).toBe(missing);
	});
});

describe("session worktree bindings", () => {
	test("one session's binding does not leak into another session's reads", () => {
		const a = session("session-a");
		const b = session("session-b");
		const rootA = join(dir, "wt-a");
		const rootB = join(dir, "wt-b");
		bindWorktree(a, { root: rootA, branch: "feature-a", checkout: dir });
		bindWorktree(b, null);

		expect(worktreeRoot(a)).toBe(rootA);
		expect(worktreeBranch(a)).toBe("feature-a");
		expect(resolveEffectiveCwd("/main", a)).toBe(rootA);
		expect(worktreeRoot(b)).toBeUndefined();
		expect(resolveEffectiveCwd("/main", b)).toBe("/main");
		// The env mirror still carries the active child-process view for the bound session.
		expect(process.env[ENV_ROOT]).toBe(rootA);

		bindWorktree(b, { root: rootB, branch: "feature-b", checkout: dir });
		expect(process.env[ENV_ROOT]).toBe(rootB);
		clearWorktreeBinding(b);
		expect(worktreeRoot(a)).toBe(rootA);
		expect(process.env[ENV_ROOT]).toBe(rootA);
		clearWorktreeBinding(a);
		expect(process.env[ENV_ROOT]).toBeUndefined();
	});

	test("an unknown session does not borrow another session's env mirror", () => {
		const a = session("session-known");
		bindWorktree(a, { root: join(dir, "wt-a"), branch: "feature", checkout: dir });
		expect(worktreeRoot("session-unknown")).toBeUndefined();
		expect(resolveEffectiveCwd("/main", "session-unknown")).toBe("/main");
	});

	test("reads the session id and resolves the effective cwd from a context", () => {
		const id = session("session-ctx");
		const root = join(dir, "wt-ctx");
		bindWorktree(id, { root, checkout: dir });
		const ctx = { cwd: "/main", sessionManager: { getSessionId: () => id } };
		expect(sessionIdOf(ctx)).toBe(id);
		expect(effectiveCwdOf(ctx)).toBe(root);
		expect(sessionIdOf({ sessionManager: { getSessionId: () => "" } })).toBeUndefined();
		expect(sessionIdOf(undefined)).toBeUndefined();
	});
});
