/**
 * Drift guard for the slow failures the shared-helper gate cannot see.
 *
 * `test/shared-helpers.test.ts` answers "is this helper written twice". These two
 * answer the slower failures around it:
 *
 * - the entry README's catalog growing back into a manual, one long table cell
 *   at a time, which is how a reader stops scanning it and the page starts
 *   restating the extension pages beside it;
 * - `CONTRIBUTING.md` growing the same way, one owned list at a time, which is how
 *   the workflow at the top stops being read.
 *
 * All are ratchets: the index is compared against the tree, and the word budgets
 * only ever fall. A duplicate body is not repeated here; that gate owns it.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { posixPath } from "./helpers/files.ts";
import { RESERVED_PATHS, type StorageHome } from "../lib/kernel/core/storage.ts";
import { dirsOf, extensionsDir } from "./helpers/scan.ts";

// `join` resolves the `..` on every platform, including Windows, where the
// backslashed absolute path is one long name to `posix.join`.
const repo = posixPath(join(import.meta.dir, ".."));

/**
 * A path relative to `root`, in posix form, so a failure names the same file on
 * every OS. Slicing a native Windows path and normalising it is the whole
 * platform story, so it is a named function the test below can hold to it.
 */
function relativeTo(root: string, file: string): string {
	return posixPath(file.slice(root.length + 1));
}

test("the repo root it measures from is resolved and posix", () => {
	// A `..` left in place shifts every slice by one segment, which passes on macOS
	// and Linux and fails on Windows; the backslash check is the same trap.
	expect(repo).not.toContain("..");
	expect(repo).not.toContain("\\");
});

test("a native Windows path slices to the same posix module name", () => {
	expect(relativeTo("D:/a/my-pi-agent", "D:\\a\\my-pi-agent\\lib\\format.ts")).toBe("lib/format.ts");
	expect(relativeTo("/Users/gavin/my-pi-agent", "/Users/gavin/my-pi-agent/lib/format.ts")).toBe("lib/format.ts");
});

/**
 * The body rows of every table between `## What you get` and the next `## `, and
 * how many words each one holds. A separator row is punctuation, not a row.
 */
function catalogRows(markdown: string): string[] {
	const lines = markdown.split("\n");
	const start = lines.findIndex((line) => line.trim() === "## What you get");
	if (start < 0) return [];
	const end = lines.findIndex((line, index) => index > start && line.startsWith("## "));
	return lines
		.slice(start, end < 0 ? undefined : end)
		.map((line) => line.trim())
		.filter((line) => line.startsWith("|") && !/^[\s|:-]+$/.test(line));
}

/** The words in one Markdown line, by the same split every budget here uses. */
function words(line: string): number {
	return line.split(/\s+/).filter(Boolean).length;
}

/**
 * A whole document's words, summed line by line through {@link words}: the doc ceilings
 * hold a file rather than a row, and a second split beside this one is how two counts
 * start to disagree.
 */
function documentWords(markdown: string): number {
	return markdown.split("\n").reduce((sum, line) => sum + words(line), 0);
}

describe("the entry README catalog", () => {
	/**
	 * The catalog is what a reader scans to pick an extension: a name, its commands,
	 * and one line about what it buys. `board`'s row reached 207 words once, holding
	 * a copy of `docs/extensions/board.md` in a table cell — this is the ratchet that
	 * keeps that copy from coming back. Both ceilings may only fall; lower each one
	 * when the page shrinks.
	 *
	 * Only the English README is measured. CJK words are not whitespace separated, so
	 * a word count over the mirror would be a number about nothing; the mirror's row
	 * count is held by `docs-parity.test.ts` and its length by review.
	 */
	const CATALOG_WORDS = 565;
	const ROW_WORDS = 35;

	const rows = catalogRows(readFileSync(join(repo, "README.md"), "utf-8"));

	test("measures the catalog, so a section renamed out from under it fails here", () => {
		expect(rows.length, "no table rows under `## What you get`").toBeGreaterThan(0);
	});

	test("keeps the catalog inside its word budget", () => {
		const total = rows.reduce((sum, row) => sum + words(row), 0);
		expect(total, "move the detail onto the extension's page and link it").toBeLessThanOrEqual(CATALOG_WORDS);
	});

	test("keeps every catalog row to one line", () => {
		const longest = rows.reduce((widest, row) => (words(row) > words(widest) ? row : widest), "");
		expect(words(longest), `the longest row: ${longest.slice(0, 60)}`).toBeLessThanOrEqual(ROW_WORDS);
	});
});

describe("the contributor guide", () => {
	/**
	 * `CONTRIBUTING.md` is the workflow's one owner, so it grows one more caveat per gate,
	 * until the flow at the top is a wall nobody reads. The ceiling may only fall — a trim
	 * lowers this number in the same commit.
	 *
	 * Raised once, for the staging rule (#1084): a file-mutating edit and the `git add` that stages
	 * it are never issued in one parallel tool block. The rule is 46 words because the accident it
	 * prevents deletes a file the checkout still holds, and its detail lives in the troubleshooting
	 * row this paragraph links rather than here.
	 */
	const CEILING = 2330;

	test("CONTRIBUTING.md holds its word ceiling", () => {
		const source = readFileSync(join(repo, "CONTRIBUTING.md"), "utf-8");
		expect(documentWords(source), "move the detail into a guide and link it, then lower this ceiling").toBe(CEILING);
	});
});

/** One Markdown table, read by its header row so a column added to either is a loud failure. */
interface DocTable {
	headers: string[];
	rows: string[][];
}

/** A table row as cells: the pipes are the separators and the padding is not content. */
function cells(line: string): string[] {
	return line
		.trim()
		.replace(/^\|/, "")
		.replace(/\|$/, "")
		.split("|")
		.map((cell) => cell.trim());
}

/** The one table in `markdown` whose header row is exactly `headers`. */
function tableWith(markdown: string, headers: readonly string[]): DocTable | undefined {
	const lines = markdown.split("\n");
	for (let index = 0; index < lines.length; index += 1) {
		const line = lines[index]?.trim() ?? "";
		if (!line.startsWith("|")) continue;
		const head = cells(line);
		if (head.length !== headers.length || head.some((cell, at) => cell !== headers[at])) continue;
		const rows: string[][] = [];
		// The separator row is punctuation; the body runs until the table ends.
		for (let next = index + 2; next < lines.length && (lines[next] ?? "").trim().startsWith("|"); next += 1) {
			rows.push(cells(lines[next] ?? ""));
		}
		return { headers: head, rows };
	}
	return undefined;
}

/** The name a table row opens with: the code span in its first cell. */
function nameOf(cell: string): string {
	return /^`([^`]+)`$/.exec(cell)?.[1] ?? cell;
}

/** The extension names a cell mentions, which is how a `Written by` cell is read. */
function extensionsIn(cell: string, known: ReadonlySet<string>): string[] {
	return [...cell.matchAll(/`([^`]+)`/g)]
		.map((match) => match[1] ?? "")
		.filter((text) => known.has(text))
		.sort();
}

/** A mode as a table spells it: `0700`, `0600`, or `—` for a path this package does not create. */
function modeCell(mode: number | undefined): string {
	return mode === undefined ? "—" : mode.toString(8).padStart(4, "0");
}

/**
 * What one table says that the registry does not, and the reverse.
 *
 * Kept apart from the docs case so the writer half can be held with a table that is wrong on
 * purpose: the real doc is right now, and a check that only ever sees a right table proves nothing.
 */
function registryDrift(table: DocTable, home: StorageHome, known: ReadonlySet<string>): string[] {
	const problems: string[] = [];
	const reserved = RESERVED_PATHS.filter((entry) => entry.home === home);
	const seen = new Set<string>();
	for (const row of table.rows) {
		const name = nameOf(row[0] ?? "");
		const entry = reserved.find((candidate) => candidate.name === name);
		if (entry === undefined) {
			problems.push(
				`${home}: \`${name}\` is documented and no code reserves it; add it to RESERVED_PATHS or drop the row`,
			);
			continue;
		}
		seen.add(name);
		const claimed = extensionsIn(row[2] ?? "", known).join(", ") || "nobody this package ships";
		const writes = [...entry.written].sort().join(", ") || "nobody this package ships";
		if (claimed !== writes) problems.push(`${home}: \`${name}\` is written by ${writes} and the row says ${claimed}`);
		const at = table.headers.indexOf("Mode");
		if (at >= 0) {
			const spelled = (row[at] ?? "").replaceAll("`", "");
			const wanted = modeCell(entry.mode);
			if (spelled !== wanted) problems.push(`${home}: \`${name}\` is created ${wanted} and the row says ${spelled}`);
		}
	}
	for (const entry of reserved) {
		// Pi's own names are documented in prose, not in a table this package keeps: the reverse
		// check is about the names a reader of OUR docs would take for ours.
		if (entry.owner === "pi" || seen.has(entry.name)) continue;
		problems.push(`${home}: \`${entry.name}\` is reserved and no row in the table names it`);
	}
	return problems;
}

describe("the reserved paths and the docs", () => {
	const source = readFileSync(join(repo, "docs", "configuration.md"), "utf-8");
	const known = new Set(dirsOf(extensionsDir));

	test("the project `.pi` table names every path either side writes", () => {
		const table = tableWith(source, ["Path", "Holds", "Written by", "Safe to delete"]);
		expect(table).toBeDefined();
		expect(registryDrift(table as DocTable, "project", known)).toEqual([]);
	});

	test("the agent-directory table names every store, its writer, and its mode", () => {
		const table = tableWith(source, ["Path", "Holds", "Written by", "Mode"]);
		expect(table).toBeDefined();
		expect(registryDrift(table as DocTable, "agent", known)).toEqual([]);
	});

	test("a row naming an extension the code does not have fails, not only a missing row", () => {
		// The defect this replaced: `.pi/agents` said `subagent` wrote it, while the subagent only
		// reads a trusted directory. A table that only checked "is every reserved name documented"
		// would have passed that row for the three years it was wrong.
		const wrong: DocTable = {
			headers: ["Path", "Holds", "Written by", "Mode"],
			rows: [["`agents/`", "agent definitions", "[`subagent`](./extensions/subagent.md)", "—"]],
		};
		expect(registryDrift(wrong, "agent", known)).toContain(
			"agent: `agents/` is written by nobody this package ships and the row says subagent",
		);
	});

	test("a documented name the code reserves nothing for fails", () => {
		const invented: DocTable = {
			headers: ["Path", "Holds", "Written by", "Mode"],
			rows: [
				["`board/`", "", "`board`", "0700"],
				["`theatre/`", "", "you", "—"],
			],
		};
		expect(registryDrift(invented, "agent", known)).toContain(
			"agent: `theatre/` is documented and no code reserves it; add it to RESERVED_PATHS or drop the row",
		);
	});
});
