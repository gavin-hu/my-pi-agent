/**
 * Parity guard for the front doors.
 *
 * `README.md` is the front door and `README.zh-CN.md` mirrors it: a reader of either should get the same
 * map of the package. Translated prose cannot be compared, so this checks the language-independent shape
 * instead — section structure, table rows, and the relative links and images a reader is sent to.
 *
 * The site's home page, `docs/index.md`, is the second front door and cannot reach a package's `skills/`
 * or `themes/` from `docs/`, so it names them instead of linking them; the cases at the end hold it to
 * the tree. Deliberately not compared: heading and cell text, pure `#anchor` links, absolute URLs, the
 * language switcher, code blocks, and the catalog's counts (`doc-counts` derives those from the tree).
 *
 * The skill and theme sets are found by walking the tree, and the round's tool names are read from the
 * module's own text, so the whole guard is a function of the tree rather than of the checkout.
 */

import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** A language-independent outline of one README. */
export interface DocShape {
	/** Heading depths, in order. */
	headings: number[];
	/** Body row count of each markdown table, in order. */
	tables: number[];
	/** Relative link and image targets, in order, without fragments. */
	targets: string[];
}

const FENCE = /^\s*(`{3,}|~{3,})/;
const HEADING = /^(#{1,6})\s/;

/** The language switcher pair: each file links to the other on purpose. */
const SWITCHER = new Set(["./README.md", "./README.zh-CN.md"]);

/** A table's `|---|:--:|` separator row. */
function isSeparator(line: string): boolean {
	return line.trim().startsWith("|") && /^[\s|:-]+$/.test(line) && line.includes("-");
}

/** A table starts at a `|` header row followed by a separator row. */
function isTableStart(lines: readonly string[], index: number): boolean {
	const header = lines[index]?.trim() ?? "";
	const separator = lines[index + 1];
	return header.startsWith("|") && header.includes("|") && separator !== undefined && isSeparator(separator);
}

/** Record a link or image target unless it is absolute, an anchor, or the switcher. */
function addTarget(raw: string, targets: string[]): void {
	if (/^(?:https?:|mailto:|#|\/\/)/i.test(raw)) return;
	const target = raw.split("#")[0].trim();
	if (target !== "" && !SWITCHER.has(target)) targets.push(target);
}

/** The language-independent outline of `markdown`. */
export function shape(markdown: string): DocShape {
	const lines = markdown.split("\n");
	const headings: number[] = [];
	const tables: number[] = [];
	const targets: string[] = [];
	let fence: string | undefined;
	for (const [index, line] of lines.entries()) {
		const fenceMatch = FENCE.exec(line);
		if (fenceMatch) {
			if (fence === undefined) fence = fenceMatch[1][0];
			else if (fence === fenceMatch[1][0]) fence = undefined;
			continue;
		}
		if (fence !== undefined) continue;
		const heading = HEADING.exec(line);
		if (heading) headings.push(heading[1].length);
		if (isTableStart(lines, index)) {
			let rows = 0;
			for (const candidate of lines.slice(index + 2)) {
				if (!candidate.trim().startsWith("|")) break;
				rows++;
			}
			tables.push(rows);
		}
		for (const match of line.matchAll(/\]\(([^)\s]+)\)/g)) addTarget(match[1], targets);
		for (const match of line.matchAll(/\bsrc="([^"]+)"/g)) addTarget(match[1], targets);
	}
	return { headings, tables, targets };
}

/** One human sentence per difference between the two shapes. */
export function parityProblems(englishShape: DocShape, chineseShape: DocShape): string[] {
	const problems: string[] = [];
	const compare = (
		what: string,
		english: readonly (number | string)[],
		chinese: readonly (number | string)[],
		label: (left: number | string, right: number | string) => string,
	): void => {
		if (english.length !== chinese.length) {
			problems.push(`${what}s: the English README has ${english.length}, the Chinese one ${chinese.length}`);
			return;
		}
		const at = english.findIndex((value, index) => value !== chinese[index]);
		if (at >= 0) problems.push(`${what} ${at + 1}: ${label(english[at] ?? "", chinese[at] ?? "")}`);
	};
	compare(
		"section",
		englishShape.headings,
		chineseShape.headings,
		(left, right) => `English is h${left}, Chinese is h${right}`,
	);
	compare(
		"table",
		englishShape.tables,
		chineseShape.tables,
		(left, right) => `English has ${left} rows, Chinese ${right}`,
	);
	compare(
		"link",
		englishShape.targets,
		chineseShape.targets,
		(left, right) => `English targets ${left}, Chinese targets ${right}`,
	);
	return problems;
}

/** A file's text, read by suffix so a packaged file is found wherever it ships. */
function textEndingWith(tree: Tree, suffix: string): { path: string; text: string } | undefined {
	const path = tree.paths().find((entry) => entry === suffix || entry.endsWith(`/${suffix}`));
	return path === undefined ? undefined : { path, text: tree.text(path) ?? "" };
}

/** The constants one module declares as plain strings: `TEAM_TOOL = "team"`. */
function stringConstants(text: string): Map<string, string> {
	const found = new Map<string, string>();
	for (const match of text.matchAll(/export const (\w+)\s*=\s*"([^"]+)"/g)) {
		const [, name, value] = match;
		if (name !== undefined && value !== undefined) found.set(name, value);
	}
	return found;
}

/** The names a module's `ROUND_TOOLS` holds, each identifier resolved against the same module's text. */
function roundTools(text: string): string[] {
	const row = /export const ROUND_TOOLS[^=]*=\s*\[([^\]]*)\]/.exec(text);
	if (row === null || row[1] === undefined) return [];
	const byName = stringConstants(text);
	return row[1]
		.split(",")
		.map((raw) => raw.trim())
		.flatMap((item) => {
			const literal = /^"([^"]+)"$/.exec(item);
			const value = literal?.[1] ?? byName.get(item);
			return value === undefined ? [] : [value];
		});
}

/** Every packaged skill: a directory holding a `SKILL.md`. */
function packagedSkills(tree: Tree): string[] {
	const names: string[] = [];
	for (const path of tree.paths()) {
		const match = /(?:^|\/)skills\/([^/]+)\/SKILL\.md$/.exec(path);
		if (match?.[1] !== undefined) names.push(match[1]);
	}
	return [...new Set(names)].sort();
}

/** Every packaged theme: the JSON files a `themes/` directory holds. */
function packagedThemes(tree: Tree): string[] {
	const names: string[] = [];
	for (const path of tree.paths()) {
		const match = /(?:^|\/)themes\/([^/]+)\.json$/.exec(path);
		if (match?.[1] !== undefined) names.push(match[1]);
	}
	return [...new Set(names)].sort();
}

export const docsParity: Law = {
	id: "docs-parity",
	why: "the two entry READMEs share one structure and link each other, and the site home names every skill and theme the tree holds",
	check(tree: Tree): string[] {
		const english = tree.text("README.md");
		const chinese = tree.text("README.zh-CN.md");
		if (english === undefined || chinese === undefined)
			return ["the two entry READMEs are the front door; one is gone"];
		const problems = parityProblems(shape(english), shape(chinese));
		if (!english.includes("](./README.zh-CN.md)")) problems.push("README.md no longer links the Chinese one");
		if (!chinese.includes("](./README.md)")) problems.push("README.zh-CN.md no longer links the English one");

		const site = tree.text("docs/index.md");
		if (site === undefined) return [...problems, "docs/index.md is the site's front door and is gone"];
		const skills = packagedSkills(tree);
		const themes = packagedThemes(tree);
		if (skills.length === 0) problems.push("no packaged skill was found; the rule below is vacuous");
		if (themes.length === 0) problems.push("no packaged theme was found; the rule below is vacuous");
		for (const name of [...skills, ...themes]) {
			if (!site.includes(`\`${name}\``)) problems.push(`docs/index.md: names no skill or theme \`${name}\``);
		}
		if (!site.includes("](./extensions/README.md)")) {
			problems.push("docs/index.md: sends the reader nowhere near the extension index");
		}

		const page = textEndingWith(tree, "docs/extensions/team.md");
		if (page === undefined) return [...problems, "the round's page is gone, so its surface is unnamed"];
		const tools = textEndingWith(tree, "lib/host/tool-names.ts");
		const round = tools === undefined ? [] : roundTools(tools.text);
		if (round.length === 0) problems.push(`${tools?.path ?? "tool-names"} declares no ROUND_TOOLS`);
		for (const name of round) {
			if (!page.text.includes(`\`${name}\``)) problems.push(`${page.path}: names no tool \`${name}\` of the round`);
		}
		if (!page.text.replace(/\s+/g, " ").includes("every session — the build ships them")) {
			problems.push(`${page.path}: no longer states the surface's rule`);
		}
		return problems;
	},
	broken(tree: Tree): Tree {
		// One table row lost from the translation: the drift the two READMEs are held against.
		const english = tree.text("README.md") ?? "";
		const tables = shape(english).tables;
		if (tables.length === 0) return withFiles(tree, { "README.zh-CN.md": "# 甲\n" });
		const chinese = tree.text("README.zh-CN.md") ?? "";
		const lines = chinese.split("\n");
		const at = lines.findIndex((_, index) => isTableStart(lines, index));
		lines.splice(at + 2, 1);
		return withFiles(tree, { "README.zh-CN.md": lines.join("\n") });
	},
};
