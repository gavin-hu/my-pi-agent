/**
 * The suite-size bar, held as a ratchet.
 *
 * `test/README.md` asks for a suite under roughly 400 lines, split by capability once it
 * grows past that. Nothing read that line, so the suites past it were debt nobody could see.
 * Each one is named under `test/ledger/` at its exact line count, and the entries are debt rather
 * than blessings: a `LONG_MODULES` entry claims one responsibility keeps a module whole, while an
 * entry here claims only that the suite has not been split yet.
 *
 * The bar covers the whole tree, not one half of it: a capability suite declared in
 * `suite-manifest.ts`, and a package-level contract sitting directly under `test/`, which went
 * unmeasured until #746 and is where four cards quietly grew one file to 503 lines.
 *
 * So a named suite may not gain a line, the total may only fall, and a suite past the bar
 * that is not named fails — the answer to a case that needs room is a split, and a split
 * deletes the entry rather than raising it.
 *
 * A height says how big a suite got and never why it cannot be split, so each row records a
 * second fact: its **setups**. A setup here is a top-level `describe` — one capability group and
 * the world it builds. That is the shape this tree actually offers: 50 of the 59 named suites
 * carry no `beforeAll`/`beforeEach` at all (#1239 measured it), because a suite builds its
 * fixture inline per case, so a hook count would record nothing. The group survives that style,
 * and a split is exactly moving one to a file of its own — which is why the count may only fall,
 * and why it is recorded exactly: the eight suites past a thousand lines each hold 16 to 20
 * worlds, and that number is the work a split card has to do.
 *
 * The count is static and the cases are not: a suite is often table-driven, so lines stand
 * in for the doc's "or 40 tests" half, and the fan-out it would take to count cases is not
 * worth a second number.
 */

import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, test } from "bun:test";
import { asRecord } from "../lib/kernel/core/value.ts";
import { lineCount, relative, sourceFiles, testDir, textOf } from "./helpers/scan.ts";
import { drifted, type Heights, over, type Row, stale, total } from "./helpers/ratchet.ts";
import { declaredRootSuites, declaredSuiteFiles } from "./suite-manifest.ts";

/** The bar `test/README.md` states, in lines. */
const SUITE_BAR = 400;

/**
 * Every suite the bar measures: the capability suites beside an extension, `lib/` or `scripts/`,
 * and the package-level contracts directly under `test/`. One list, so the two halves cannot be
 * gated differently — which is how a root contract sat outside the bar until #746.
 */
function allSuites(): string[] {
	return [...declaredSuiteFiles(), ...declaredRootSuites()];
}

/**
 * The worlds a suite holds: its top-level `describe` blocks, over the tree.
 *
 * A `describe.skipIf(...)` is one of them — the modifier states when a world is skipped, not that
 * it is a second one — so the pattern takes an optional `.modifier` before its parenthesis.
 */
function setupsOf(file: string): number {
	return textOf(file).match(/^describe(?:\.\w+)?\s*\(/gm)?.length ?? 0;
}

/** One named suite: its height in lines, and the worlds it holds. */
interface NamedSuite {
	/** Lines, counted the way `wc -l` does; recorded exactly. */
	lines: number;
	/** Top-level `describe` blocks; recorded exactly, and a split is what lowers one. */
	setups: number;
}

/** A ledger module's row, as written: the suite it names, and the two facts recorded about it. */
interface LedgerRow extends NamedSuite {
	/** The suite, repo-relative: the key the ledger is read by. */
	file: string;
}

/**
 * The ledger: one module per named height, at the suite's own path under `test/ledger/`.
 *
 * Read off the directory rather than listed here, and that absence is the point (#1247): a split
 * **deletes** a row's module and adds none, so two cards cannot collide on a shared table or import
 * list — which is how #1241's landing failed on a merge conflict after five splits rewrote one file.
 */
const LEDGER_DIR = join(testDir, "ledger");

/**
 * Every named height the directory holds, keyed by the row's own `file`, and what is wrong with them.
 *
 * The row's `file` is the key rather than the module's path, so the file name is no second spelling
 * to keep in step. A module that exports no `{ file, lines, setups }` row, or one naming a suite
 * another module already named, is answered as a problem carrying the path that wrote it: a
 * hand-written row is the one place a typo can reach this gate, and a missing row would otherwise
 * surface as an unrelated unnamed suite over the bar.
 */
async function readLedger(): Promise<{ named: Record<string, NamedSuite>; problems: string[] }> {
	const named: Record<string, NamedSuite> = {};
	const problems: string[] = [];
	for (const path of sourceFiles(LEDGER_DIR)) {
		// Each module in this directory is written to export one `row`; the shape is checked below,
		// so the cast names only that, and a module that breaks it is a problem rather than a skip.
		const module = (await import(pathToFileURL(path).href)) as { row?: unknown };
		const row: Partial<LedgerRow> | undefined = asRecord(module.row) as Partial<LedgerRow> | undefined;
		const where = relative(path);
		const file = row?.file;
		if (typeof file !== "string" || typeof row?.lines !== "number" || typeof row?.setups !== "number") {
			problems.push(`${where} exports no { file, lines, setups } row`);
			continue;
		}
		if (named[file] !== undefined) {
			problems.push(`${where} names ${file}, which another module already names`);
			continue;
		}
		named[file] = { lines: row.lines, setups: row.setups };
	}
	return { named, problems };
}

const ledger = await readLedger();

/** Every declared suite past the bar, at its height and its world count: debt, and both only fall. */
const LONG_SUITES: Readonly<Record<string, NamedSuite>> = ledger.named;

/**
 * The ceiling the named suites' heights must stay under.
 *
 * The check is `namedTotal(LONG_SUITES) <= LONG_SUITE_TOTAL`, so this is a ceiling above the entries'
 * sum rather than the sum itself: the room between the two is spent when a recorded height grows, and
 * a split is what lowers the ceiling itself. A row leaves this table when its suite falls back under
 * the bar — the goal refactor `64ef1fecb` took two that way, and the ceiling did not move with them —
 * while `staleEntries` fails a row whose suite fits again, so the table cannot keep one quietly.
 *
 * No count is written here on purpose: the two numbers that matter are the constant below and the sum
 * of the table above, and a third would be one nobody recomputes. The setups need no total of their
 * own for the same reason in the other direction: a row may not be added unless its height fits under
 * this ceiling, so the row set is already locked by the lines, and every count in it is recorded
 * exactly and may only fall.
 */
const LONG_SUITE_TOTAL = 46183;

const named = Object.entries(LONG_SUITES).sort(([left], [right]) => left.localeCompare(right));

/** One fact about a suite — its height, or its setups — injectable so a check runs on a fixture. */
type FactOf = (file: string) => number;

/** A table of named suites as the one ratchet reads it, over the one fact a check is about. */
function rowsFor(named: Readonly<Record<string, NamedSuite>>, fact: "lines" | "setups"): Row[] {
	return Object.entries(named).map(([key, entry]) => ({ key, height: entry[fact] }));
}

/** What the scan answers for the keys a table names, so a row's drift is read against the tree. */
function heightsFor(files: Iterable<string>, sizeOf: FactOf): Heights {
	return new Map([...files].map((file) => [file, sizeOf(file)]));
}

/** Suites past the bar with no entry, which is how a new oversized suite is written. */
function unnamedSuites(
	suites: readonly string[],
	sizeOf: FactOf,
	named: Readonly<Record<string, NamedSuite>>,
): string[] {
	const heights = heightsFor(suites, sizeOf);
	return over(rowsFor(named, "lines"), heights, SUITE_BAR).map(
		(file) => `${file}: ${sizeOf(file)} lines; split it by capability, or name it in LONG_SUITES`,
	);
}

/** Entries whose file no longer measures what the entry claims. */
function driftedHeights(named: Readonly<Record<string, NamedSuite>>, sizeOf: FactOf): string[] {
	return drifted(rowsFor(named, "lines"), heightsFor(Object.keys(named), sizeOf), "exact").map(
		(file) => `${file}: named ${named[file]?.lines ?? 0}, file ${sizeOf(file)}; split the suite, then lower the number`,
	);
}

/**
 * Entries whose suite no longer holds the worlds the entry claims.
 *
 * A suite that gains a capability group gained a second world in one file, which is the fact a split
 * answers; a suite that loses one was split, and the entry says how much is left to do.
 */
function driftedSetups(named: Readonly<Record<string, NamedSuite>>, setupsOf: FactOf): string[] {
	return drifted(rowsFor(named, "setups"), heightsFor(Object.keys(named), setupsOf), "exact").map(
		(file) =>
			`${file}: named ${named[file]?.setups ?? 0} setups, file ${setupsOf(file)}; a split is what lowers this, never a raised number`,
	);
}

/** Entries for a suite that is gone, undeclared, or back under the bar. */
function staleEntries(
	named: Readonly<Record<string, NamedSuite>>,
	declared: ReadonlySet<string>,
	sizeOf: FactOf,
): string[] {
	const staleRows = stale(rowsFor(named, "lines"), heightsFor(Object.keys(named), sizeOf), SUITE_BAR);
	const undeclared = Object.keys(named).filter((file) => !declared.has(file) || (named[file]?.lines ?? 0) <= SUITE_BAR);
	return [...new Set([...staleRows, ...undeclared])].map(
		(file) => `${file}: named ${named[file]?.lines ?? 0}; delete the entry, the suite fits the bar again or is gone`,
	);
}

/** The named suites' total, which only a split may move. */
function namedTotal(named: Readonly<Record<string, NamedSuite>>): number {
	return total(rowsFor(named, "lines"));
}

describe("suite sizes", () => {
	test("the ledger reads as one well-shaped row per module", () => {
		expect(
			ledger.problems,
			"a ledger module exports one `{ file, lines, setups }` row, and no two name one suite",
		).toEqual([]);
	});

	test("a suite past the bar is named at its height", () => {
		expect(
			unnamedSuites(allSuites(), lineCount, LONG_SUITES),
			"a suite past the bar is a split, or a named debt",
		).toEqual([]);
	});

	test("a named suite keeps its own height", () => {
		// A height above the file would let a few new lines through, which is the growth this
		// gate exists to stop; a height below it would pass while the file shrank.
		expect(driftedHeights(LONG_SUITES, lineCount)).toEqual([]);
	});

	test("a named suite keeps its own world count", () => {
		expect(driftedSetups(LONG_SUITES, setupsOf), "a second world is the split signal, not a number to raise").toEqual(
			[],
		);
	});

	test("the named suites cannot grow in total", () => {
		expect(namedTotal(LONG_SUITES), "the named suites may only fall; split one to lower this").toBeLessThanOrEqual(
			LONG_SUITE_TOTAL,
		);
	});

	test("LONG_SUITES carries no stale entry", () => {
		expect(staleEntries(LONG_SUITES, new Set(allSuites()), lineCount)).toEqual([]);
	});

	test("the ledger is the whole list, and the tree it reads is the one it expects", () => {
		const suites = allSuites();
		// Both halves are read. A list that stopped reaching the checks above would make every one
		// of them vacuous, and the root half is the one that was missing (#746).
		expect(declaredRootSuites().length, "the root contracts are measured too").toBeGreaterThan(30);
		expect(suites.length).toBeGreaterThan(400);
		expect(suites.filter((file) => lineCount(file) > SUITE_BAR)).toHaveLength(named.length);
		expect(named.length).toBeGreaterThan(45);
	});
});

/** Sizes the fixture checks below read, keyed by `file`; anything else does not exist. */
const sizes =
	(byFile: Record<string, number>): FactOf =>
	(file) =>
		byFile[file] ?? 0;

describe("the suite-size checks", () => {
	test("fails an oversized suite with no entry", () => {
		const violations = unnamedSuites(
			["extensions/a/big.test.ts"],
			sizes({ "extensions/a/big.test.ts": SUITE_BAR + 1 }),
			{},
		);
		expect(violations).toHaveLength(1);
		expect(violations[0]).toContain("split it by capability");
	});

	test("passes a suite at the bar, which is the bar and not a rounding", () => {
		expect(unnamedSuites(["extensions/a/at.test.ts"], sizes({ "extensions/a/at.test.ts": SUITE_BAR }), {})).toEqual([]);
	});

	test("fails one added line, and fails a shrink that was not recorded", () => {
		const entry = { "extensions/a/big.test.ts": { lines: 500, setups: 2 } };
		const grew = driftedHeights(entry, sizes({ "extensions/a/big.test.ts": 501 }));
		const shrank = driftedHeights(entry, sizes({ "extensions/a/big.test.ts": 499 }));
		expect(grew).toHaveLength(1);
		expect(grew[0]).toContain("named 500, file 501");
		expect(shrank).toHaveLength(1);
	});

	test("fails a suite holding a world its entry does not name, and one that lost the world it named", () => {
		// Both directions: a file that gained a capability group is the split this gate asks for,
		// and a file that lost one was split without the row being lowered.
		const entry = { "extensions/a/big.test.ts": { lines: 500, setups: 3 } };
		const gained = driftedSetups(entry, sizes({ "extensions/a/big.test.ts": 4 }));
		const lost = driftedSetups(entry, sizes({ "extensions/a/big.test.ts": 2 }));
		expect(gained).toHaveLength(1);
		expect(gained[0]).toContain("named 3 setups, file 4");
		expect(gained[0]).toContain("a split is what lowers this");
		expect(lost).toHaveLength(1);
	});

	test("passes a suite whose worlds and height both match", () => {
		const entry = { "extensions/a/big.test.ts": { lines: 500, setups: 3 } };
		expect(driftedSetups(entry, sizes({ "extensions/a/big.test.ts": 3 }))).toEqual([]);
		expect(driftedHeights(entry, sizes({ "extensions/a/big.test.ts": 500 }))).toEqual([]);
	});

	test("fails an entry for a suite that is gone or back under the bar", () => {
		const declared = new Set(["extensions/a/fits.test.ts"]);
		const gone = staleEntries({ "extensions/a/gone.test.ts": { lines: 500, setups: 2 } }, declared, sizes({}));
		const fits = staleEntries(
			{ "extensions/a/fits.test.ts": { lines: 500, setups: 2 } },
			declared,
			sizes({ "extensions/a/fits.test.ts": SUITE_BAR }),
		);
		expect(gone).toHaveLength(1);
		expect(fits).toHaveLength(1);
	});

	test("holds the total to the sum of the heights, so only a split lowers it", () => {
		expect(
			namedTotal({
				a: { lines: 500, setups: 2 },
				b: { lines: 600, setups: 4 },
			}),
		).toBe(1_100);
	});
});
