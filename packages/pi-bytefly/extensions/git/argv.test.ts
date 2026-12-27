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

describe("git add", () => {
	test("stages explicit paths after --", () => {
		expect(gitArgv({ action: "add", paths: ["src/new.ts", "docs/b.md"] })).toEqual([
			"add",
			"--",
			"src/new.ts",
			"docs/b.md",
		]);
	});

	test("refuses whole-tree and pattern paths, and an empty list", () => {
		expect(() => gitArgv({ action: "add", paths: ["./"] })).toThrow("needs explicit paths");
		expect(() => gitArgv({ action: "add", paths: ["**"] })).toThrow("needs literal paths");
		expect(() => gitArgv({ action: "add" })).toThrow("needs the `paths` it writes");
	});
});

describe("git restore", () => {
	test("restores the working tree from the index when no ref is named", () => {
		expect(gitArgv({ action: "restore", paths: ["a.ts"] })).toEqual(["restore", "--", "a.ts"]);
	});

	test("unstages with staged and no ref", () => {
		expect(gitArgv({ action: "restore", paths: ["a.ts"], staged: true })).toEqual([
			"restore",
			"--staged",
			"--",
			"a.ts",
		]);
	});

	test("names the source tree when a ref is given", () => {
		expect(gitArgv({ action: "restore", paths: ["a.ts"], ref: "HEAD" })).toEqual([
			"restore",
			"--source",
			"HEAD",
			"--",
			"a.ts",
		]);
		expect(gitArgv({ action: "restore", paths: ["a.ts"], ref: "HEAD", staged: true })).toEqual([
			"restore",
			"--staged",
			"--source",
			"HEAD",
			"--",
			"a.ts",
		]);
	});

	test("guards restore paths too", () => {
		expect(() => gitArgv({ action: "restore", paths: ["./"] })).toThrow("needs explicit paths");
		expect(() => gitArgv({ action: "restore", paths: ["**"] })).toThrow("needs literal paths");
	});
});

describe("required revisions", () => {
	test("names the missing revision differently from a leading dash", () => {
		expect(() => gitArgv({ action: "switch" })).toThrow(
			"needs a revision (a commit, tag, branch or remote ref)",
		);
		expect(() => gitArgv({ action: "switch", ref: "-x" })).toThrow('needs a revision that does not start with "-"');
	});
});
