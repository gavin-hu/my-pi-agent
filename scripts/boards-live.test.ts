/**
 * The live sweep's report: each height's misses under its own height.
 *
 * `bun run verify:boards` needs tmux and a terminal, so the gate cannot run it — but the report is
 * a pure reading of the runs, and the defect this covers was in it: one `misses` array was declared
 * for the whole sweep and appended per height, so a miss at 36 rows was printed again under 24 and
 * under 18 and the count climbed 4 → 9 → 14. The exit code was right; the attribution was not, and
 * a reader chasing "14 misses at 18 rows" would have been chasing 4 misses three times.
 */

import { describe, expect, test } from "bun:test";
import { anyMissed, reportOf, type Run } from "./boards-live.ts";

/** A run at one height, with the misses a case states. */
function run(rows: number, misses: string[] = []): Run {
	return { rows, misses };
}

describe("the live sweep's report", () => {
	test("a clean run prints one line per height and no list", () => {
		expect(reportOf([run(36), run(24), run(18)])).toEqual([
			"36 rows: every board ends on its rule",
			"24 rows: every board ends on its rule",
			"18 rows: every board ends on its rule",
		]);
	});

	test("a height's misses print under its own height, once", () => {
		const lines = reportOf([run(36, ["plans place 1: no closing rule"]), run(24), run(18)]);
		expect(lines).toEqual([
			"36 rows: 1 miss(es)",
			"24 rows: every board ends on its rule",
			"18 rows: every board ends on its rule",
			"36 rows missed:",
			"  plans place 1: no closing rule",
		]);
	});

	test("two heights never swap or repeat their lists", () => {
		// The defect's shape: the 24-row block used to carry the 36-row miss as well, because both
		// heights appended to one array.
		const lines = reportOf([
			run(36, ["jobs place 2: the hint row is missing"]),
			run(24, ["plans place 1: no closing rule"]),
		]);
		expect(lines.indexOf("  jobs place 2: the hint row is missing")).toBeLessThan(
			lines.indexOf("  plans place 1: no closing rule"),
		);
		expect(lines.filter((line) => line.includes("jobs place 2"))).toHaveLength(1);
		expect(lines.slice(-2)).toEqual(["24 rows missed:", "  plans place 1: no closing rule"]);
	});

	test("anyMissed is true only when a height missed", () => {
		expect(anyMissed([run(36), run(24)])).toBe(false);
		expect(anyMissed([run(36), run(24, ["plans place 1: no closing rule"])])).toBe(true);
	});
});
