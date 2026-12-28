import { describe, expect, test } from "bun:test";
import { gitArgv } from "./tool.ts";

describe("git push", () => {
	test("pushes the default branch and every fully qualified spelling of it", () => {
		for (const ref of ["main", "refs/heads/main", "heads/main"]) {
			expect(gitArgv({ action: "push", ref }), ref).toEqual(["push", "origin", `${ref}:${ref}`]);
		}
	});

	test("refuses a refspec where a branch name is required", () => {
		expect(() => gitArgv({ action: "push", ref: "feature:main" })).toThrow("not a refspec");
	});

	test("pushes a named branch", () => {
		expect(gitArgv({ action: "push", ref: "feature/x" })).toEqual(["push", "origin", "feature/x:feature/x"]);
	});

	test("defaults to the current branch when ref is omitted", () => {
		expect(gitArgv({ action: "push" }, { branch: "main" })).toEqual(["push", "origin", "main:main"]);
		expect(() => gitArgv({ action: "push" })).toThrow("needs a `ref` when HEAD is detached");
	});

	test("leases a push to the remote sha the caller read", () => {
		expect(gitArgv({ action: "push", ref: "feature/x", expectedRemote: "abc123" })).toEqual([
			"push",
			"--force-with-lease=feature/x:abc123",
			"origin",
			"feature/x:feature/x",
		]);
	});

	test("refuses a lease that is not a sha", () => {
		expect(() => gitArgv({ action: "push", ref: "feature/x", expectedRemote: "origin/main" })).toThrow(
			"expectedRemote",
		);
	});
});
