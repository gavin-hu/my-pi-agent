/**
 * Drift guard for the slow failures the shared-helper rule cannot see.
 *
 * The entry README's catalog growing back into a manual, one long table cell at a time;
 * `CONTRIBUTING.md` growing the same way, one owned list at a time; and the reserved-path tables in
 * `docs/configuration.md` drifting from `RESERVED_PATHS`, in either direction. All are ratchets: the
 * index is compared against the tree and the word budgets only ever fall.
 */

import { RESERVED_PATHS, type StorageHome } from "../storage.ts";
import { drifted, type Row, total } from "../../helpers/ratchet.ts";
import type { Law } from "../law.ts";
import { kindDirs, type Tree, withFiles } from "../tree.ts";

/**
 * The catalog's two ceilings, which may only fall.
 *
 * The catalog ceiling pins the shape it measures: #1768 removed a column and took it 565 → 466, and
 * #1770 re-pinned it 466 → 479 for the `Group` column — sixteen one-word cells against the nineteen
 * words the four merged table headers gave back. Measured, not rounded up: the shelf is the count,
 * so the next added word fails here rather than passing as headroom.
 */
const CATALOG_WORDS = 479;
const ROW_WORDS = 35;

/** The contributor guide's ceiling, which only a trim may lower. */
const CONTRIBUTING_WORDS = 2313;

/** The body rows of every table between `## What you get` and the next `## `, separator rows excepted. */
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

/** A whole document's words, summed line by line: the doc ceiling holds a file, not a row. */
function documentWords(markdown: string): number {
	return markdown.split("\n").reduce((sum, line) => sum + words(line), 0);
}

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
		const line = (lines[index] ?? "").trim();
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

/** The directories directly under a prefix. */
function dirsUnder(tree: Tree, prefix: string): string[] {
	const found = new Set<string>();
	for (const path of tree.paths()) {
		if (!path.startsWith(prefix)) continue;
		const [first, ...rest] = path.slice(prefix.length).split("/");
		if (first !== undefined && first !== "" && rest.length > 0) found.add(first);
	}
	return [...found].sort();
}

/**
 * What one table says that the registry does not, and the reverse.
 *
 * Pure over a table so the writer half can be held with a table that is wrong on purpose: the real
 * doc is right today, and a check that only ever sees a right table proves nothing.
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
		// Pi's own names are documented in prose, not in a table this package keeps.
		if (entry.owner === "pi" || seen.has(entry.name)) continue;
		problems.push(`${home}: \`${entry.name}\` is reserved and no row in the table names it`);
	}
	return problems;
}

export const drift: Law = {
	id: "drift",
	why: "the entry README's catalog and `CONTRIBUTING.md` stay inside their word ratchets, and the reserved-path tables and `RESERVED_PATHS` name the same paths, writers and modes",
	check(tree: Tree): string[] {
		const problems: string[] = [];
		const rows = catalogRows(tree.text("README.md") ?? "");
		if (rows.length === 0) problems.push("README.md: no table rows under `## What you get`");
		const catalog = total(rows.map((row, index) => ({ key: `${index}`, height: words(row) })));
		if (catalog > CATALOG_WORDS) {
			problems.push(
				`README.md: the catalog holds ${catalog} words against ${CATALOG_WORDS}; move the detail onto the extension's page and link it`,
			);
		}
		const widest = rows.reduce((best, row) => (words(row) > words(best) ? row : best), "");
		const atCeiling: Row[] = rows.map((_row, index) => ({ key: `${index}`, height: ROW_WORDS }));
		const measured = new Map(rows.map((row, index) => [`${index}`, words(row)]));
		for (const key of drifted(atCeiling, measured, "atMost")) {
			problems.push(
				`README.md: the catalog row holds ${measured.get(key) ?? 0} words against ${ROW_WORDS}: ${rows[Number(key)]?.slice(0, 60) ?? ""}`,
			);
		}
		if (rows.length === 0 && widest !== "") problems.push("README.md: the catalog could not be read");

		const contributing = documentWords(tree.text("CONTRIBUTING.md") ?? "");
		if (contributing !== CONTRIBUTING_WORDS) {
			problems.push(
				`CONTRIBUTING.md: ${contributing} words against ${CONTRIBUTING_WORDS}; move the detail into a guide and link it, then lower this ceiling`,
			);
		}

		const source = tree.text("docs/configuration.md") ?? "";
		const known = new Set(kindDirs(tree, "extensions/").flatMap((prefix) => dirsUnder(tree, prefix)));
		const project = tableWith(source, ["Path", "Holds", "Written by", "Safe to delete"]);
		const agent = tableWith(source, ["Path", "Holds", "Written by", "Mode"]);
		if (project === undefined) problems.push("docs/configuration.md: the project `.pi` table is gone");
		else problems.push(...registryDrift(project, "project", known));
		if (agent === undefined) problems.push("docs/configuration.md: the agent-directory table is gone");
		else problems.push(...registryDrift(agent, "agent", known));
		return problems;
	},
	broken(tree: Tree): Tree {
		// One word past the contributor guide's ceiling: the drift a caveat added per gate makes.
		return withFiles(tree, {
			"CONTRIBUTING.md": `${tree.text("CONTRIBUTING.md") ?? ""}\nOne more.\n`,
		});
	},
};
