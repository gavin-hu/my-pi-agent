/**
 * The suite-size bar, held as a ratchet.
 *
 * `test/README.md` asks for a suite under roughly 400 lines, split by capability once it
 * grows past that. Nothing read that line, so the suites past it were debt nobody could see.
 * Each one is named here at its exact line count, and the entries are debt rather than
 * blessings: a `LONG_MODULES` entry claims one responsibility keeps a module whole, while an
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

import { describe, expect, test } from "bun:test";
import { lineCount, textOf } from "./helpers/scan.ts";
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

/** Every declared suite past the bar, at its height and its world count: debt, and both only fall. */
const LONG_SUITES: Record<string, NamedSuite> = {
	"extensions/board/card-gates.test.ts": { lines: 413, setups: 3 },
	"extensions/board/context.test.ts": { lines: 423, setups: 3 },
	"extensions/board/page.test.ts": { lines: 515, setups: 6 },
	"extensions/board/view/behaviour.test.ts": { lines: 695, setups: 1 },
	"extensions/board/view/pages.test.ts": { lines: 610, setups: 3 },
	"extensions/bytefly/block/block.test.ts": { lines: 561, setups: 8 },
	"extensions/bytefly/chrome.test.ts": { lines: 1185, setups: 16 },
	"extensions/bytefly/doctor/doctor.test.ts": { lines: 511, setups: 12 },
	"extensions/bytefly/footer/footer.test.ts": { lines: 2031, setups: 17 },
	"extensions/bytefly/notify/notify.test.ts": { lines: 424, setups: 10 },
	"extensions/bytefly/panel/model.test.ts": { lines: 427, setups: 2 },
	"extensions/bytefly/update/update.test.ts": { lines: 1171, setups: 20 },
	"extensions/file-browse/files/files.test.ts": { lines: 731, setups: 10 },
	"extensions/file-browse/transport/router.test.ts": { lines: 850, setups: 8 },
	"extensions/file-browse/view/pages.test.ts": { lines: 1202, setups: 18 },
	"extensions/plan/web-page.test.ts": { lines: 407, setups: 7 },
	"extensions/file-read/tool.test.ts": { lines: 599, setups: 12 },
	"extensions/memory/store.test.ts": { lines: 655, setups: 11 },
	"extensions/memory/view/memory-picker.test.ts": { lines: 406, setups: 6 },
	"extensions/plan/feedback.test.ts": { lines: 499, setups: 5 },
	"extensions/plan/plans.test.ts": { lines: 1152, setups: 17 },
	"extensions/plan/tools.test.ts": { lines: 1355, setups: 6 },
	// The plan's steps suite crossed 400 when the formatter expanded the promise fixtures; it
	// waits on the record suite that will take its parse cases.
	"extensions/plan/steps.test.ts": { lines: 413, setups: 7 },
	"extensions/plan/tui.test.ts": { lines: 469, setups: 6 },
	"extensions/plan/web-behaviour.test.ts": { lines: 412, setups: 1 },
	"extensions/plan/web-session.test.ts": { lines: 417, setups: 1 },
	"extensions/question/view/question-screen.test.ts": { lines: 665, setups: 9 },
	"extensions/rewind/state/runtime.test.ts": { lines: 909, setups: 9 },
	"extensions/rewind/transport/store.test.ts": { lines: 628, setups: 8 },
	"extensions/session-bus/runtime.test.ts": { lines: 941, setups: 12 },
	"extensions/subagent/agents.test.ts": { lines: 421, setups: 11 },
	"extensions/subagent/extension.test.ts": { lines: 511, setups: 14 },
	"extensions/subagent/render.test.ts": { lines: 578, setups: 3 },
	"extensions/subagent/run.test.ts": { lines: 452, setups: 3 },
	"extensions/web-access/fetch/fetch.test.ts": { lines: 918, setups: 15 },
	"extensions/web-access/search/search.test.ts": { lines: 840, setups: 16 },
	"extensions/worktree/flow.test.ts": { lines: 825, setups: 11 },
	"extensions/worktree/git.test.ts": { lines: 845, setups: 14 },
	"lib/workflow/rules.test.ts": { lines: 590, setups: 9 },
	// `session.test.ts` left this ledger by splitting its `who` cases into `who.test.ts` (#915):
	// the reset gave that question a second row to consider, and one suite asked it twice.
	"lib/workflow/door.test.ts": { lines: 603, setups: 7 },
	"lib/workflow/view.test.ts": { lines: 414, setups: 1 },
	"lib/host/requirements.test.ts": { lines: 680, setups: 15 },
	// 657 -> 610: the `createRolePolicy` cases left with the role table they proved; the modes
	// those doors now belong to are proved in `test/effects.test.ts`, record by record.
	"lib/host/platform.test.ts": { lines: 583, setups: 15 },
	// 1245 -> 1125: the status controller's lifecycle moved to its own suite when a
	// navigation case here needed room (#947); the split lands the pair of keys once, so the
	// entry falls rather than the number being raised.
	"lib/tui/interaction.test.ts": { lines: 1110, setups: 16 },
	"lib/tui/layout.test.ts": { lines: 502, setups: 12 },
	"lib/web/web.test.ts": { lines: 639, setups: 8 },
	"scripts/screenshots.test.ts": { lines: 683, setups: 13 },
	"extensions/wechat/bridge.test.ts": { lines: 1180, setups: 8 },
	"extensions/wechat/commands/commands.test.ts": { lines: 760, setups: 13 },
	"extensions/wechat/conversation/turn.test.ts": { lines: 529, setups: 1 },
	"extensions/wechat/transport/client.test.ts": { lines: 691, setups: 15 },
	// The root contracts, measured from #746 on. Each grew while the bar read only the suites
	// beside an extension, and `tool-render` reaching 503 is the proof that silence was not safe:
	// this card split it, which is why there is no entry for it here.
	// `test/layering.test.ts` is one suite by necessity: the ladder, the surface rule, the public
	// modules and the request matrix are one question — which edge is allowed — asked four ways.
	"test/layering.test.ts": { lines: 518, setups: 2 },
	"test/dependencies.test.ts": { lines: 627, setups: 3 },
	"test/release.test.ts": { lines: 601, setups: 6 },
	"test/settings-coverage.test.ts": { lines: 493, setups: 2 },
	"test/shared-helpers.test.ts": { lines: 628, setups: 1 },
	"test/site-docs.test.ts": { lines: 808, setups: 10 },
	"test/theme.test.ts": { lines: 560, setups: 3 },
	"test/wait-budget.test.ts": { lines: 489, setups: 5 },
};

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

/** Suites past the bar with no entry, which is how a new oversized suite is written. */
function unnamedSuites(
	suites: readonly string[],
	sizeOf: FactOf,
	named: Readonly<Record<string, NamedSuite>>,
): string[] {
	return suites
		.filter((file) => sizeOf(file) > SUITE_BAR && named[file] === undefined)
		.map((file) => `${file}: ${sizeOf(file)} lines; split it by capability, or name it in LONG_SUITES`);
}

/** Entries whose file no longer measures what the entry claims. */
function driftedHeights(named: Readonly<Record<string, NamedSuite>>, sizeOf: FactOf): string[] {
	return Object.entries(named)
		.filter(([file, entry]) => sizeOf(file) !== entry.lines)
		.map(
			([file, entry]) => `${file}: named ${entry.lines}, file ${sizeOf(file)}; split the suite, then lower the number`,
		);
}

/**
 * Entries whose suite no longer holds the worlds the entry claims.
 *
 * A suite that gains a capability group gained a second world in one file, which is the fact a split
 * answers; a suite that loses one was split, and the entry says how much is left to do.
 */
function driftedSetups(named: Readonly<Record<string, NamedSuite>>, setupsOf: FactOf): string[] {
	return Object.entries(named)
		.filter(([file, entry]) => setupsOf(file) !== entry.setups)
		.map(
			([file, entry]) =>
				`${file}: named ${entry.setups} setups, file ${setupsOf(file)}; a split is what lowers this, never a raised number`,
		);
}

/** Entries for a suite that is gone, undeclared, or back under the bar. */
function staleEntries(
	named: Readonly<Record<string, NamedSuite>>,
	declared: ReadonlySet<string>,
	sizeOf: FactOf,
): string[] {
	return Object.entries(named)
		.filter(([file, entry]) => !declared.has(file) || entry.lines <= SUITE_BAR || sizeOf(file) <= SUITE_BAR)
		.map(([file, entry]) => `${file}: named ${entry.lines}; delete the entry, the suite fits the bar again or is gone`);
}

/** The named suites' total, which only a split may move. */
function namedTotal(named: Readonly<Record<string, NamedSuite>>): number {
	return Object.values(named).reduce((sum, entry) => sum + entry.lines, 0);
}

describe("suite sizes", () => {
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
		expect(named.length).toBeGreaterThan(50);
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
