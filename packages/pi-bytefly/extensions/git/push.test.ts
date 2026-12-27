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

	test("leases a push to the sha the caller read", () => {
		expect(gitArgv({ action: "push", ref: "feature/x", expected: "abc123" })).toEqual([
			"push",
			"--force-with-lease=feature/x:abc123",
			"origin",
			"feature/x:feature/x",
		]);
	});
});
