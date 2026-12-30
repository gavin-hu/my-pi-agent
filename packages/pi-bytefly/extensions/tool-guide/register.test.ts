/**
 * The install register's own invariants: the install lines are usable and the advisory brief names
 * the programs worth installing, the install door, and no session tool roster.
 */

import { describe, expect, test } from "bun:test";
import { COMMANDS, installLine, missingLine } from "./register.ts";

describe("the advisory brief", () => {
	const line = missingLine();

	test("is the one missing row naming the install door", () => {
		expect(line.startsWith("missing  ")).toBe(true);
		expect(line).toContain("`question`");
		expect(line).not.toContain("\n");
	});

	test("names every program the install register carries", () => {
		for (const command of COMMANDS) expect(line.includes(command.name)).toBe(true);
	});

	test("names no tool, because the harness prints the session's own tool block", () => {
		expect(line.startsWith("tools")).toBe(false);
	});
});

describe("the install lines", () => {
	/** Each platform, and the package manager its column must name. */
	const COLUMNS: readonly (readonly [NodeJS.Platform, string])[] = [
		["darwin", "brew install "],
		["linux", "apt install "],
		["win32", "winget install "],
	];

	test("give every program one line per package manager", () => {
		for (const command of COMMANDS) {
			for (const [platform, manager] of COLUMNS) {
				const line = installLine(command, platform);
				expect(line).toBe(command.install[platform as "darwin"]);
				expect(line.startsWith(manager)).toBe(true);
				expect(line.length).toBeGreaterThan(command.name.length);
			}
		}
	});

	test("are three different lines, so a platform never reads another's manager", () => {
		for (const command of COMMANDS) {
			const lines = COLUMNS.map(([platform]) => installLine(command, platform));
			expect(new Set(lines).size).toBe(lines.length);
		}
	});

	test("answer an unlisted platform with the Linux column, never with nothing", () => {
		for (const command of COMMANDS) {
			const line = installLine(command, "freebsd");
			expect(line).toBe(command.install.linux);
			expect(line.startsWith("apt install ")).toBe(true);
		}
	});

	test("keep the six macOS lines the page stated before this card, byte for byte", () => {
		const before: Record<string, string> = {
			magick: "brew install imagemagick",
			ffmpeg: "brew install ffmpeg",
			jq: "brew install jq",
			pandoc: "brew install pandoc",
			"7z": "brew install p7zip",
			tesseract: "brew install tesseract",
		};
		for (const [name, line] of Object.entries(before)) {
			const row = COMMANDS.find((command) => command.name === name);
			expect(row).toBeDefined();
			if (row !== undefined) expect(installLine(row, "darwin")).toBe(line);
		}
	});

	test("non-empty on every column, because a row with no way to install it is a dead end", () => {
		for (const command of COMMANDS) {
			for (const [platform] of COLUMNS) expect(installLine(command, platform).trim()).not.toBe("");
		}
	});

	test("no program is listed twice", () => {
		const names = COMMANDS.map((command) => command.name);
		expect(new Set(names).size).toBe(names.length);
	});

	test("every row is named by its binary and carries only install lines", () => {
		for (const command of COMMANDS) {
			expect(command.name.trim()).toBe(command.name);
			expect(Object.keys(command).sort()).toEqual(["install", "name"]);
		}
	});
});
