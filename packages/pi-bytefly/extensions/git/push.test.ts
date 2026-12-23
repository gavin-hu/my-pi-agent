import { describe, expect, test } from "bun:test";
import { gitArgv } from "./tool.ts";

describe("git push branch guard", () => {
	test("refuses main and every fully qualified spelling of it", () => {
		for (const ref of ["main", "refs/heads/main", "heads/main"]) {
			expect(() => gitArgv({ action: "push", ref }), ref).toThrow("refuses `main`");
		}
	});

	test("refuses a refspec where a branch name is required", () => {
		expect(() => gitArgv({ action: "push", ref: "feature:main" })).toThrow("not a refspec");
	});

	test("pushes a named branch", () => {
		expect(gitArgv({ action: "push", ref: "feature/x" })).toEqual(["push", "origin", "feature/x:feature/x"]);
	});
});
