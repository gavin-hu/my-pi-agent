/**
 * The shared index as a map, not a second account.
 *
 * `lib/README.md` exists so "a helper nobody can find gets written again" does not happen. A row
 * therefore holds the map — its link and every export name it needs — and the reasoning stays in the
 * module header. What this law holds to a number is the row's **prose**: code spans and link targets
 * are stripped before counting, which is how a row keeps every name a search would land on.
 *
 * Not the entry catalog's `ROW_WORDS` in `drift.test.ts`. That one counts raw words, the names a row
 * cites included, because an extension's catalog row is one sentence and the names are the sentence;
 * here the names are the map. Two budgets that read alike measure different things.
 */

import { drifted, type Row, total } from "../../helpers/ratchet.ts";
import type { Law } from "../law.ts";
import type { Tree } from "../tree.ts";
import { withFiles } from "../tree.ts";

/** One row's prose ceiling. */
const LIB_ROW_WORDS = 40;

/** The table's prose total; it only falls, like every budget in the tree. */
const LIB_INDEX_WORDS = 956;

/** The index's body rows: one line per module or directory, each opening with its link. */
function rowsOfIndex(tree: Tree): string[] {
	return (tree.text("lib/README.md") ?? "").split("\n").filter((line) => line.startsWith("|") && line.includes("](./"));
}

/** Every non-test TypeScript module under `lib/`; a barrel is a re-export list, not a module. */
function libModules(tree: Tree): string[] {
	return tree
		.paths()
		.filter((path) => path.startsWith("lib/"))
		.filter((path) => path.endsWith(".ts") && !path.endsWith(".test.ts") && !path.endsWith("/index.ts"));
}

/**
 * A row's prose: what it says once the map is taken out of it.
 *
 * Code spans and link targets are stripped, and a token needs a letter or a digit to be a word — so
 * a list of export names and a table's punctuation cost nothing, and only the sentence around them
 * is measured.
 */
function proseWords(row: string): number {
	return row
		.replace(/`[^`]*`/g, " ")
		.replace(/\]\([^)]*\)/g, " ")
		.replace(/[|\[]/g, " ")
		.split(/\s+/)
		.filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
}

/** Every row's prose, as the ratchet reads a table: a key, a height and the row it came from. */
function proseRows(tree: Tree): Row[] {
	return rowsOfIndex(tree).map((row, index) => ({ key: `${index}`, height: proseWords(row) }));
}

export const libIndex: Law = {
	id: "lib-index",
	why: "every `lib/` module has a row in `lib/README.md`, and a row's prose stays a sentence",
	check(tree: Tree): string[] {
		const rows = rowsOfIndex(tree);
		const missing = libModules(tree)
			.filter((path) => !rows.some((row) => row.includes(`](./${path.slice("lib/".length)})`)))
			.map((path) => `${path}: no table row in lib/README.md; a helper nobody can find gets written again`);
		// A budget table whose every row names the same ceiling: measured above it is drift.
		const measured = new Map(proseRows(tree).map((row) => [row.key, row.height]));
		const atCeiling = [...measured.keys()].map((key) => ({ key, height: LIB_ROW_WORDS }));
		const long = drifted(atCeiling, measured, "atMost").map(
			(key) => `${measured.get(key) ?? 0} words: ${rows[Number(key)]?.slice(0, 60) ?? ""}`,
		);
		const budget = total(proseRows(tree));
		const overBudget =
			budget > LIB_INDEX_WORDS
				? [`the index holds ${budget} words of prose against ${LIB_INDEX_WORDS}; lower the table, not the budget`]
				: [];
		return [...missing, ...long, ...overBudget];
	},
	broken(tree: Tree): Tree {
		// A row one word past the ceiling, and the module it would have named left out of the table.
		const row = `| [\`gap.ts\`](./gap.ts) | ${"word ".repeat(LIB_ROW_WORDS + 1)}|`;
		const index = tree.text("lib/README.md") ?? "";
		return withFiles(tree, {
			"lib/README.md": index.replace(/\n## Conventions/, `\n${row}\n\n## Conventions`),
			"lib/gap.ts": "export const gap = 1;\n",
		});
	},
};
