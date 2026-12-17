/**
 * The module line bar, and the directory fan-out bar.
 *
 * Past 600 lines a module is named in `LONG_MODULES` with the one responsibility that keeps it whole
 * and its own height, so staying oversized costs a stated reason and a height that only falls. The bar
 * is a ceiling and not a shelf: 600 asks nothing, so no trim has to stop at 599 to stay clear of a row.
 *
 * The fan-out bar holds the other dimension a reader navigates by: how many modules sit in one
 * directory. A row there records a count and no reason, because a reason is the licence `LONG_MODULES`
 * grants a module it cannot split, and nothing about a picket of 66 modules is that.
 *
 * Both tables are the one ratchet's: same rows, same `over`/`drifted`/`stale`/`total`, only the bar
 * differs. `suite-sizes` holds the same pair for a suite.
 */

import { drifted, type Row, over, rowsFrom, stale, total } from "../../helpers/ratchet.ts";
import type { Law } from "../law.ts";
import { type Tree, sourcePaths, withFiles } from "../tree.ts";

/** The line bar: one job per module, and no module past this height without a row. */
const MAX_MODULE_LINES = 600;

/**
 * Source modules over the bar, each with the one responsibility that keeps it whole and its own height.
 * Listing one is a deliberate choice, so a new oversized module fails until someone states why it stays;
 * the height makes the entry a ceiling rather than a licence, and an entry that drops below the bar is
 * stale, so the list cannot quietly grow.
 */
const LONG_MODULES: Readonly<Record<string, { lines: number; why: string }>> = {};

/** The line bar's rows, as the ratchet reads them. */
const LONG_ROWS: readonly Row[] = Object.entries(LONG_MODULES).map(([key, entry]) => ({
	key,
	height: entry.lines,
	why: entry.why,
}));

/** The named modules' total, written down so raising one height has to lower another. */
const LONG_MODULE_TOTAL = 0;

/** The fan-out bar: how many source modules one directory holds, at its first level. */
const MAX_DIR_MODULES = 25;

/** Directories past the fan-out bar, each at its own count, which may only fall. */
const FAN_OUT: Readonly<Record<string, number>> = {
	// 45 for the landing's chat notice (#1805), one module beside the landing verb it speaks for.
	"packages/pi-bytefly-team/extensions/team/card": 45,
	// The merged entry's own level: the wiring beside `index.ts`, one module per seam a half owes the
	// other (#1607). It fell to 22 when the merge landed and rose to 26 as the seams were named, and to
	// 27 for `/board land` (#1736) — the fourth word body at this level, beside `sign`, `hold` and `next`.
	"packages/pi-bytefly-team/extensions/team": 27,
	"packages/pi-bytefly/extensions/plan": 26,
	"packages/pi-bytefly/lib/host": 27,
	"packages/pi-bytefly/extensions/plan/web": 26,
	// The dev surface's own level, named by the door rather than the gate: `check:suite` is a module here
	// instead of a flag on `check.ts`, so the bound that ends a localised run is a file a reader finds (#1726),
	// and `e2e.ts` is the paired e2e runner (#1835).
	scripts: 27,
};

/** The kinds the bars measure: every package's own sources, and the workspace's dev tooling beside them. */
const MEASURED_KINDS: readonly string[] = ["extensions/", "lib/", "scripts/"];

/** Every source module's height, and every directory's module count, from the tree. */
function heights(tree: Tree): { modules: Map<string, number>; dirs: Map<string, number> } {
	const modules = new Map<string, number>();
	const dirs = new Map<string, number>();
	for (const path of sourcePaths(tree, MEASURED_KINDS)) {
		// Counted the way a line count does: a trailing newline does not open a line.
		const text = (tree.text(path) ?? "").replace(/\n$/, "");
		modules.set(path, text.split("\n").length);
		const dir = path.slice(0, path.lastIndexOf("/"));
		dirs.set(dir, (dirs.get(dir) ?? 0) + 1);
	}
	return { modules, dirs };
}

export const moduleSizes: Law = {
	id: "module-sizes",
	why: "a module past 600 lines states the responsibility that keeps it whole, no directory holds more than 25 modules unnamed, and neither table may grow",
	check(tree: Tree): string[] {
		const measured = heights(tree);
		const problems: string[] = [];
		if (measured.modules.size === 0) problems.push("no source module was found, so every check below is vacuous");

		for (const key of over(LONG_ROWS, measured.modules, MAX_MODULE_LINES)) {
			problems.push(
				`${key}: ${measured.modules.get(key) ?? 0} lines; split it, or name it in LONG_MODULES with the one responsibility`,
			);
		}

		for (const key of drifted(LONG_ROWS, measured.modules, "exact")) {
			problems.push(
				`${key}: named ${LONG_MODULES[key]?.lines ?? 0}, file ${measured.modules.get(key) ?? 0}; set it to the file's height`,
			);
		}
		for (const key of stale(LONG_ROWS, measured.modules, MAX_MODULE_LINES)) {
			problems.push(`${key}: delete the entry, that module fits the bar again or is gone`);
		}
		const named = total(LONG_ROWS);
		if (named !== LONG_MODULE_TOTAL) {
			problems.push(
				`${named} lines named against ${LONG_MODULE_TOTAL}: lower LONG_MODULE_TOTAL with the file, nothing raises it`,
			);
		}

		const fanOutRows = rowsFrom(FAN_OUT);
		for (const key of over(fanOutRows, measured.dirs, MAX_DIR_MODULES)) {
			problems.push(
				`${key}: ${measured.dirs.get(key) ?? 0} modules; split it, or name it in FAN_OUT at that count, which may only fall`,
			);
		}
		for (const key of drifted(fanOutRows, measured.dirs, "exact")) {
			problems.push(
				`${key}: named ${FAN_OUT[key] ?? 0}, holds ${measured.dirs.get(key) ?? 0}; set it to the directory's own count`,
			);
		}
		for (const key of stale(fanOutRows, measured.dirs, MAX_DIR_MODULES)) {
			problems.push(`${key}: delete the entry, that directory fits the bar again`);
		}
		// A walker that stopped resolving would make every check above vacuous.
		if (measured.dirs.size <= 100)
			problems.push(`${measured.dirs.size} directories under the measured kinds; the walk stopped resolving`);
		const overDirs = [...measured.dirs.values()].filter((count) => count > MAX_DIR_MODULES).length;
		if (overDirs !== Object.keys(FAN_OUT).length) {
			problems.push(
				`${overDirs} directories are over the bar against ${Object.keys(FAN_OUT).length} rows: name one or drop one`,
			);
		}
		return problems;
	},
	broken(tree: Tree): Tree {
		// A module one line past the bar that no row names: the growth the table exists to catch.
		const lines = Array.from({ length: MAX_MODULE_LINES + 1 }, (_, index) => `export const value${index} = ${index};`);
		return withFiles(tree, { "extensions/a/over.ts": `${lines.join("\n")}\n` });
	},
};
