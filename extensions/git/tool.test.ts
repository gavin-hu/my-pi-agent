/**
 * The `git` tool's own contract: the argv each verb builds, and the text a run returns.
 *
 * The tool is the one surface this package has that runs a program on a model's say-so, so the
 * assertions here are about the *tokens*: a diff verb is forced off the repository's own programs and
 * colour, a path goes after `--`, an option-shaped revision is refused before git sees it, and the
 * output is capped. Nothing here shells out — `pi.exec` is the fake's recording stub.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import { GIT_TOOL } from "../../lib/host/tool-names.ts";
import type { GitResult } from "../../lib/git/runner.ts";
import { createFakePi } from "../../test/helpers/fakes.ts";
import { fakeCtx } from "../../test/helpers/context.ts";
import { resultText } from "../../test/helpers/tools.ts";
import { formatGitResult, gitArgv, MAX_GIT_OUTPUT, registerGitTool, type GitArgs } from "./tool.ts";

/** One argv build, by verb and its fields. */
function argv(args: Partial<GitArgs> & Pick<GitArgs, "action">): string[] {
	return gitArgv(args as GitArgs);
}

/** A `git` result as the host hands one back. */
function run(stdout = "", stderr = "", code = 0): GitResult {
	return { stdout, stderr, code };
}

/** The three flags every diff-running verb carries, so a repository's config cannot run a program. */
const FORCED = ["--no-textconv", "--no-ext-diff", "--no-color"];

describe("gitArgv", () => {
	test("show defaults to HEAD and takes a path after --", () => {
		expect(argv({ action: "show" })).toEqual(["show", ...FORCED, "HEAD"]);
		expect(argv({ action: "show", ref: "abc123", path: "src/a.ts" })).toEqual([
			"show",
			...FORCED,
			"abc123",
			"--",
			"src/a.ts",
		]);
		expect(argv({ action: "show", stat: true })).toEqual(["show", ...FORCED, "--stat", "HEAD"]);
	});

	test("log is one line per commit, with a clamped limit", () => {
		expect(argv({ action: "log" })).toEqual(["log", "--oneline", ...FORCED, "-n20", "HEAD"]);
		expect(argv({ action: "log", limit: 3, ref: "main", path: "lib/" })).toEqual([
			"log",
			"--oneline",
			...FORCED,
			"-n3",
			"main",
			"--",
			"lib/",
		]);
		expect(argv({ action: "log", limit: 10_000 })).toContain("-n200");
		expect(argv({ action: "log", limit: 0 })).toContain("-n1");
		expect(argv({ action: "log", limit: 2.4 })).toContain("-n2");
	});

	test("diff takes the index, a revision, and a path", () => {
		expect(argv({ action: "diff" })).toEqual(["diff", ...FORCED]);
		expect(argv({ action: "diff", staged: true, stat: true, ref: "HEAD~1", path: "a" })).toEqual([
			"diff",
			...FORCED,
			"--cached",
			"--stat",
			"HEAD~1",
			"--",
			"a",
		]);
	});

	test("blame needs a path, and takes the revision before --", () => {
		expect(argv({ action: "blame", path: "src/a.ts" })).toEqual(["blame", "HEAD", "--", "src/a.ts"]);
		expect(argv({ action: "blame", ref: "HEAD~2", path: "src/a.ts" })).toEqual([
			"blame",
			"HEAD~2",
			"--",
			"src/a.ts",
		]);
		expect(() => argv({ action: "blame" })).toThrow("`git blame` needs a path.");
	});

	test("status, ls-tree, and describe", () => {
		expect(argv({ action: "status" })).toEqual(["status", "--short", "--branch"]);
		expect(argv({ action: "status", path: "src" })).toEqual(["status", "--short", "--branch", "--", "src"]);
		expect(argv({ action: "ls-tree", recursive: true, ref: "HEAD" })).toEqual(["ls-tree", "-r", "HEAD"]);
		expect(argv({ action: "describe", tags: true, always: true })).toEqual([
			"describe",
			"--tags",
			"--always",
			"HEAD",
		]);
	});

	test("cat-file, rev-parse, merge-base", () => {
		expect(argv({ action: "cat-file", ref: "HEAD:README.md" })).toEqual(["cat-file", "-p", "HEAD:README.md"]);
		expect(argv({ action: "cat-file", print: "type", ref: "HEAD" })).toEqual(["cat-file", "-t", "HEAD"]);
		expect(argv({ action: "cat-file", print: "size", ref: "HEAD" })).toEqual(["cat-file", "-s", "HEAD"]);
		expect(argv({ action: "rev-parse", short: true, ref: "main" })).toEqual([
			"rev-parse",
			"--verify",
			"--short",
			"main",
		]);
		expect(argv({ action: "merge-base", ref: "main", other: "worktree-x" })).toEqual([
			"merge-base",
			"main",
			"worktree-x",
		]);
	});

	test("a revision that could be an option is refused before git sees it", () => {
		expect(() => argv({ action: "show", ref: "--upload-pack=touch /tmp/x" })).toThrow(
			'`git show` needs a revision that does not start with "-".',
		);
		expect(() => argv({ action: "log", ref: "" })).toThrow("`git log` needs a revision");
		expect(() => argv({ action: "cat-file" })).toThrow("`git cat-file` needs a revision");
		expect(() => argv({ action: "merge-base", ref: "main" })).toThrow("`git merge-base` needs a revision");
	});
});

describe("formatGitResult", () => {
	test("prints the command and the trimmed output", () => {
		expect(formatGitResult(["status"], run(" M a.ts\n\n"))).toEqual({
			text: " M a.ts",
			isError: false,
		});
	});

	test("an empty success says so rather than returning an empty block", () => {
		expect(formatGitResult(["log"], run("")).text).toBe("$ git log\n(no output)");
	});

	test("a failure prefers stderr, then stdout, then the exit code", () => {
		expect(formatGitResult(["show", "nope"], run("", "fatal: bad revision\n", 128))).toEqual({
			text: "$ git show nope\nfatal: bad revision",
			isError: true,
		});
		expect(formatGitResult(["show", "nope"], run("its own words", "", 1)).text).toBe(
			"$ git show nope\nits own words",
		);
		expect(formatGitResult(["show"], run("", "", 7)).text).toBe("$ git show\ngit exited with code 7");
	});

	test("caps the output and marks where it was cut", () => {
		const long = formatGitResult(["log"], run("x".repeat(MAX_GIT_OUTPUT + 5)));
		expect(long.text.endsWith("… output truncated")).toBe(true);
		expect(long.text.length).toBe(MAX_GIT_OUTPUT + "\n… output truncated".length);
		expect(formatGitResult(["log"], run("x".repeat(MAX_GIT_OUTPUT))).text.length).toBe(MAX_GIT_OUTPUT);
	});
});

describe("the tool", () => {
	/** Register the tool over a recording `exec`, and answer with the tool it registered. */
	function install(result: GitResult = run()) {
		const calls: Array<{ command: string; argv: string[]; options: unknown }> = [];
		const { pi, tools } = createFakePi({
			exec: async (command: string, args: string[], options: unknown) => {
				calls.push({ command, argv: args, options });
				return result;
			},
		});
		registerGitTool(pi);
		const tool = tools.get(GIT_TOOL);
		if (tool === undefined) throw new Error("the git tool was not registered");
		const ctx = fakeCtx({ mode: "print" }).ctx as unknown as ExtensionToolContext;
		const call = (params: Record<string, unknown>) =>
			tool.execute("call-1", params, undefined, undefined, ctx) as Promise<{
				content: Array<{ type: string; text: string }>;
				details?: unknown;
				isError?: boolean;
			}>;
		return { calls, call };
	}

	test("runs git with the built argv and reports the details", async () => {
		const { calls, call } = install(run("abc\n"));
		const result = await call({ action: "rev-parse", ref: "HEAD" });
		expect(calls).toHaveLength(1);
		expect(calls[0]?.command).toBe("git");
		expect(calls[0]?.argv).toEqual(["rev-parse", "--verify", "HEAD"]);
		expect(resultText(result as never)).toBe("abc");
		expect(result.details).toEqual({ action: "rev-parse", argv: ["rev-parse", "--verify", "HEAD"], exitCode: 0 });
		expect(result.isError).toBeUndefined();
	});

	test("a refused argument is an error result and runs nothing", async () => {
		const { calls, call } = install(run("nope\n"));
		const result = await call({ action: "blame" });
		expect(calls).toHaveLength(0);
		expect(result.isError).toBe(true);
		expect(resultText(result as never)).toBe("`git blame` needs a path.");
	});

	test("a non-zero exit is flagged for the model", async () => {
		const { call } = install(run("", "fatal: not a git repository\n", 128));
		const result = await call({ action: "status" });
		expect(result.isError).toBe(true);
		expect(resultText(result as never)).toContain("fatal: not a git repository");
	});
});
