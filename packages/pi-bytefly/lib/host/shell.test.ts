/**
 * The shared shell grammar: one reading of a command line for every consumer, including the
 * wrapper vocabulary both policy layers rely on.
 */

import { describe, expect, test } from "bun:test";
import {
	bare,
	hasShellEscape,
	isAssignment,
	isShellEscapable,
	nestedShellBodies,
	normalizeShellSegment,
	redirectionTargets,
	SHELL_INTERPRETERS,
	SHELL_WRAPPERS,
	splitSegments,
	splitShellSegments,
	stripHeredocs,
	tokenizeShell,
	unwrapShellCommand,
	wordsOf,
} from "./shell.ts";

describe("shell words and escapes", () => {
	test("identifies the escapable characters and a trailing backslash", () => {
		expect(isShellEscapable(" ")).toBe(true);
		expect(isShellEscapable(";")).toBe(true);
		expect(isShellEscapable("U")).toBe(false);
		expect(hasShellEscape("echo a\\ b")).toBe(true);
		expect(hasShellEscape("C:\\Users\\one")).toBe(false);
		expect(hasShellEscape("echo \\")).toBe(true);
	});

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

	test("reads escapes the same way in assignment normalization and redirection scans", () => {
		expect(normalizeShellSegment("FOO=a\\ b sudo python3 -c 1")).toBe("sudo python3 -c 1");
		expect(redirectionTargets("cmd >'out file' >plain")).toEqual([
			{ target: "out file", write: true },
			{ target: "plain", write: true },
		]);
		expect(nestedShellBodies("echo \\$(not-a-body) $(yes)")).toEqual(["yes"]);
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

	test("finds nested command substitutions", () => {
		expect(nestedShellBodies('echo $(python3 -c 1) `sh -c "x"`')).toEqual(["python3 -c 1", 'sh -c "x"']);
		expect(normalizeShellSegment("FOO=1 sudo python3 -c 1")).toBe("sudo python3 -c 1");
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
	test("recognizes every configured wrapper and unwraps the common forms", () => {
		for (const name of ["sudo", "doas", "env", "builtin", "stdbuf", "caffeinate", "timeout", "xargs", "ssh"]) {
			expect(SHELL_WRAPPERS.has(name) || ["timeout", "xargs", "ssh"].includes(name)).toBe(true);
		}
		expect(unwrapShellCommand("sudo python3 -c 'print(1)'")).toBe("python3 -c print(1)");
		expect(unwrapShellCommand("sudo -u root node -e '1'")).toBe("node -e 1");
		expect(unwrapShellCommand("doas python3 -c 'print(1)'")).toBe("python3 -c print(1)");
		expect(unwrapShellCommand("env A=1 python3 script.py")).toBe("python3 script.py");
		expect(unwrapShellCommand("stdbuf -oL python3 -c 'print(1)'")).toBe("python3 -c print(1)");
		expect(unwrapShellCommand("timeout 5 python3 -c 'print(1)'")).toBe("python3 -c print(1)");
		expect(unwrapShellCommand("sh -c 'python3 -c 1'")).toBe("python3 -c 1");
		expect(unwrapShellCommand("plain python3 -c 'print(1)'")).toBeUndefined();
		expect(SHELL_INTERPRETERS.has("sh")).toBe(true);
	});
});
