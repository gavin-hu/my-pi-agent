/**
 * The git tool's argv builder: every verb's exact argument list, and the paths and revisions it
 * refuses before any process runs.
 */

import { describe, expect, test } from "bun:test";
import { gitArgv } from "./tool.ts";

describe("git write path guards", () => {
	test("accepts explicit paths and folds ./ spellings", () => {
		expect(gitArgv({ action: "commit", message: "msg", paths: ["./src/a.ts", "docs/b.md"] })).toEqual([
			"commit",
			"-m",
			"msg",
			"--",
			"src/a.ts",
			"docs/b.md",
		]);
	});

	test("refuses whole-tree and escaping paths", () => {
		for (const path of [".", "./", ".//", "", "..", "../a", "a/../b"]) {
			expect(() => gitArgv({ action: "commit", message: "msg", paths: [path] }), path).toThrow(
				"needs explicit paths inside the repository",
			);
		}
	});

	test("refuses pathspec magic and wildcards", () => {
		for (const path of [":(top)", ":/", "**", "src/*.ts", "src/a?.ts", "src/a[0].ts"]) {
			expect(() => gitArgv({ action: "commit", message: "msg", paths: [path] }), path).toThrow(
				"needs literal paths",
			);
		}
	});

	test("refuses an empty paths list", () => {
		expect(() => gitArgv({ action: "commit", message: "msg", paths: [] })).toThrow("needs the `paths` it writes");
		expect(() => gitArgv({ action: "commit", message: "msg" })).toThrow("needs the `paths` it writes");
	});
});
