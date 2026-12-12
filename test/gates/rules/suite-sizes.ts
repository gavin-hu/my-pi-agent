/**
 * The suite bar: a suite past 400 lines is named at its own height, and the named total may only fall.
 *
 * The rows live as one module per named suite under `test/ledger/`, at the suite's own path, so a
 * split **deletes** a row and adds none (#1247): two cards cannot collide on a shared table. This law
 * reads those modules as text rather than importing them — a law is handed a `Tree`, and a row's shape
 * is already an exact contract (`export const row = { file, lines, setups } as const`), so a module that
 * drifts from it is reported rather than skipped.
 *
 * Two facts per row, both exact and both only falling: the suite's height in lines, and the worlds it
 * holds (its top-level `describe` blocks). A second world in one file is the split signal, not a number
 * to raise.
 */

import { drifted, type Row, total } from "../../helpers/ratchet.ts";
import { declaredRootSuites, declaredSuiteFiles } from "../../suite-manifest.ts";
import type { Law } from "../law.ts";
import { type Tree, withFiles } from "../tree.ts";

/** The bar `test/README.md` states, in lines. */
const SUITE_BAR = 400;

/** The ceiling above the named heights' sum, which only a split lowers. */
const LONG_SUITE_TOTAL = 45237;

/** One named suite: its height in lines, and the worlds it holds. */
interface NamedSuite {
	lines: number;
	setups: number;
}

/** The row a ledger module states, as the one shape it is allowed — one line or wrapped by the formatter. */
const ROW = /export const row = \{\s*file: "([^"]+)",\s*lines: (\d+),\s*setups: (\d+),?\s*\} as const;/;

/** Every ledger module the tree holds, with the row it states or the reason it states none. */
function readLedger(tree: Tree): { named: Record<string, NamedSuite>; problems: string[] } {
	const named: Record<string, NamedSuite> = {};
	const problems: string[] = [];
	for (const path of tree.paths().filter((entry) => entry.startsWith("test/ledger/") && entry.endsWith(".ts"))) {
		const matched = ROW.exec(tree.text(path) ?? "");
		if (matched === null) {
			problems.push(`${path} exports no { file, lines, setups } row`);
			continue;
		}
		const [, file, lines, setups] = matched;
		if (file === undefined || lines === undefined || setups === undefined) {
			problems.push(`${path} exports no { file, lines, setups } row`);
			continue;
		}
		if (named[file] !== undefined) {
			problems.push(`${path} names ${file}, which another module already names`);
			continue;
		}
		named[file] = { lines: Number(lines), setups: Number(setups) };
	}
	return { named, problems };
}

/** Every suite the bar measures, by the manifest, and the ones the tree actually holds. */
function suites(tree: Tree): string[] {
	return [...declaredSuiteFiles(), ...declaredRootSuites()].filter((path) => tree.text(path) !== undefined);
}

/** A suite's height, counted the way a line count does. */
function linesOf(tree: Tree, path: string): number {
	return (tree.text(path) ?? "").replace(/\n$/, "").split("\n").length;
}

/** A suite's worlds: its top-level `describe` blocks, an optional modifier counting as one. */
function setupsOf(tree: Tree, path: string): number {
	return (tree.text(path) ?? "").match(/^describe(?:\.\w+)?\s*\(/gm)?.length ?? 0;
}

/** The table's rows, as the ratchet reads them, over one fact. */
function rowsFor(named: Readonly<Record<string, NamedSuite>>, fact: "lines" | "setups"): Row[] {
	return Object.entries(named).map(([key, entry]) => ({ key, height: entry[fact] }));
}

export const suiteSizes: Law = {
	id: "suite-sizes",
	why: "a suite past 400 lines is named at its exact height and world count under test/ledger/, and the named total may only fall",
	check(tree: Tree): string[] {
		const problems: string[] = [];
		const ledger = readLedger(tree);
		problems.push(...ledger.problems);
		const named = ledger.named;
		const measured = suites(tree);
		if (measured.length === 0) problems.push("no suite was found, so every check below is vacuous");

		const heights = new Map(measured.map((path) => [path, linesOf(tree, path)]));
		const setups = new Map(measured.map((path) => [path, setupsOf(tree, path)]));

		for (const path of measured) {
			const lines = heights.get(path) ?? 0;
			if (lines > SUITE_BAR && named[path] === undefined) {
				problems.push(`${path}: ${lines} lines; split it by capability, or name it in test/ledger/`);
			}
		}
		for (const key of drifted(rowsFor(named, "lines"), heights, "exact")) {
			problems.push(
				`${key}: named ${named[key]?.lines ?? 0}, file ${heights.get(key) ?? 0}; split the suite, then lower the number`,
			);
		}
		for (const key of drifted(rowsFor(named, "setups"), setups, "exact")) {
			problems.push(
				`${key}: named ${named[key]?.setups ?? 0} setups, file ${setups.get(key) ?? 0}; a split is what lowers this, never a raised number`,
			);
		}
		for (const [key, entry] of Object.entries(named)) {
			if (!measured.includes(key) || entry.lines <= SUITE_BAR) {
				problems.push(`${key}: named ${entry.lines}; delete the row, the suite fits the bar again or is gone`);
			}
		}
		const ceiling = total(rowsFor(named, "lines"));
		if (ceiling > LONG_SUITE_TOTAL) {
			problems.push(`the named suites hold ${ceiling} lines against ${LONG_SUITE_TOTAL}; split one to lower this`);
		}
		// A table that stopped reaching its checks would make every case above vacuous.
		const namedCount = Object.keys(named).length;
		const overBar = measured.filter((path) => (heights.get(path) ?? 0) > SUITE_BAR).length;
		if (namedCount !== overBar) {
			problems.push(`${overBar} suites are over the bar against ${namedCount} rows: name one or drop one`);
		}
		return problems;
	},
	broken(tree: Tree): Tree {
		// A ledger row for a suite the tree does not hold: the move that already happened, or a typo.
		return withFiles(tree, {
			"test/ledger/gap.ts": 'export const row = { file: "test/gone.test.ts", lines: 500, setups: 1 } as const;\n',
		});
	},
};
