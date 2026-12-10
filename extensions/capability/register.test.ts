/**
 * The register's own invariants: the install lines are usable, the contract is an index rather than an
 * inventory, and the hint a refusal carries is the register's.
 *
 * The shape pin is the one that matters now. The contract used to print a roster of the session's
 * tools, and a hand-kept copy of a list the harness owns drifts — it named five tools a session did
 * not have. So the suite holds the copy gone: five lines, three labels, and no `tools` line for one
 * to grow back on.
 */

import { describe, expect, test } from "bun:test";
import { COMMANDS, contractText, hintFor } from "./register.ts";

describe("the contract", () => {
	const text = contractText();
	const lines = text.split("\n");

	test("opens with the one rule, and stays an index", () => {
		expect(lines[0]).toBe("Capabilities: use a tool before a shell command.");
		expect(lines[1]).toBe("");
		expect(text.length).toBeLessThanOrEqual(1_100);
	});

	test("is the header, the refused families, the installs and the door — and nothing else", () => {
		expect(lines.length).toBe(5);
		for (const label of ["refused", "missing", "escape"]) {
			expect(lines.filter((line) => line.startsWith(label)).length).toBe(1);
		}
	});

	test("names no tool, because the harness prints the session's own tool block", () => {
		expect(lines.some((line) => line.startsWith("tools"))).toBe(false);
	});

	test("names every install line the register carries", () => {
		for (const command of COMMANDS) expect(text.includes(command.name)).toBe(true);
	});

	test("names the two escapes the command offers", () => {
		expect(text.includes("/capability snippets")).toBe(true);
		expect(text.includes("/capability off")).toBe(true);
	});
});

describe("the install lines", () => {
	test("each names its command and is a Homebrew line, as the page states it", () => {
		for (const command of COMMANDS) {
			expect(command.install).toBe(`brew install ${command.install.slice("brew install ".length)}`);
			expect(command.install.startsWith("brew install ")).toBe(true);
			expect(command.install.length).toBeGreaterThan(command.name.length);
		}
	});

	test("non-empty, because a command row with no way to install it is a dead end", () => {
		expect(COMMANDS.filter((command) => command.install.trim() === "")).toEqual([]);
	});

	test("no program is listed twice", () => {
		const names = COMMANDS.map((command) => command.name);
		expect(new Set(names).size).toBe(names.length);
	});

	test("every verb is one line, because it is read in a refusal", () => {
		expect(COMMANDS.filter((row) => row.verb.includes("\n"))).toEqual([]);
	});
});

describe("the install line a refusal carries", () => {
	test("is found for the program the command was about", () => {
		const row = hintFor("python3 -c 'resize(\"a.png\", 10, 10)'");
		expect(row?.name).toBe("magick");
		expect(row?.install).toBe("brew install imagemagick");
	});

	test("is the only answer the register gives, so a tool subject finds nothing", () => {
		// A document is `read_doc`'s job, and this register no longer knows the name: the session's
		// tools are the harness's to print, and a refusal must not promise one it may not have.
		expect(hintFor("python3 -c 'print(open(\"report.pdf\").read())'")).toBeUndefined();
	});

	test("finds nothing in a program that is about nothing in the table", () => {
		expect(hintFor("python3 -c 'print(1 + 1)'")).toBeUndefined();
	});

	test("matches a word, not a word's inside", () => {
		expect(hintFor("python3 -c 'import pdfium'")).toBeUndefined();
	});
});
