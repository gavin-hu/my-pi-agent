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
 * The count is static and the cases are not: a suite is often table-driven, so lines stand
 * in for the doc's "or 40 tests" half, and the fan-out it would take to count cases is not
 * worth a second number.
 */

import { describe, expect, test } from "bun:test";
import { lineCount } from "./helpers/scan.ts";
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

/** Every declared suite past the bar, at its height: debt, and a height only falls. */
const LONG_SUITES: Record<string, number> = {
	"extensions/board/card-gates.test.ts": 419,
	"extensions/board/context.test.ts": 423,
	"extensions/board/page.test.ts": 520,
	"extensions/board/view/behaviour.test.ts": 727,
	"extensions/board/view/pages.test.ts": 617,
	"extensions/bytefly/block/block.test.ts": 561,
	"extensions/bytefly/chrome.test.ts": 1185,
	"extensions/bytefly/doctor/doctor.test.ts": 511,
	"extensions/bytefly/footer/footer.test.ts": 2031,
	"extensions/bytefly/notify/notify.test.ts": 424,
	"extensions/bytefly/panel/model.test.ts": 427,
	"extensions/bytefly/update/update.test.ts": 1171,
	"extensions/file-browse/files/files.test.ts": 731,
	"extensions/file-browse/transport/router.test.ts": 850,
	"extensions/file-browse/view/pages.test.ts": 1205,
	"extensions/plan/web-page.test.ts": 408,
	"extensions/file-read/tool.test.ts": 678,
	"extensions/goal/extension.test.ts": 706,
	"extensions/goal/tools.test.ts": 792,
	"extensions/memory/store.test.ts": 655,
	"extensions/memory/view/memory-picker.test.ts": 406,
	"extensions/plan/feedback.test.ts": 499,
	"extensions/plan/plans.test.ts": 1152,
	"extensions/plan/tools.test.ts": 1584,
	// The plan's steps suite crossed 400 when the formatter expanded the promise fixtures; it
	// waits on the record suite that will take its parse cases.
	"extensions/plan/steps.test.ts": 413,
	"extensions/plan/tui.test.ts": 469,
	"extensions/plan/web-behaviour.test.ts": 412,
	"extensions/plan/web-session.test.ts": 417,
	"extensions/question/view/question-screen.test.ts": 665,
	"extensions/rewind/state/runtime.test.ts": 909,
	"extensions/rewind/transport/store.test.ts": 628,
	"extensions/board/extension.test.ts": 402,
	"extensions/session-bus/runtime.test.ts": 942,
	"extensions/subagent/agents.test.ts": 421,
	"extensions/subagent/extension.test.ts": 511,
	"extensions/subagent/render.test.ts": 578,
	"extensions/subagent/run.test.ts": 452,
	"extensions/web-access/fetch/fetch.test.ts": 1097,
	"extensions/web-access/search/search.test.ts": 975,
	"extensions/worktree/flow.test.ts": 825,
	"extensions/worktree/git.test.ts": 845,
	"lib/workflow/rules.test.ts": 661,
	"lib/workflow/signs.test.ts": 406,
	// `session.test.ts` left this ledger by splitting its `who` cases into `who.test.ts` (#915):
	// the reset gave that question a second row to consider, and one suite asked it twice.
	"lib/workflow/door.test.ts": 604,
	"lib/workflow/view.test.ts": 414,
	"lib/host/requirements.test.ts": 680,
	// 657 -> 610: the `createRolePolicy` cases left with the role table they proved; the modes
	// those doors now belong to are proved in `test/effects.test.ts`, record by record.
	"lib/host/platform.test.ts": 610,
	// 1245 -> 1125: the status controller's lifecycle moved to its own suite when a
	// navigation case here needed room (#947); the split lands the pair of keys once, so the
	// entry falls rather than the number being raised.
	"lib/tui/interaction.test.ts": 1110,
	"lib/tui/layout.test.ts": 502,
	"lib/web/web.test.ts": 653,
	"scripts/screenshots.test.ts": 683,
	"extensions/wechat/bridge.test.ts": 1180,
	"extensions/wechat/commands/commands.test.ts": 760,
	"extensions/wechat/conversation/turn.test.ts": 529,
	"extensions/wechat/transport/client.test.ts": 691,
	// The root contracts, measured from #746 on. Each grew while the bar read only the suites
	// beside an extension, and `tool-render` reaching 503 is the proof that silence was not safe:
	// this card split it, which is why there is no entry for it here.
	// `test/layering.test.ts` is one suite by necessity: the ladder, the surface rule, the public
	// modules and the request matrix are one question — which edge is allowed — asked four ways.
	"test/layering.test.ts": 519,
	"test/dependencies.test.ts": 629,
	"test/release.test.ts": 633,
	"test/settings-coverage.test.ts": 500,
	"test/shared-helpers.test.ts": 628,
	"test/site-docs.test.ts": 808,
	"test/theme.test.ts": 560,
	"test/wait-budget.test.ts": 489,
};

/**
 * The named suites' total, written down so only a split can move it.
 *
 * 43,485 was the ceiling for the declared suites; the seven root contracts named below it are
 * 4,274 more. The ledger measures 41,711 + 4,274 = 45,985 against the 46,272 below, and the
 * 287-line gap is history rather than permission — a split lowers the ceiling, and nothing raises
 * it again. `extensions/plan/commands.test.ts` left this table when its store's words moved to
 * `plans-command.test.ts`, which took 515 off it (#1105); it had come down 48 before that when its
 * runtime double moved to `test/helpers/plan-command.ts` (#862), and the `any` ban's pass took 124
 * more off it.
 */
const LONG_SUITE_TOTAL = 46272;

const named = Object.entries(LONG_SUITES).sort(([left], [right]) => left.localeCompare(right));

/** A suite's size, injectable so each check can be exercised on a fixture rather than the tree. */
type SizeOf = (file: string) => number;

/** Suites past the bar with no entry, which is how a new oversized suite is written. */
function unnamedSuites(suites: readonly string[], sizeOf: SizeOf, named: Readonly<Record<string, number>>): string[] {
	return suites
		.filter((file) => sizeOf(file) > SUITE_BAR && named[file] === undefined)
		.map((file) => `${file}: ${sizeOf(file)} lines; split it by capability, or name it in LONG_SUITES`);
}

/** Entries whose file no longer measures what the entry claims. */
function driftedHeights(named: Readonly<Record<string, number>>, sizeOf: SizeOf): string[] {
	return Object.entries(named)
		.filter(([file, lines]) => sizeOf(file) !== lines)
		.map(([file, lines]) => `${file}: named ${lines}, file ${sizeOf(file)}; split the suite, then lower the number`);
}

/** Entries for a suite that is gone, undeclared, or back under the bar. */
function staleEntries(
	named: Readonly<Record<string, number>>,
	declared: ReadonlySet<string>,
	sizeOf: SizeOf,
): string[] {
	return Object.entries(named)
		.filter(([file, lines]) => !declared.has(file) || lines <= SUITE_BAR || sizeOf(file) <= SUITE_BAR)
		.map(([file, lines]) => `${file}: named ${lines}; delete the entry, the suite fits the bar again or is gone`);
}

/** The named suites' total, which only a split may move. */
function namedTotal(named: Readonly<Record<string, number>>): number {
	return Object.values(named).reduce((sum, lines) => sum + lines, 0);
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
	(byFile: Record<string, number>): SizeOf =>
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
		const grew = driftedHeights({ "extensions/a/big.test.ts": 500 }, sizes({ "extensions/a/big.test.ts": 501 }));
		const shrank = driftedHeights({ "extensions/a/big.test.ts": 500 }, sizes({ "extensions/a/big.test.ts": 499 }));
		expect(grew).toHaveLength(1);
		expect(grew[0]).toContain("named 500, file 501");
		expect(shrank).toHaveLength(1);
	});

	test("fails an entry for a suite that is gone or back under the bar", () => {
		const declared = new Set(["extensions/a/fits.test.ts"]);
		const gone = staleEntries({ "extensions/a/gone.test.ts": 500 }, declared, sizes({}));
		const fits = staleEntries(
			{ "extensions/a/fits.test.ts": 500 },
			declared,
			sizes({ "extensions/a/fits.test.ts": SUITE_BAR }),
		);
		expect(gone).toHaveLength(1);
		expect(fits).toHaveLength(1);
	});

	test("holds the total to the sum of the heights, so only a split lowers it", () => {
		expect(namedTotal({ a: 500, b: 600 })).toBe(1_100);
	});
});
