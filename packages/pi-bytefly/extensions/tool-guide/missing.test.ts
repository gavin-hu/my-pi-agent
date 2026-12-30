/**
 * The repair's edges, and the results it must leave alone — on the three shells the pack is read in.
 *
 * The phrase it looks for — "command not found", "is not recognized" — is ordinary English that any
 * search prints, so the false fixtures here are the point of the suite: a `grep` quoting the phrase,
 * with and without a `path:line:` prefix, a transcript naming a different program than the one that
 * failed, a `set -e` failure, and an exit 127 that names nothing. The last group pins the two
 * promises the person asked for: the shell's own text survives verbatim, and a second pass adds
 * nothing.
 *
 * The platform cases are the other half this suite now owes: the same failure names `brew`, `apt` or
 * `winget`, and a POSIX shell's 127 is not what cmd's 9009 looks like.
 */

import { describe, expect, test } from "bun:test";
import { missingOf, missingWord, repair } from "./missing.ts";

/** A result as Pi reports it: the shell's output, then its own status line. */
const failed = (output: string, exitCode = 127) => ({
	text: `${output}\n\nCommand exited with code ${exitCode}`,
	isError: true,
	exitCode,
});

describe("a program that was never installed", () => {
	test("names the register's install line for the platform that read it", () => {
		const bash = "bash: ffmpeg: command not found";
		expect(repair(failed(bash), "darwin")?.install).toBe("brew install ffmpeg");
		expect(repair(failed(bash), "linux")?.install).toBe("apt install ffmpeg");
		expect(repair(failed(bash), "win32")?.install).toBe("winget install Gyan.FFmpeg");
	});

	test("names the Linux line on a platform the register has no column for", () => {
		expect(repair(failed("bash: ffmpeg: command not found"), "freebsd")?.install).toBe("apt install ffmpeg");
	});

	test("carries the line it named, and the door, in the paragraph", () => {
		const result = repair(failed("bash: ffmpeg: command not found"), "win32");
		expect(result?.text).toContain("`winget install Gyan.FFmpeg`");
		expect(result?.text).toContain("`question`");
	});

	test("asks the person when the register has never heard of it", () => {
		const result = repair(failed("bash: pdftotext: command not found"), "darwin");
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
		expect(missingWord("fish: Unknown command: magick")).toBe("magick");
		expect(missingWord("fish: Unknown command: 'ffmpeg'")).toBe("ffmpeg");
		const repaired = repair({ text: "fish: Unknown command: jq", isError: true, exitCode: 127 }, "darwin");
		expect(repaired?.install).toBe("brew install jq");
	});

	test("matches the exact program name, not a subject word from the register", () => {
		expect(repair(failed("bash: 7z: command not found"), "darwin")?.install).toBe("brew install p7zip");
	});

	test("asks the person for a subject word that is not a registered program", () => {
		for (const word of ["yq", "zip", "unzip", "tar", "rar", "png", "json"]) {
			const result = repair(failed(`bash: ${word}: command not found`), "darwin");
			expect(result?.install, word).toBeUndefined();
			expect(result?.text, word).toContain("Ask the person for the install line");
		}
	});
});

describe("Windows' two shells", () => {
	const CMD = "'ffmpeg' is not recognized as an internal or external command, operable program or batch file.";
	const PS5 =
		"ffmpeg : The term 'ffmpeg' is not recognized as the name of a cmdlet, function, script file, or operable program.";
	const PS7 =
		"ffmpeg: The term 'ffmpeg' is not recognized as a name of a cmdlet, function, script file, or executable program.";

	test("cmd names the program it could not find", () => {
		expect(missingWord(CMD)).toBe("ffmpeg");
		expect(missingOf(CMD)?.shell).toBe("windows");
	});

	test("PowerShell names it twice, in both of its versions", () => {
		expect(missingWord(PS5)).toBe("ffmpeg");
		expect(missingWord(PS7)).toBe("ffmpeg");
		expect(missingOf(PS7)?.shell).toBe("windows");
	});

	test("repairs a cmd failure under the code cmd exits with, which is not 127", () => {
		expect(repair(failed(CMD, 9009), "win32")?.install).toBe("winget install Gyan.FFmpeg");
	});

	test("repairs a PowerShell failure under the code PowerShell exits with", () => {
		expect(repair(failed(PS7, 1), "win32")?.install).toBe("winget install Gyan.FFmpeg");
	});

	test("leaves a search that quotes the cmd phrase, with a path in front of it", () => {
		const result = repair({ text: `docs/a.md:12: ${CMD}`, isError: true, exitCode: 1 }, "win32");
		expect(result).toBeUndefined();
	});

	test("leaves a search that quotes the PowerShell clause, with a path in front of it", () => {
		const result = repair({ text: `docs/a.md:12: ${PS7}`, isError: true, exitCode: 1 }, "win32");
		expect(result).toBeUndefined();
	});

	test("leaves a transcript whose prefix is not the term, which is what tells the two apart", () => {
		const text = "build : The term 'ffmpeg' is not recognized as the name of a cmdlet";
		expect(missingWord(text)).toBeUndefined();
	});
});

describe("what it must not repair", () => {
	test("a search whose output quotes the phrase", () => {
		const result = repair(
			{ text: "docs/a.md:12: bash: foo: command not found\n\nCommand exited with code 1", isError: true, exitCode: 1 },
			"darwin",
		);
		expect(result).toBeUndefined();
	});

	test("a failing suite, which says nothing about a program", () => {
		expect(repair(failed("2 tests failed\nsrc/a.ts(3,1): error TS2304", 2), "darwin")).toBeUndefined();
	});

	test("an exit 127 that names no program", () => {
		expect(repair(failed("the script said no", 127), "darwin")).toBeUndefined();
	});

	test("a successful call", () => {
		expect(
			repair({ text: "bash: ffmpeg: command not found", isError: false, exitCode: 127 }, "darwin"),
		).toBeUndefined();
	});

	test("a result that already carries the paragraph, so the repair fires once", () => {
		const once = repair(failed("bash: ffmpeg: command not found"), "darwin");
		expect(once).toBeDefined();
		expect(repair({ text: once?.text ?? "", isError: true, exitCode: 127 }, "darwin")).toBeUndefined();
	});
});

describe("the output it leaves behind", () => {
	test("keeps the shell's own text verbatim, at the front", () => {
		const before = failed("bash: ffmpeg: command not found");
		const after = repair(before, "darwin")?.text ?? "";
		expect(after.startsWith(before.text)).toBe(true);
		expect(after).toContain("Command exited with code 127");
	});

	test("appends one paragraph, not a second status line", () => {
		const after = repair(failed("bash: ffmpeg: command not found"), "darwin")?.text ?? "";
		expect(after.split("\n\n").length).toBe(3);
		expect(after.trimEnd().endsWith("do not reimplement it in a script.")).toBe(true);
	});
});
