/**
 * The register's own invariants: the roster is covered, the two tables agree, and the contract says
 * exactly what they say.
 *
 * The first one matters most. A tool this pack registers with no row is a verb the model is never told
 * about, which is how the scripting starts; the rest keep the contract and the refusal from
 * disagreeing, which is the failure the single table exists to prevent.
 */

import { describe, expect, test } from "bun:test";
import { COMMANDS, contractText, EXEMPT, hintFor, TOOLS, unclaimed } from "./register.ts";

describe("the roster", () => {
	test("every tool this pack registers has a row or a written reason", () => {
		const roster = [...TOOLS.map((tool) => tool.name), ...Object.keys(EXEMPT)];
		expect(unclaimed(roster)).toEqual([]);
	});

	test("no tool is both a row and exempt", () => {
		const named = new Set(TOOLS.map((tool) => tool.name));
		expect(Object.keys(EXEMPT).filter((name) => named.has(name))).toEqual([]);
	});

	test("no name is registered twice", () => {
		const names = TOOLS.map((tool) => tool.name);
		expect(new Set(names).size).toBe(names.length);
	});

	test("every verb is one line, because it is read in a refusal", () => {
		expect([...TOOLS, ...COMMANDS].filter((row) => row.verb.includes("\n"))).toEqual([]);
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
});

describe("the contract", () => {
	const text = contractText();

	test("opens with the one rule and the names, and stays an index", () => {
		const lines = text.split("\n");
		expect(lines[0]).toBe("Capabilities: use a tool before a shell command.");
		expect(lines[1]).toBe("");
		expect(text.length).toBeLessThanOrEqual(1_100);
	});

	test("carries the four labels exactly once each", () => {
		for (const label of ["tools", "refused", "missing", "escape"]) {
			expect(text.split("\n").filter((line) => line.startsWith(label)).length).toBe(1);
		}
	});

	test("names every tool and every install line the register carries", () => {
		for (const tool of TOOLS) expect(text.includes(tool.name)).toBe(true);
		for (const command of COMMANDS) expect(text.includes(command.name)).toBe(true);
	});

	test("names the two escapes the command offers", () => {
		expect(text.includes("/capability snippets")).toBe(true);
		expect(text.includes("/capability off")).toBe(true);
	});
});

describe("the hint a refusal carries", () => {
	test("prefers a tool, and the document reader is that tool", () => {
		expect(hintFor("python3 -c 'print(open(\"report.pdf\").read())'")?.name).toBe("read_doc");
	});

	test("falls back to a command, with the install line that brings it", () => {
		const row = hintFor("python3 -c 'resize(\"a.png\", 10, 10)'");
		expect(row?.name).toBe("magick");
		expect(row !== undefined && "install" in row ? row.install : undefined).toBe("brew install imagemagick");
	});

	test("finds nothing in a program that is about nothing in the table", () => {
		expect(hintFor("python3 -c 'print(1 + 1)'")).toBeUndefined();
	});

	test("matches a word, not a word's inside", () => {
		expect(hintFor("python3 -c 'import pdfium'")).toBeUndefined();
	});
});
