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
import {
	COMMANDS,
	contractText,
	environmentLine,
	hintFor,
	installLine,
	MAX_TOOL_HINTS,
	READ_TOOLS,
	readTools,
	REFUSED_LINE,
} from "./register.ts";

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

	test("represents every refused family, so the contract is not narrower than the gate", () => {
		for (const cue of ["-c", "sed -i", "redirect", "curl|sh", "npx", "wrappers", "find /"]) {
			expect(REFUSED_LINE.includes(cue), cue).toBe(true);
		}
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

	test("every verb is one line, because it is read in a refusal", () => {
		expect(COMMANDS.filter((row) => row.verb.includes("\n"))).toEqual([]);
	});
});

describe("the tools a refusal may name", () => {
	const names = (available: readonly string[]) => readTools(available).map((row) => row.tool);

	test("keeps table order, whatever order the session lists its tools in", () => {
		expect(names(["grep", "read", "find"])).toEqual(["read", "grep", "find"]);
	});

	test("drops every row the session does not offer", () => {
		expect(names(["read"])).toEqual(["read"]);
		expect(names(["bash", "edit", "write"])).toEqual([]);
	});

	test("answers at most MAX_TOOL_HINTS, so the line stays one row", () => {
		const all = READ_TOOLS.map((row) => row.tool);
		expect(names(all).length).toBe(MAX_TOOL_HINTS);
		expect(names(all)).toEqual(all.slice(0, MAX_TOOL_HINTS));
	});

	test("gives every row a phrase, because a row with none prints a bare name", () => {
		expect(READ_TOOLS.filter((row) => row.phrase.trim() === "" || row.tool.trim() === "")).toEqual([]);
	});

	test("names no tool twice", () => {
		const tools = READ_TOOLS.map((row) => row.tool);
		expect(new Set(tools).size).toBe(tools.length);
	});

	test("holds a tool and a verb, never a keyword a command could match", () => {
		// #1611's dictionary matched words in the refused command; a row here is a tool name, which the
		// filter checks against the session's set and the command's text can never reach.
		for (const row of READ_TOOLS) expect(row.phrase.startsWith("to ")).toBe(true);
	});
});

describe("the install line a refusal carries", () => {
	test("is found for the program the command was about", () => {
		const row = hintFor("python3 -c 'resize(\"a.png\", 10, 10)'");
		expect(row?.name).toBe("magick");
		expect(row === undefined ? undefined : installLine(row, "darwin")).toBe("brew install imagemagick");
	});

	test("finds each row this card added by its own subject", () => {
		const rows: readonly (readonly [string, string])[] = [
			["python3 -c 'rg through the tree'", "rg"],
			["python3 -c 'open a pull request'", "gh"],
			["python3 -c 'query(sqlite, q)'", "sqlite3"],
			["python3 -c 'to_postscript(f)'", "gs"],
			["python3 -c 'run shellcheck(f)'", "shellcheck"],
			["python3 -c 'draw(graphviz, g)'", "dot"],
		];
		for (const [command, name] of rows) expect(hintFor(command)?.name).toBe(name);
	});

	test("is the only answer the register gives, so a tool subject finds nothing", () => {
		// A document is `read_doc`'s job, and this register no longer knows the name: the session's
		// tools are the harness's to print, and a refusal must not promise one it may not have.
		expect(hintFor("python3 -c 'print(open(\"report.pdf\").read())'")).toBeUndefined();
	});

	test("finds nothing in a program that is about nothing in the table", () => {
		expect(hintFor("python3 -c 'print(1 + 1)'")).toBeUndefined();
	});

	test("does not read ordinary prose as a subject word", () => {
		for (const word of ["lint", "search", "convert", "database", "issue", "diagram", "resize", "transcode"]) {
			expect(hintFor(`python3 -c 'print("${word}")'`), word).toBeUndefined();
		}
	});

	test("matches a word, not a word's inside", () => {
		expect(hintFor("python3 -c 'import pdfium'")).toBeUndefined();
	});
});
