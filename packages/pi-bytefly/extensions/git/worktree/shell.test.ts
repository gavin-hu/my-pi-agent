/**
 * The shell reader, and the escape shapes the guard now refuses through it.
 *
 * `shell.ts` was 300 lines of three quote walkers with no suite of its own: the guard's cases reach
 * it through whole command strings, so a defect in a walker was invisible until it let something
 * through. This suite pins the walkers, then the five shapes the review found unguarded — a redirect
 * through a symlink, `env -C`, an assignment-prefixed `cd`, a `cd` behind a keyword, and
 * `--config-env=` skipping the `--git-dir` after it.
 */

import { describe, expect, test } from "bun:test";
import { mkdirSync, symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { testConfig } from "../../../../../test/helpers/fixtures/worktree.ts";
import { analyzeBashCommand } from "./guard.ts";
import {
	COMMAND_WRAPPERS,
	expandShellPath,
	hasShellEscape,
	isAssignment,
	isShellEscapable,
	isUnverifiable,
	pathEscapes,
	readShellWord,
	redirectionTargets,
	splitSegments,
	tokenize,
} from "./shell.ts";

describe("isShellEscapable", () => {
	const escapable = [" ", "\t", "\n", "'", '"', "\\", "$", "`", ";", "&", "|", "<", ">", "(", ")", "{", "}", "[", "]"];

	test("is true for the characters a shell escape reaches", () => {
		for (const char of escapable) expect(isShellEscapable(char), JSON.stringify(char)).toBe(true);
	});

	test("is false for a literal, such as the backslash in a Windows path", () => {
		for (const char of ["a", "p", ":", ".", "0", ""]) {
			expect(isShellEscapable(char), JSON.stringify(char)).toBe(false);
		}
	});

	test("carries no regex state between calls", () => {
		// A global regex would advance `lastIndex` and answer the second call from
		// where the first stopped; the alternation below would then be wrong.
		expect(isShellEscapable(" ")).toBe(true);
		expect(isShellEscapable("a")).toBe(false);
		expect(isShellEscapable(" ")).toBe(true);
		expect(isShellEscapable(";")).toBe(true);
	});
});

describe("hasShellEscape", () => {
	test("is false for a command whose backslashes are literals", () => {
		for (const command of ["git status", "git diff -- extensions\\plan", "git log --format='%h\\t%s'", "a\\b"]) {
			expect(hasShellEscape(command), JSON.stringify(command)).toBe(false);
		}
	});

	test("is true for an escape of a metacharacter, a quote, or a trailing backslash", () => {
		const escaped = [
			"git status \\; rm -rf x",
			"git status \\& rm",
			"git status \\| sh",
			"git diff -- C:\\repo\\\\",
			"git status \\",
			"echo \\'quoted\\'",
		];
		for (const command of escaped) expect(hasShellEscape(command), JSON.stringify(command)).toBe(true);
	});
});

describe("the shell reader", () => {
	test("splits a line at its operators, and not inside quotes", () => {
		expect(splitSegments("cd a && ls; echo hi | cat").map((segment) => segment.trim())).toEqual([
			"cd a",
			"ls",
			"echo hi",
			"cat",
		]);
		expect(splitSegments('echo "a;b" && ls')).toHaveLength(2);
		expect(splitSegments("a\nb")).toHaveLength(2);
	});

	test("keeps quotes out of the word, and remembers the word began inside them", () => {
		expect(tokenize('echo "two words" x')).toEqual([
			{ text: "echo", leadingQuoted: false },
			{ text: "two words", leadingQuoted: true },
			{ text: "x", leadingQuoted: false },
		]);
	});

	test("reads one redirection target, and stops where the word does", () => {
		expect(readShellWord("out.txt next", 0)).toEqual({ raw: "out.txt", end: 7 });
		expect(redirectionTargets("cat a > out 2>&1")).toEqual([{ target: "out", write: true }]);
		expect(redirectionTargets("git diff >& f")).toEqual([{ target: "f", write: true }]);
		// A heredoc's operand is a delimiter and a here-string's is a value: neither is a path.
		expect(redirectionTargets("cat <<EOF")).toEqual([]);
		expect(redirectionTargets("cat <<<x")).toEqual([]);
	});

	test("expands a path it can, and reports the one it cannot instead of guessing", () => {
		expect(expandShellPath("~")).toEqual({ path: homedir(), unresolved: false });
		// A `$VAR/` expansion is substituted in place, so the separator it keeps is the literal's; and a
		// host whose environment has no `HOME` — CI's Windows runner sets `USERPROFILE` — is unresolved
		// rather than guessed at, which is the same answer an unknown name gets below.
		const home = process.env.HOME;
		expect(expandShellPath("$HOME/x")).toEqual(
			home === undefined ? { path: "$HOME/x", unresolved: true } : { path: `${home}/x`, unresolved: false },
		);
		expect(expandShellPath("$NO_SUCH_VARIABLE/x").unresolved).toBe(true);
		expect(expandShellPath("$(pwd)/x").unresolved).toBe(true);
	});

	test("names the constructs that hide a command", () => {
		expect(isUnverifiable("sh -c 'cd /main'")).toBe(true);
		expect(isUnverifiable("eval rm -rf x")).toBe(true);
		expect(isUnverifiable("echo $(pwd)")).toBe(true);
		expect(isUnverifiable("echo hi")).toBe(false);
		expect(COMMAND_WRAPPERS.has("env")).toBe(true);
		expect(isAssignment("X=1")).toBe(true);
		expect(isAssignment("x")).toBe(false);
	});
});

describe("the path a command reaches", () => {
	const outside = tempDir("worktree-shell-outside-");
	const root = join(tempDir("worktree-shell-root-"), "wt");
	mkdirSync(root, { recursive: true });
	// A link committed in the repository needs no setup from the session: the string is inside and
	// the write lands outside, which is why the predicate resolves rather than compares.
	symlinkSync(outside, join(root, "link"), "dir");

	test("a path inside stays inside, including one that does not exist yet", () => {
		expect(pathEscapes(root, "sub/f.txt")).toBe(false);
		expect(pathEscapes(root, ".")).toBe(false);
	});

	test("a path outside, or through a symlink that leaves, escapes", () => {
		expect(pathEscapes(root, "../x")).toBe(true);
		expect(pathEscapes(root, outside)).toBe(true);
		expect(pathEscapes(root, "link/f.txt")).toBe(true);
		expect(pathEscapes(root, "$NO_SUCH_VARIABLE/f")).toBe(true);
	});
});

describe("the guard reads the command it refuses", () => {
	const outside = tempDir("worktree-guard-outside-");
	const root = join(tempDir("worktree-guard-root-"), "wt");
	mkdirSync(root, { recursive: true });
	symlinkSync(outside, join(root, "link"), "dir");
	const config = testConfig();
	const blocked = (command: string) => analyzeBashCommand(command, root, config)?.block === true;

	test("a redirect through a symlink that leaves the worktree is refused", () => {
		expect(blocked("echo x > link/f.txt")).toBe(true);
		expect(blocked("echo x > sub/f.txt")).toBe(false);
	});

	test("a wrapper that moves without a cd word is refused", () => {
		expect(blocked(`env -C ${outside} cat f`)).toBe(true);
		expect(blocked(`env --chdir=${outside} cat f`)).toBe(true);
		expect(blocked("env -i cat f")).toBe(false);
	});

	test("a cd behind an assignment or a shell keyword is refused", () => {
		expect(blocked(`X=1 cd ${outside} && cat f`)).toBe(true);
		expect(blocked(`if cd ${outside}; then cat f; fi`)).toBe(true);
	});

	test("a git flag after --config-env= is read, not skipped", () => {
		expect(blocked(`git --config-env=HOME --git-dir=${outside}/.git log`)).toBe(true);
		expect(blocked("git --namespace main log")).toBe(false);
	});

	test("the words of a command are not its command", () => {
		expect(blocked(`echo cd ${outside}`)).toBe(false);
		expect(blocked(`git log -C ${outside}/file`)).toBe(false);
	});
});
