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
 *
 * Each index is found from the modules it owes rows to, rather than spelled `lib/README.md`: the tree
 * is repo-relative (`packages/<pkg>/…`), so a spelled path reads no index and no module — which is what
 * this law did until #1704, passing over an empty table while `carry.ts` sat unlisted.
 */

import { insideOf } from "../graph.ts";
import { drifted, type Row, total } from "../../helpers/ratchet.ts";
import type { Law } from "../law.ts";
import type { Tree } from "../tree.ts";
import { withFiles } from "../tree.ts";

/** One row's prose ceiling. */
const LIB_ROW_WORDS = 40;

/** The table's prose total across every index; it only falls, like every budget in the tree. */
const LIB_INDEX_WORDS = 955;

/** How many modules a walk must find before its silence counts as an answer. */
const LIB_MODULE_FLOOR = 100;

/** One `lib/` module, its package-relative path, and the index that owes it a row. */
interface Indexed {
	readonly path: string;
	readonly inside: string;
	readonly index: string;
}

/** A module's index: its own path with everything after `lib/` replaced by `README.md`. */
function indexOfModule(path: string, inside: string): string {
	return `${path.slice(0, path.length - inside.length)}lib/README.md`;
}

/** Every non-test module under any `lib/`, with the index its own package keeps. A barrel is a re-export list, not a module. */
function libModules(tree: Tree): Indexed[] {
	const found: Indexed[] = [];
	for (const path of tree.paths()) {
		if (!path.endsWith(".ts") || path.endsWith(".test.ts")) continue;
		const inside = insideOf(tree, path);
		if (!inside.startsWith("lib/") || inside.endsWith("/index.ts")) continue;
		found.push({ path, inside, index: indexOfModule(path, inside) });
	}
	return found;
}

/** One index's body rows: a line per module or directory, each opening with its link. */
function rowsOfIndex(tree: Tree, index: string): string[] {
	return (tree.text(index) ?? "").split("\n").filter((line) => line.startsWith("|") && line.includes("](./"));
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

/** Every row of every index with its prose and the row it came from, keyed by index and position. */
function proseRows(byIndex: ReadonlyMap<string, readonly string[]>): { rows: Row[]; text: Map<string, string> } {
	const rows: Row[] = [];
	const text = new Map<string, string>();
	for (const [index, body] of byIndex)
		for (const [at, row] of body.entries()) {
			const key = `${index}#${at}`;
			rows.push({ key, height: proseWords(row) });
			text.set(key, row);
		}
	return { rows, text };
}

export const libIndex: Law = {
	id: "lib-index",
	why: "every `lib/` module has a row in its package's lib/README.md, and a row's prose stays a sentence",
	check(tree: Tree): string[] {
		const problems: string[] = [];
		const modules = libModules(tree);
		// A table that resolves no module would answer every one of them, so the walk says how far it got.
		if (modules.length <= LIB_MODULE_FLOOR)
			problems.push(`${modules.length} modules under lib/; the walk stopped resolving`);

		const byIndex = new Map<string, string[]>();
		for (const module of modules) {
			if (byIndex.has(module.index)) continue;
			byIndex.set(module.index, rowsOfIndex(tree, module.index));
		}
		const missing = modules
			.filter(
				(module) =>
					!(byIndex.get(module.index) ?? []).some((row) => row.includes(`](./${module.inside.slice("lib/".length)})`)),
			)
			.map((module) => `${module.path}: no table row in ${module.index}; a helper nobody can find gets written again`);

		// A budget table whose every row names the same ceiling: measured above it is drift.
		const { rows, text } = proseRows(byIndex);
		const measured = new Map(rows.map((row) => [row.key, row.height]));
		const atCeiling = rows.map((row) => ({ key: row.key, height: LIB_ROW_WORDS }));
		const long = drifted(atCeiling, measured, "atMost").map(
			(key) => `${measured.get(key) ?? 0} words: ${(text.get(key) ?? "").slice(0, 60)}`,
		);
		const budget = total(rows);
		const overBudget =
			budget > LIB_INDEX_WORDS
				? [`the index holds ${budget} words of prose against ${LIB_INDEX_WORDS}; lower the table, not the budget`]
				: [];
		return [...problems, ...missing, ...long, ...overBudget];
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
