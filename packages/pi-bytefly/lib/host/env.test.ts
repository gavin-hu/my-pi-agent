import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	ENV_BRANCH,
	ENV_ROOT,
	effectiveRealCwd,
	resolveEffectiveCwd,
	withProcessEnv,
	worktreeBranch,
	worktreeIsolated,
	worktreeRoot,
} from "./env.ts";

let dir = "";
let previousRoot: string | undefined;
let previousBranch: string | undefined;

beforeEach(() => {
	dir = realpathSync.native(mkdtempSync(join(tmpdir(), "pi-env-")));
	previousRoot = process.env[ENV_ROOT];
	previousBranch = process.env[ENV_BRANCH];
	delete process.env[ENV_ROOT];
	delete process.env[ENV_BRANCH];
});

afterEach(() => {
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
