/**
 * The repair's edges, and the three results it must leave alone.
 *
 * The phrase it looks for — "command not found" — is ordinary English that any search prints, so the
 * false fixtures here are the point of the suite: a `grep` quoting the phrase, a `set -e` failure, and
 * an exit 127 that names nothing. The last group pins the two promises the person asked for: the
 * shell's own text survives verbatim, and a second pass adds nothing.
 */

import { describe, expect, test } from "bun:test";
import { missingWord, repair } from "./missing.ts";

/** A result as Pi reports it: the shell's output, then its own status line. */
const failed = (output: string, exitCode = 127) => ({
	text: `${output}\n\nCommand exited with code ${exitCode}`,
	isError: true,
	exitCode,
});

describe("a program that was never installed", () => {
	test("names the register's install line", () => {
		const result = repair(failed("bash: ffmpeg: command not found"));
		expect(result?.word).toBe("ffmpeg");
		expect(result?.install).toBe("brew install ffmpeg");
		expect(result?.text).toContain("`brew install ffmpeg`");
		expect(result?.text).toContain("`question`");
	});

	test("asks the person when the register has never heard of it", () => {
		const result = repair(failed("bash: pdftotext: command not found"));
		expect(result?.word).toBe("pdftotext");
		expect(result?.install).toBeUndefined();
		expect(result?.text).toContain("Ask the person for the install line");
	});

	test("reads the order zsh prints it in", () => {
		expect(missingWord("zsh: command not found: magick")).toBe("magick");
	});

	test("reads the sh form, with the number in the middle", () => {
		expect(missingWord("sh: 1: jq: not found")).toBe("jq");
	});

	test("reads env's wording, which is the same failure", () => {
		expect(missingWord("env: pandoc: No such file or directory")).toBe("pandoc");
	});

	test("names a command the register knows by a word rather than by its name", () => {
		expect(repair(failed("bash: 7z: command not found"))?.install).toBe("brew install p7zip");
	});
});

describe("what it must not repair", () => {
	test("a search whose output quotes the phrase", () => {
		const result = repair({
			text: "docs/a.md:12: bash: foo: command not found\n\nCommand exited with code 1",
			isError: true,
			exitCode: 1,
		});
		expect(result).toBeUndefined();
	});

	test("a failing suite, which says nothing about a program", () => {
		expect(repair(failed("2 tests failed\nsrc/a.ts(3,1): error TS2304", 2))).toBeUndefined();
	});

	test("an exit 127 that names no program", () => {
		expect(repair(failed("the script said no", 127))).toBeUndefined();
	});

	test("a successful call", () => {
		expect(repair({ text: "bash: ffmpeg: command not found", isError: false, exitCode: 127 })).toBeUndefined();
	});

	test("a result that already carries the paragraph, so the repair fires once", () => {
		const once = repair(failed("bash: ffmpeg: command not found"));
		expect(once).toBeDefined();
		expect(repair({ text: once?.text ?? "", isError: true, exitCode: 127 })).toBeUndefined();
	});
});

describe("the output it leaves behind", () => {
	test("keeps the shell's own text verbatim, at the front", () => {
		const before = failed("bash: ffmpeg: command not found");
		const after = repair(before)?.text ?? "";
		expect(after.startsWith(before.text)).toBe(true);
		expect(after).toContain("Command exited with code 127");
	});

	test("appends one paragraph, not a second status line", () => {
		const after = repair(failed("bash: ffmpeg: command not found"))?.text ?? "";
		expect(after.split("\n\n").length).toBe(3);
		expect(after.trimEnd().endsWith("do not reimplement it in a script.")).toBe(true);
	});
});
