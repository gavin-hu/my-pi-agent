/**
 * The shared shell grammar: one reading of a command line for every consumer, including the
 * wrapper vocabulary the worktree guard relies on.
 */

import { describe, expect, test } from "bun:test";
import {
	bare,
	commandWords,
	isAssignment,
	redirectionTargets,
	SHELL_WRAPPERS,
	splitSegments,
	splitShellSegments,
	stripHeredocs,
	tokenizeShell,
	unwrapShellCommand,
	wordsOf,
} from "./shell.ts";

describe("shell words and escapes", () => {
	test("tokenizes quotes, escapes and quoted leads", () => {
		expect(tokenizeShell("sudo 'a b' c\\ d")).toEqual([
			{ text: "sudo", leadingQuoted: false },
			{ text: "a b", leadingQuoted: true },
			{ text: "c d", leadingQuoted: false },
		]);
		expect(wordsOf('-c "a b" plain')).toEqual(["-c", "a b", "plain"]);
		expect(isAssignment("FOO=1")).toBe(true);
		expect(isAssignment("--flag=1")).toBe(false);
	});

	test("reads quoted redirection targets", () => {
		expect(redirectionTargets("cmd >'out file' >plain")).toEqual([
			{ target: "out file", write: true },
			{ target: "plain", write: true },
		]);
	});
});

describe("segments and heredocs", () => {
	test("splits operators and records the operator that closed each segment", () => {
		expect(splitShellSegments("a | b && c || d; e")).toEqual([
			{ text: "a", after: "|" },
			{ text: "b", after: "&&" },
			{ text: "c", after: "||" },
			{ text: "d", after: ";" },
			{ text: "e", after: "" },
		]);
		expect(splitSegments('echo "a | b" & c')).toEqual(['echo "a | b"', "c"]);
	});

	test("keeps escaped separators and redirection ampersands in their segment", () => {
		expect(splitSegments("echo a\\;b >out 2>&1")).toEqual(["echo a\\;b >out 2>&1"]);
	});

	test("strips heredoc bodies before a command is read", () => {
		expect(stripHeredocs("cat <<EOF\npython3 -c 1\nEOF\necho ok")).toBe("cat <<EOF\necho ok");
		expect(stripHeredocs("cat <<-EOF\n  sh\n  EOF")).toBe("cat <<-EOF");
	});

	test("does not treat quoted or commented << markers as heredocs", () => {
		expect(stripHeredocs('echo "<<EOF"\nnpx evil')).toBe('echo "<<EOF"\nnpx evil');
		expect(stripHeredocs("echo ok # <<EOF\nnpx evil")).toBe("echo ok # <<EOF\nnpx evil");
		expect(stripHeredocs("cat <<<word\nnpx evil")).toBe("cat <<<word\nnpx evil");
	});

	test("strips multiple heredocs on one line and retains unquoted body substitutions", () => {
		expect(stripHeredocs("cat <<A <<B\none\nA\ntwo\nB\necho ok")).toBe("cat <<A <<B\necho ok");
		expect(stripHeredocs("cat <<EOF\n$(rm -rf /)\nEOF")).toBe("cat <<EOF\nrm -rf /");
		expect(stripHeredocs("cat <<'EOF'\n$(rm -rf /)\nEOF")).toBe("cat <<'EOF'");
		expect(stripHeredocs("cat <<EOF\n$(rm -rf /)")).toBe("cat <<EOF\nrm -rf /");
	});
});

describe("redirections", () => {
	test("reads file targets and skips descriptor duplication and heredocs", () => {
		expect(redirectionTargets("cmd >out 2>&1 <in <<EOF")).toEqual([
			{ target: "out", write: true },
			{ target: "in", write: false },
		]);
		expect(redirectionTargets("cmd >&file")).toEqual([{ target: "file", write: true }]);
		expect(redirectionTargets("cmd <<<word >&2")).toEqual([]);
	});

	test("bare strips paths and Windows executable suffixes", () => {
		expect(bare("/usr/bin/python3")).toBe("python3");
		expect(bare("C:\\Python\\python.exe")).toBe("python");
		expect(bare("python.EXE")).toBe("python");
	});
});

describe("wrapper vocabulary", () => {
	test("recognizes the wrappers the worktree guard reads", () => {
		for (const name of [
			"sudo",
			"doas",
			"env",
			"builtin",
			"stdbuf",
			"caffeinate",
			"time",
			"nice",
			"nohup",
			"command",
			"exec",
		]) {
			expect(SHELL_WRAPPERS.has(name)).toBe(true);
		}
		expect(SHELL_WRAPPERS.has("python3")).toBe(false);
	});
});

describe("command words and wrappers", () => {
	test("strips leading assignments, control keywords and grouping", () => {
		expect(commandWords("FOO=1 BAR=2 git status")).toEqual(["git", "status"]);
		expect(commandWords("if git status")).toEqual(["git", "status"]);
		expect(commandWords("(git status)")).toEqual(["git", "status"]);
		expect(commandWords("{ git status")).toEqual(["git", "status"]);
		expect(commandWords("}")).toEqual([]);
	});

	test("unwraps wrappers and shell bodies", () => {
		expect(unwrapShellCommand("sudo -u root git status")).toBe("git status");
		expect(unwrapShellCommand("env A=1 python -c '1'")).toBe("python -c 1");
		expect(unwrapShellCommand("sh -c 'git status'")).toBe("git status");
		expect(unwrapShellCommand("bash -lc 'node -e 1'")).toBe("node -e 1");
		expect(unwrapShellCommand("eval 'git status'")).toBe("git status");
		expect(unwrapShellCommand("git status")).toBeUndefined();
	});
});
