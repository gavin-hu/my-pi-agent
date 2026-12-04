/**
 * The module line bar: `AGENTS.md`'s "no module grows".
 *
 * Past 600 lines a module is named in LONG_MODULES with the one responsibility that keeps it
 * whole and its own height, so staying oversized costs a stated reason and a height that only
 * falls. The bar is a ceiling and not a shelf: 600 asks nothing, so no trim has to stop at 599 to
 * stay clear of a row, and the boundary is proved on a fixture here rather than by whatever the
 * tree happens to hold. The suites have their own bar, in `suite-sizes.test.ts`.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { extensionsDir, libDir, lineCount, repo, scriptsDir, sourceFiles } from "./helpers/scan.ts";

/** The line bar from AGENTS.md "Code quality". */
const MAX_MODULE_LINES = 600;

/**
 * Source modules over the bar, each with the one responsibility that keeps it
 * whole and its own height. Listing a module here is a deliberate choice, so a
 * new oversized module fails until someone states why it stays; the height makes
 * the entry a ceiling rather than a licence, since one added line fails and only
 * a smaller file lowers it. An entry that drops below the bar is stale and fails
 * too, so the list cannot quietly grow.
 */
const LONG_MODULES: Record<string, { lines: number; why: string }> = {
	"lib/core/highlight.ts": {
		lines: 955,
		why: "one tokenizer per language over a shared escape-first scan",
	},
	// 803 -> 811 with #1190: the formatter's wrap of #1182's two rows, and no new code.
	"lib/host/requirements.ts": {
		lines: 811,
		why: "one prerequisite table plus the pure probe over its injected seams",
	},
	// 804 -> 803 with #1144: the `git` extension's row is one new line, and the docblock it shares
	// with #1178's trim paid the other.
	"extensions/plan/feedback.ts": {
		lines: 616,
		why: "one codec: the marker grammar and its escapes",
	},
	// The frame's teammate half left this ledger with #925: `lib/workflow/teammates.ts` owns the roster
	// rows and their signature now, and the total below falls by this file's old height.
};

/**
 * The named modules' total, written down so raising one height has to lower
 * another. It falls whenever a module shrinks, and it moves only when a module joins
 * or leaves the ledger: naming one is the alternative to splitting it, so its height
 * arrives with the entry rather than out of another module's slack.
 */
const LONG_MODULE_TOTAL = 2382;

/** One scanned module: its repository path, and its height. */
interface ModuleSize {
	relative: string;
	lines: number;
}

/** Every module the bar measures — an extension's, `lib/`'s, `scripts/`'s — with its height. */
function modules(): ModuleSize[] {
	const found: ModuleSize[] = [];
	for (const root of [extensionsDir, libDir, scriptsDir]) {
		for (const file of sourceFiles(root)) found.push({ relative: file.slice(repo.length + 1), lines: lineCount(file) });
	}
	return found;
}

/**
 * Modules over the bar that no entry names, in the words the bar uses.
 *
 * Pure over a scan so the boundary is exercised on a fixture: 600 asks nothing, 601 must be named.
 */
function overBar(scanned: readonly ModuleSize[], named: Readonly<Record<string, { lines: number }>>): string[] {
	return scanned
		.filter((module) => module.lines > MAX_MODULE_LINES && named[module.relative] === undefined)
		.map(
			(module) =>
				`${module.relative}: ${module.lines} lines; split it, or name it in LONG_MODULES with the one responsibility`,
		);
}

describe("module sizes", () => {
	test("a module over the line bar states the responsibility that keeps it whole", () => {
		expect(overBar(modules(), LONG_MODULES)).toEqual([]);
	});

	test("a named module keeps its own height, never headroom", () => {
		// A height above the file would pass a few new lines through, which is the
		// growth this gate exists to stop.
		const slack = Object.entries(LONG_MODULES)
			.filter(([relative, entry]) => lineCount(join(repo, relative)) !== entry.lines)
			.map(
				([relative, entry]) =>
					`${relative}: named ${entry.lines}, file ${lineCount(join(repo, relative))}; set it to the file's height`,
			);
		expect(slack).toEqual([]);
	});

	test("LONG_MODULES carries no stale entry", () => {
		const stale = Object.keys(LONG_MODULES).filter((relative) => {
			const path = join(repo, relative);
			return !existsSync(path) || lineCount(path) <= MAX_MODULE_LINES;
		});
		expect(stale, "delete the entry: that module fits the bar again").toEqual([]);
	});

	test("the named modules cannot grow in total", () => {
		const total = Object.values(LONG_MODULES).reduce((sum, entry) => sum + entry.lines, 0);
		expect(total, "lower LONG_MODULE_TOTAL with the file: a split lowers it, nothing raises it").toBe(
			LONG_MODULE_TOTAL,
		);
	});
});

/** A scan as a case hands one in, so the checks can be exercised on a fixture. */
function scanOf(heights: Record<string, number>): ModuleSize[] {
	return Object.entries(heights).map(([relative, lines]) => ({ relative, lines }));
}

describe("the line bar's boundary", () => {
	test("passes a module on the bar, which is the ceiling and not a shelf", () => {
		// What holds the deleted shelf out: a module at exactly the bar is free, so no trim has a
		// reason to stop one line under it to stay clear of a row.
		expect(overBar(scanOf({ "extensions/a/at.ts": MAX_MODULE_LINES }), {})).toEqual([]);
	});

	test("fails a module past the bar that no entry names", () => {
		expect(overBar(scanOf({ "extensions/a/over.ts": MAX_MODULE_LINES + 1 }), {})).toHaveLength(1);
	});

	test("passes a module past the bar that an entry names at its own height", () => {
		const named = { "extensions/a/over.ts": { lines: MAX_MODULE_LINES + 1, why: "one responsibility" } };
		expect(overBar(scanOf({ "extensions/a/over.ts": MAX_MODULE_LINES + 1 }), named)).toEqual([]);
	});
});
