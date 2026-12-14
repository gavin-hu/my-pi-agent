/**
 * Every catalog row says what its page says, in the page's own words.
 *
 * The front door is a router: one row per extension, whose clause is the summary the page already
 * carries in `docs/_data/docs.json`. Nothing here is written twice, so a page reworded in one place
 * cannot leave a sentence behind on the front door — which is what happened to the tool column, a
 * cell nothing derived until a command (`/next`) was added and only the page learned it.
 *
 * The row set and the group headings come from the tree, not from this file: the extensions are the
 * surfaces `pi.extensions` declares, their summaries and groups are the navigation table's, and the
 * table's own order is the one the catalog is read in. A documented tool page (`card`) is not in the
 * catalog, because it is not an extension.
 */

import { packagesOf } from "../graph.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** One navigation page: the group it sits in, and the sentence its row must carry. */
interface Page {
	group: string;
	summary: string;
}

/** One catalog row: the extension it names, its clause, and the heading it sits under. */
interface Row {
	name: string;
	clause: string;
	group: string;
}

/** The section the catalog lives in: everything between its heading and the next one of its depth. */
const CATALOG = "## What you get";

/** A line that opens a heading of the given depth, as `## ` names depth 2. */
function headingDepth(line: string): number | undefined {
	const match = /^(#{1,6})\s/.exec(line);
	return match?.[1]?.length;
}

/** A table row's cells, or `undefined` for a separator row or a line that is not a row. */
function cells(line: string): string[] | undefined {
	const trimmed = line.trim();
	if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) return undefined;
	const parts = trimmed
		.replace(/^\|/, "")
		.replace(/\|$/, "")
		.split("|")
		.map((cell) => cell.trim());
	// A `|---|:--:|` row is the header's, not the caller's.
	return parts.every((cell) => /^[\s:-]+$/.test(cell)) ? undefined : parts;
}

/** The extension and the page a row's first cell links, when it links one. */
function extensionOf(cell: string): string | undefined {
	return /^\[`([^`]+)`\]\(\.\/docs\/extensions\/([^)/]+)\.md\)$/.exec(cell)?.[2];
}

/** The catalog rows `markdown` holds, in reading order, with the heading each sits under. */
export function catalogRows(markdown: string): Row[] {
	const lines = markdown.split("\n");
	const start = lines.findIndex((line) => line.trim() === CATALOG);
	if (start < 0) return [];
	const end = lines.findIndex((line, index) => index > start && headingDepth(line) === 2);
	const rows: Row[] = [];
	let group = "";
	for (const line of lines.slice(start, end < 0 ? undefined : end)) {
		if (headingDepth(line) === 3) group = line.replace(/^###\s+/, "").trim();
		const parts = cells(line);
		if (parts === undefined || parts[0] === "Extension") continue;
		const name = extensionOf(parts[0] ?? "");
		if (name === undefined) continue;
		rows.push({ name, clause: (parts.at(-1) ?? "").trim(), group });
	}
	return rows;
}

/** The extensions `pi.extensions` declares across every package: the surface each entry names. */
function extensionNames(tree: Tree): string[] {
	const found = new Set<string>();
	for (const pkg of packagesOf(tree)) {
		for (const entry of pkg.entries) {
			const surface = entry.split("/").at(-2);
			if (surface !== undefined && surface !== "") found.add(surface);
		}
	}
	return [...found].sort();
}

/** The extension pages `docs/_data/docs.json` lists: their group and the summary the row must carry. */
function pageSummaries(tree: Tree): Map<string, Page> {
	const pages = new Map<string, Page>();
	let parsed: unknown;
	try {
		parsed = JSON.parse(tree.text("docs/_data/docs.json") ?? "{}");
	} catch {
		return pages;
	}
	const listed = (parsed as { pages?: unknown }).pages;
	if (!Array.isArray(listed)) return pages;
	for (const entry of listed) {
		const page = entry as { path?: unknown; group?: unknown; summary?: unknown };
		if (typeof page.path !== "string" || !page.path.startsWith("extensions/")) continue;
		const name = /^extensions\/([^/]+)\.md$/.exec(page.path)?.[1];
		if (name === undefined || name === "README") continue;
		pages.set(name, {
			group: typeof page.group === "string" ? page.group : "",
			summary: typeof page.summary === "string" ? page.summary : "",
		});
	}
	return pages;
}

export const docsRowText: Law = {
	id: "docs-row-text",
	why: "every catalog row carries the summary its own page states, under the group that page sits in",
	check(tree: Tree): string[] {
		const rows = catalogRows(tree.text("README.md") ?? "");
		const extensions = extensionNames(tree);
		const pages = pageSummaries(tree);
		if (rows.length === 0) return [`README.md: no catalog row under ${CATALOG}, so every claim below is vacuous`];
		if (extensions.length === 0) return ["the packages declare no extension entry, so the row set is vacuous"];

		const problems: string[] = [];
		const byName = new Map<string, Row[]>();
		for (const row of rows) byName.set(row.name, [...(byName.get(row.name) ?? []), row]);
		for (const [name, found] of byName) {
			if (found.length > 1) problems.push(`${name}: the catalog gives it ${found.length} rows, one page one row`);
			if (!extensions.includes(name)) problems.push(`${name}: the catalog names it, and no package declares it`);
		}
		for (const name of extensions) {
			const page = pages.get(name);
			if (page === undefined) {
				problems.push(`${name}: no page in docs/_data/docs.json, so its row has no sentence to carry`);
				continue;
			}
			if (page.summary.trim() === "") problems.push(`${name}: its page states no summary, so the row cannot`);
			const row = byName.get(name)?.[0];
			if (row === undefined) {
				problems.push(`${name}: the front door has no row for it, so its page is unreachable from the catalog`);
				continue;
			}
			if (row.clause !== page.summary.trim()) {
				problems.push(`${name}: the row says "${row.clause}", the page's summary is "${page.summary.trim()}"`);
			}
			if (row.group !== page.group) {
				problems.push(`${name}: the row sits under "${row.group}", the page's group is "${page.group}"`);
			}
		}
		return problems;
	},
	broken(tree: Tree): Tree {
		// One clause reworded on the front door alone: the copy this law exists to prevent.
		const readme = tree.text("README.md") ?? "";
		const lines = readme.split("\n");
		const at = lines.findIndex((line) => extensionOf(cells(line)?.[0] ?? "") !== undefined);
		if (at < 0) return withFiles(tree, { "README.md": "# gone\n" });
		const parts = cells(lines[at] ?? "") ?? [];
		parts[parts.length - 1] = "Its page says something else.";
		lines[at] = `| ${parts.join(" | ")} |`;
		return withFiles(tree, { "README.md": lines.join("\n") });
	},
};
