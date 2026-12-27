/**
 * The git tool's argv builder: every verb's exact argument list, and the paths and revisions it
 * refuses before any process runs.
 */

import { describe, expect, test } from "bun:test";
import { gitArgv, type GitArgs } from "./tool.ts";

const DIFF_FLAGS = ["--no-textconv", "--no-ext-diff", "--no-color"];

describe("git read verbs", () => {
	test("show", () => {
		expect(gitArgv({ action: "show" })).toEqual(["show", ...DIFF_FLAGS, "HEAD"]);
		expect(gitArgv({ action: "show", ref: "v1.0", stat: true, path: "a.ts" })).toEqual([
			"show",
			...DIFF_FLAGS,
			"--stat",
			"v1.0",
			"--",
			"a.ts",
		]);
	});

	test("log", () => {
		expect(gitArgv({ action: "log" })).toEqual(["log", "--oneline", ...DIFF_FLAGS, "-n20", "HEAD"]);
		expect(gitArgv({ action: "log", ref: "main", limit: 5, stat: true, path: "src" })).toEqual([
			"log",
			"--oneline",
			...DIFF_FLAGS,
			"-n5",
			"--stat",
			"main",
			"--",
			"src",
		]);
		expect(gitArgv({ action: "log", limit: 500 })).toContain("-n200");
		expect(gitArgv({ action: "log", limit: 0 })).toContain("-n1");
	});

	test("diff", () => {
		expect(gitArgv({ action: "diff" })).toEqual(["diff", ...DIFF_FLAGS]);
		expect(gitArgv({ action: "diff", ref: "HEAD~1", staged: true, stat: true, path: "a.ts" })).toEqual([
			"diff",
			...DIFF_FLAGS,
			"--cached",
			"--stat",
			"HEAD~1",
			"--",
			"a.ts",
		]);
	});

	test("blame", () => {
		expect(gitArgv({ action: "blame", path: "a.ts" })).toEqual(["blame", "HEAD", "--", "a.ts"]);
		expect(gitArgv({ action: "blame", ref: "main", path: "a.ts" })).toEqual(["blame", "main", "--", "a.ts"]);
		expect(() => gitArgv({ action: "blame" })).toThrow("needs a path");
	});

	test("status", () => {
		expect(gitArgv({ action: "status" })).toEqual(["status", "--short", "--branch"]);
		expect(gitArgv({ action: "status", path: "a.ts" })).toEqual(["status", "--short", "--branch", "--", "a.ts"]);
	});

	test("ls-tree", () => {
		expect(gitArgv({ action: "ls-tree" })).toEqual(["ls-tree", "HEAD"]);
		expect(gitArgv({ action: "ls-tree", ref: "abc", recursive: true, path: "src" })).toEqual([
			"ls-tree",
			"-r",
			"abc",
			"--",
			"src",
		]);
	});

	test("cat-file", () => {
		expect(gitArgv({ action: "cat-file", ref: "HEAD" })).toEqual(["cat-file", "-p", "HEAD"]);
		expect(gitArgv({ action: "cat-file", ref: "HEAD:a.ts", print: "type" })).toEqual(["cat-file", "-t", "HEAD:a.ts"]);
		expect(gitArgv({ action: "cat-file", ref: "HEAD:a.ts", print: "size" })).toEqual(["cat-file", "-s", "HEAD:a.ts"]);
		expect(() => gitArgv({ action: "cat-file" })).toThrow("needs a revision");
	});

	test("rev-parse", () => {
		expect(gitArgv({ action: "rev-parse" })).toEqual(["rev-parse", "--verify", "HEAD"]);
		expect(gitArgv({ action: "rev-parse", ref: "main", short: true })).toEqual([
			"rev-parse",
			"--verify",
			"--short",
			"main",
		]);
	});

	test("merge-base", () => {
		expect(gitArgv({ action: "merge-base", ref: "main", other: "feature" })).toEqual(["merge-base", "main", "feature"]);
		expect(() => gitArgv({ action: "merge-base", ref: "main" })).toThrow("needs a revision");
	});

	test("describe", () => {
		expect(gitArgv({ action: "describe" })).toEqual(["describe", "HEAD"]);
		expect(gitArgv({ action: "describe", ref: "v1", tags: true, always: true })).toEqual([
			"describe",
			"--tags",
			"--always",
			"v1",
		]);
	});
});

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
			expect(() => gitArgv({ action: "commit", message: "msg", paths: [path] }), path).toThrow("needs literal paths");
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

describe("git commit", () => {
	test("builds a message commit over explicit paths", () => {
		expect(gitArgv({ action: "commit", message: " msg ", paths: ["a.ts"] })).toEqual([
			"commit",
			"-m",
			"msg",
			"--",
			"a.ts",
		]);
	});

	test("adds --amend and never puts expected in argv", () => {
		expect(gitArgv({ action: "commit", message: "msg", paths: ["a.ts"], amend: true, expected: "abc1234" })).toEqual([
			"commit",
			"--amend",
			"-m",
			"msg",
			"--",
			"a.ts",
		]);
	});

	test("refuses a missing or blank message", () => {
		expect(() => gitArgv({ action: "commit", paths: ["a.ts"] })).toThrow("needs a `message`");
		expect(() => gitArgv({ action: "commit", message: "   ", paths: ["a.ts"] })).toThrow("needs a `message`");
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

describe("git branch, switch, fetch and push", () => {
	test("switch and branch name their revisions", () => {
		expect(gitArgv({ action: "switch", ref: "feature" })).toEqual(["switch", "feature"]);
		expect(gitArgv({ action: "branch", ref: "feature" })).toEqual(["branch", "feature"]);
		expect(gitArgv({ action: "branch", ref: "feature", other: "main" })).toEqual(["branch", "feature", "main"]);
	});

	test("fetch and push default to origin and honour a named remote", () => {
		expect(gitArgv({ action: "fetch" })).toEqual(["fetch", "--no-tags", "origin"]);
		expect(gitArgv({ action: "fetch", ref: "main" })).toEqual(["fetch", "--no-tags", "origin", "main"]);
		expect(gitArgv({ action: "fetch", ref: "main", remote: "upstream" })).toEqual([
			"fetch",
			"--no-tags",
			"upstream",
			"main",
		]);
		expect(gitArgv({ action: "push", ref: "feature/x" })).toEqual(["push", "origin", "feature/x:feature/x"]);
		expect(gitArgv({ action: "push", ref: "feature/x", remote: "fork" })).toEqual([
			"push",
			"fork",
			"feature/x:feature/x",
		]);
		expect(gitArgv({ action: "push", ref: "feature/x", expected: "abc1234" })).toEqual([
			"push",
			"--force-with-lease=feature/x:abc1234",
			"origin",
			"feature/x:feature/x",
		]);
		expect(gitArgv({ action: "push", ref: "feature/x", remote: "fork", expected: "abc1234" })).toEqual([
			"push",
			"--force-with-lease=feature/x:abc1234",
			"fork",
			"feature/x:feature/x",
		]);
		expect(() => gitArgv({ action: "push", ref: "feature:main" })).toThrow("not a refspec");
		expect(() => gitArgv({ action: "push" })).toThrow("needs a revision");
	});

	test("refuses a remote name that could be an option or a refspec", () => {
		for (const remote of ["", "-x", "--all", "origin:main", "my remote", ".hidden", "bad/", "a//b"]) {
			expect(() => gitArgv({ action: "fetch", remote }), remote).toThrow("needs a remote name");
		}
	});
});

describe("required revisions and unknown verbs", () => {
	test("names the missing revision differently from a leading dash", () => {
		expect(() => gitArgv({ action: "switch" })).toThrow("needs a revision (a commit, tag, branch or remote ref)");
		expect(() => gitArgv({ action: "switch", ref: "-x" })).toThrow('needs a revision that does not start with "-"');
	});

	test("refuses an action outside the table", () => {
		expect(() => gitArgv({ action: "nope" } as unknown as GitArgs)).toThrow('Unknown git verb "nope"');
	});
});
