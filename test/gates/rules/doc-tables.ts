/**
 * A doc's table rows have as many cells as the header opens.
 *
 * A raw `|` inside a cell splits it, so the row renders with an extra column and the text meant for
 * the last one lands where a reader does not expect it. The separator row fixes the count; one `\|`
 * keeps a literal pipe inside a cell. A fence is a code sample and its pipes are text.
 */

import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** A line that opens or closes a fenced code block. */
const FENCE = /^\s*(?:```|~~~)/;

/** Every Markdown page the tree holds: the root's own docs and the documented trees'. */
function docs(tree: Tree): string[] {
	return tree.paths().filter((path) => path.endsWith(".md"));
}

/** A table's `|---|:--:|` separator row, which fixes the column count its header opens. */
function isSeparator(line: string): boolean {
	return line.trim().startsWith("|") && /^[\s|:-]+$/.test(line) && line.includes("-");
}

/** The unescaped `|` runs in a row: a `\|` is content, not a cell boundary. */
function cellPipes(line: string): number {
	let count = 0;
	for (let at = 0; at < line.length; at++) {
		if (line[at] === "\\") at++;
		else if (line[at] === "|") count++;
	}
	return count;
}

export const docTables: Law = {
	id: "doc-tables",
	why: "every table row has as many cells as its header, a fence excepted",
	check(tree: Tree): string[] {
		const offenders: string[] = [];
		for (const path of docs(tree)) {
			const lines = (tree.text(path) ?? "").split("\n");
			let fenced = false;
			for (const [index, line] of lines.entries()) {
				if (FENCE.test(line)) {
					fenced = !fenced;
					continue;
				}
				if (fenced || !line.trim().startsWith("|")) continue;
				if (!isSeparator(lines[index + 1] ?? "")) continue;
				const cells = cellPipes(line);
				for (let row = index + 1; row < lines.length && (lines[row] ?? "").trim().startsWith("|"); row++) {
					const got = cellPipes(lines[row] ?? "");
					if (got !== cells) {
						offenders.push(`${path}:${row + 1}: ${got} pipes in a ${cells}-column row; escape a literal one as \\|`);
					}
				}
			}
		}
		return offenders;
	},
	broken(tree: Tree): Tree {
		// A two-column header and a three-pipe row: the cell a reader loses.
		return withFiles(tree, {
			"docs/gap.md": "| a | b |\n|---|---|\n| one | two | three |\n",
		});
	},
};
