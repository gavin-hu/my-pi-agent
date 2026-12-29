/**
 * The register's own invariants: the install lines are usable and the contract is a short index
 * naming the policy door, the programs worth installing, and no session tool roster.
 */

import { describe, expect, test } from "bun:test";
import { COMMANDS, contractText, environmentLine, installLine } from "./register.ts";

describe("the environment line", () => {
	test("names the non-git directory as still open to plan and todo", () => {
		const line = environmentLine({ kind: "none" });
		expect(line.startsWith("env      ")).toBe(true);
		expect(line).toContain("plan and todo");
		expect(line).toContain("round");
		expect(line).not.toContain("team");
	});

	test("names the commit an unborn repository owes before worktree or landing", () => {
		expect(environmentLine({ kind: "unborn" })).toContain("commit");
	});

	test("names a missing git and the install door", () => {
		const line = environmentLine({ kind: "no-git" });
		expect(line).toContain("git is not on PATH");
		expect(line).toContain("install git");
	});

	test("tells a linked worktree from the main checkout", () => {
		expect(environmentLine({ kind: "repo" })).toContain("main checkout");
		expect(environmentLine({ kind: "repo", inWorktree: true })).toContain("worktree");
		expect(environmentLine({ kind: "repo", inWorktree: true })).not.toContain("main checkout");
	});
});

describe("the contract", () => {
	const text = contractText();
	const lines = text.split("\n");

	test("opens with the one rule, and stays an index", () => {
		expect(lines[0]).toBe("Capabilities: use a tool before a shell command.");
		expect(lines[1]).toBe("");
		expect(text.length).toBeLessThanOrEqual(1_100);
	});

	test("is the header, the policy row, the installs and the door — and nothing else", () => {
		expect(lines.length).toBe(5);
		for (const label of ["policy", "missing", "escape"]) {
			expect(lines.filter((line) => line.startsWith(label)).length).toBe(1);
		}
	});

	test("names no tool, because the harness prints the session's own tool block", () => {
		expect(lines.some((line) => line.startsWith("tools"))).toBe(false);
	});

	test("names every install line the register carries", () => {
		for (const command of COMMANDS) expect(text.includes(command.name)).toBe(true);
	});

	test("names the profile and explain doors", () => {
		expect(text.includes("/capability profile")).toBe(true);
		expect(text.includes("/capability explain")).toBe(true);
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

	test("every verb is one line, because it is read in a repair", () => {
		expect(COMMANDS.filter((row) => row.verb.includes("\n"))).toEqual([]);
	});
});
