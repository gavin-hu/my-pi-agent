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
import { dirname, join } from "node:path";
import { describe, expect, test } from "bun:test";
import { extensionsDir, libDir, lineCount, relative, repo, scriptsDir, sourceFiles } from "./helpers/scan.ts";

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

/**
 * The fan-out bar: how many source modules one directory holds, at its first level.
 *
 * The line bar holds a module and `suite-sizes.test.ts` a suite, and neither sees a directory — so the
 * one dimension a reader navigates by, how many modules sit in one place, was taste. A directory past
 * the bar is a split that has not happened yet, which is why a row records a count and no reason: a
 * reason is the licence `LONG_MODULES` grants a module it cannot split, and nothing about a picket of
 * 66 modules is that. It falls when the directory is split, and by nothing else.
 */
const MAX_DIR_MODULES = 25;

/**
 * Directories past the fan-out bar, each at its own count, which may only fall.
 *
 * No total above the sum, deliberately: `LONG_SUITE_TOTAL` taught what a total costs, since it is a
 * promise that one directory's split pays for another's growth. A row is a number a reviewer reads
 * in the diff, and that is the whole ratchet.
 */
const FAN_OUT: Record<string, number> = {
	"extensions/plan": 66,
	// 26 is the whole bar's point: one module over asks for a row, and the row is a debt this card
	// records rather than a claim that 26 is right. `#1255`'s `kernel/` split is where it falls.
	"lib/host": 26,
	"lib/workflow": 53,
};

/** One directory and the source modules filed directly in it. */
interface DirCount {
	/** Repository-relative and posix, so a row's key and a failure name one directory on every host. */
	dir: string;
	/** `.ts` modules directly in it; a suite is `suite-sizes.test.ts`'s to measure, not a directory's. */
	modules: number;
}

/**
 * Every directory under one root that holds source modules, at its own first level.
 *
 * `sourceFiles` already answers which files those are — recursive, `.ts`, suites excluded — so a
 * directory's count is the files whose parent it is, and there is no second walker to disagree with it.
 */
function fanOut(root: string): DirCount[] {
	const counts = new Map<string, number>();
	for (const file of sourceFiles(root)) {
		const dir = relative(dirname(file));
		counts.set(dir, (counts.get(dir) ?? 0) + 1);
	}
	return [...counts].map(([dir, modules]) => ({ dir, modules }));
}

/** Every directory the bar measures: the same three roots the line bar reads. */
function allFanOut(): DirCount[] {
	return [extensionsDir, libDir, scriptsDir].flatMap(fanOut);
}

/** Directories over the bar that no row names, in the words the bar uses. */
function overFanOut(scanned: readonly DirCount[], named: Readonly<Record<string, number>>): string[] {
	return scanned
		.filter((entry) => entry.modules > MAX_DIR_MODULES && named[entry.dir] === undefined)
		.map(
			(entry) =>
				`${entry.dir}: ${entry.modules} modules; split it, or name it in FAN_OUT at that count, which may only fall`,
		);
}

/** Rows whose directory does not hold the count the row claims, a directory that is gone included. */
function driftedFanOut(scanned: readonly DirCount[], named: Readonly<Record<string, number>>): string[] {
	const counts = new Map(scanned.map((entry) => [entry.dir, entry.modules]));
	return Object.entries(named)
		.filter(([dir, modules]) => counts.get(dir) !== modules)
		.map(
			([dir, modules]) =>
				`${dir}: named ${modules}, holds ${counts.get(dir) ?? 0}; set it to the directory's own count`,
		);
}

/** Rows outliving their reason: a directory back under the bar, or gone from the tree. */
function staleFanOut(scanned: readonly DirCount[], named: Readonly<Record<string, number>>): string[] {
	const counts = new Map(scanned.map((entry) => [entry.dir, entry.modules]));
	return Object.entries(named)
		.filter(([dir]) => {
			const holds = counts.get(dir);
			return holds !== undefined && holds <= MAX_DIR_MODULES;
		})
		.map(([dir]) => `${dir}: delete the entry, that directory fits the bar again`);
}

describe("directory fan-out", () => {
	test("a directory over the bar is named at its own count", () => {
		expect(overFanOut(allFanOut(), FAN_OUT)).toEqual([]);
	});

	test("a named directory keeps the count it was named at", () => {
		// A count above the directory would let a few modules through, which is the growth this bar
		// exists to stop; a count below it would pass while the directory shrank.
		expect(driftedFanOut(allFanOut(), FAN_OUT)).toEqual([]);
	});

	test("FAN_OUT carries no stale entry", () => {
		expect(staleFanOut(allFanOut(), FAN_OUT)).toEqual([]);
	});

	test("the scan reaches the tree it claims to measure", () => {
		// A walker that stopped resolving would make all three checks vacuous, and a green gate that
		// measured nothing is the failure the size bars exist to prevent.
		const scanned = allFanOut();
		expect(scanned.length, "every directory under the three roots").toBeGreaterThan(100);
		expect(scanned.filter((entry) => entry.modules > MAX_DIR_MODULES)).toHaveLength(Object.keys(FAN_OUT).length);
	});
});

/** A scan as a case hands one in, so the boundary is exercised on a fixture. */
function scanOfDirs(modules: Record<string, number>): DirCount[] {
	return Object.entries(modules).map(([dir, count]) => ({ dir, modules: count }));
}

describe("the fan-out bar's boundary", () => {
	test("passes a directory on the bar, which is the ceiling and not a shelf", () => {
		expect(overFanOut(scanOfDirs({ "extensions/a": MAX_DIR_MODULES }), {})).toEqual([]);
	});

	test("fails a directory past the bar that no row names", () => {
		expect(overFanOut(scanOfDirs({ "extensions/a": MAX_DIR_MODULES + 1 }), {})).toHaveLength(1);
	});

	test("passes a directory past the bar that a row names at its own count", () => {
		expect(
			overFanOut(scanOfDirs({ "extensions/a": MAX_DIR_MODULES + 1 }), { "extensions/a": MAX_DIR_MODULES + 1 }),
		).toEqual([]);
	});

	test("fails one added module, and fails a shrink that was not recorded", () => {
		const named = { "extensions/a": 66 };
		expect(driftedFanOut(scanOfDirs({ "extensions/a": 67 }), named)).toHaveLength(1);
		expect(driftedFanOut(scanOfDirs({ "extensions/a": 65 }), named)).toHaveLength(1);
	});

	test("fails a row for a directory that is gone, and one back under the bar", () => {
		expect(driftedFanOut(scanOfDirs({}), { "extensions/a": 66 })).toHaveLength(1);
		expect(staleFanOut(scanOfDirs({ "extensions/a": MAX_DIR_MODULES }), { "extensions/a": 66 })).toHaveLength(1);
	});
});
