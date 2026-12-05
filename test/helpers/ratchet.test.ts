/**
 * The ratchet's own cases: the boundaries the four budgets lean on.
 *
 * Every consumer's suite already proves its table against its tree; these prove the comparison those
 * tables share, on fixtures, so the two modes and the three questions cannot drift under a consumer
 * that happens to be green. The boundaries are the ones that matter: a key exactly on a bar, one line
 * over it, and — for `exact` — a line lost as well as a line gained.
 */

import { describe, expect, test } from "bun:test";
import { drifted, type Heights, over, rowsFrom, stale, total } from "./ratchet.ts";

/** A scan as a case hands one in: keys and their heights, and nothing else. */
function heightsOf(byKey: Record<string, number>): Heights {
	return new Map(Object.entries(byKey));
}

describe("rows", () => {
	test("reads a table of counts, and leaves a row with a reason to the consumer that has one", () => {
		expect(rowsFrom({ "a/b.ts": 7, "c/d.ts": 9 })).toEqual([
			{ key: "a/b.ts", height: 7 },
			{ key: "c/d.ts", height: 9 },
		]);
		expect(rowsFrom({})).toEqual([]);
	});
});

describe("over", () => {
	test("passes a key on the bar, which is a ceiling and not a shelf", () => {
		expect(over([], heightsOf({ "a/b.ts": 600 }), 600)).toEqual([]);
	});

	test("fails a key past the bar that no row names", () => {
		expect(over([], heightsOf({ "a/b.ts": 601 }), 600)).toEqual(["a/b.ts"]);
	});

	test("passes a key past the bar that a row names, and names only the keys that must fit", () => {
		const rows = rowsFrom({ "a/over.ts": 601 });
		expect(over(rows, heightsOf({ "a/over.ts": 601, "a/also.ts": 602 }), 600)).toEqual(["a/also.ts"]);
	});
});

describe("drifted", () => {
	test("fails a named height in both directions, because a height is exact", () => {
		const rows = rowsFrom({ "a/b.ts": 500 });
		expect(drifted(rows, heightsOf({ "a/b.ts": 501 }), "exact")).toHaveLength(1);
		expect(drifted(rows, heightsOf({ "a/b.ts": 499 }), "exact")).toHaveLength(1);
		expect(drifted(rows, heightsOf({ "a/b.ts": 500 }), "exact")).toEqual([]);
	});

	test("fails only a rise under a budget, so a consumer that shrank needs no edit", () => {
		const rows = rowsFrom({ board: 60 });
		expect(drifted(rows, heightsOf({ board: 61 }), "atMost")).toEqual(["board"]);
		expect(drifted(rows, heightsOf({ board: 59 }), "atMost")).toEqual([]);
		expect(drifted(rows, heightsOf({ board: 60 }), "atMost")).toEqual([]);
	});

	test("fails a row whose key the tree no longer holds, in either mode", () => {
		expect(drifted(rowsFrom({ "a/gone.ts": 700 }), heightsOf({}), "exact")).toEqual(["a/gone.ts"]);
		expect(drifted(rowsFrom({ gone: 7 }), heightsOf({}), "atMost")).toEqual(["gone"]);
	});
});

describe("stale", () => {
	test("fails a row back on the bar, and one whose key is gone", () => {
		const rows = rowsFrom({ "a/fits.ts": 600, "a/gone.ts": 700, "a/over.ts": 701 });
		expect(stale(rows, heightsOf({ "a/fits.ts": 600, "a/over.ts": 701 }), 600)).toEqual(["a/fits.ts", "a/gone.ts"]);
	});

	test("keeps a row still over the bar", () => {
		expect(stale(rowsFrom({ "a/over.ts": 701 }), heightsOf({ "a/over.ts": 701 }), 600)).toEqual([]);
	});
});

describe("total", () => {
	test("sums the named heights, so a table's ceiling is a number and not a sum of two guesses", () => {
		expect(total(rowsFrom({ "a/b.ts": 955, "c/d.ts": 616 }))).toBe(1571);
		expect(total([])).toBe(0);
	});
});
