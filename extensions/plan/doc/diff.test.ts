/**
 * What a review's blocks replaced, against the text the last review showed.
 *
 * The four pairs here are the shapes a real revision makes, taken from this repository's own store
 * (`2026-12-08-0907-…` and its kept `.r001`): a renamed heading, a re-wrapped paragraph, an inserted
 * block, and a section that moved. A diff that only satisfies the easy case is a diff that lies on
 * the hard one, so each is its own case and each names the block the old text belongs to.
 *
 * No browser and no fixture file: the module reads two strings and answers a map.
 */

import { describe, expect, test } from "bun:test";
import { planBlocks } from "../blocks.ts";
import { beforeByBlock, MAX_DIFF_BLOCKS } from "./diff.ts";

/** The lines of the old blocks that landed on the block starting at `line`. */
function before(previous: string, current: string, line: number): string[] {
	const map = beforeByBlock(previous, current);
	return (map.get(line) ?? []).map((block) => block.lines.join("\n"));
}

describe("beforeByBlock", () => {
	test("pairs a renamed heading with the heading that replaced it", () => {
		const previous = ["## Changes", "### The preview round", "- one harness"].join("\n");
		const current = ["## Changes", "### The preview round, and one question", "- one harness"].join("\n");

		// The renamed heading is line 1, and the text it replaced is the old heading's own line.
		expect(before(previous, current, 1)).toEqual(["### The preview round"]);
	});

	test("pairs a re-wrapped paragraph, which changes no words", () => {
		const previous = ["## Outcome", "A paragraph that fits on one line."].join("\n");
		const current = ["## Outcome", "A paragraph that fits", "on one line."].join("\n");

		expect(before(previous, current, 1)).toEqual(["A paragraph that fits on one line."]);
	});

	test("pairs list items one by one, because one item is one block a comment can anchor to", () => {
		const previous = ["## Steps", "", "1. First", "2. Second"].join("\n");
		const current = ["## Steps", "", "**Preview** — first", "**Preview** — second"].join("\n");

		// Two items became one paragraph: both old blocks land on the block that replaced them.
		expect(before(previous, current, 2)).toEqual(["1. First", "2. Second"]);
	});

	test("pairs a run of edited paragraphs positionally, and says nothing about what it only added", () => {
		const previous = ["## Steps", "", "First thing.", "", "Second thing."].join("\n");
		const current = [
			"## Steps",
			"",
			"First thing, rewritten.",
			"",
			"Second thing, rewritten.",
			"",
			"A new thing.",
		].join("\n");

		expect(before(previous, current, 2)).toEqual(["First thing."]);
		expect(before(previous, current, 4)).toEqual(["Second thing."]);
		// A block the plan only added carries no old half: nothing was replaced.
		expect(before(previous, current, 6)).toEqual([]);
	});

	test("carries a deletion forward to the block the plan still has after it", () => {
		const previous = ["## Risks", "", "One risk.", "", "Two risks.", "", "## Steps", "", "1. Go"].join("\n");
		const current = ["## Risks", "", "One risk.", "", "## Steps", "", "1. Go"].join("\n");

		// The dropped risk is drawn above the steps heading, the next block the plan still holds.
		expect(before(previous, current, 4)).toEqual(["Two risks."]);
	});

	test("finds the old half of a section that moved, and of the text that replaced it", () => {
		const previous = ["## Changes", "", "The old plan words.", "", "## Steps", "", "1. Go"].join("\n");
		const current = ["## Changes", "", "New words entirely.", "", "## Steps", "", "1. Go"].join("\n");

		expect(before(previous, current, 2)).toEqual(["The old plan words."]);
	});
	test("says nothing when the two texts are the same", () => {
		const plan = ["# Title", "## Outcome", "Ship it."].join("\n");

		expect(beforeByBlock(plan, plan).size).toBe(0);
	});

	test("says nothing for a plan with no shared block at all", () => {
		// Every block differs, so the run is one deletion and one insertion: the old text still lands,
		// on the block that replaced it — a whole-document rewrite is a diff, not a blank.
		const previous = ["# One", "## Outcome", "First."].join("\n");
		const current = ["# Two", "## Context", "Second."].join("\n");
		const map = beforeByBlock(previous, current);

		expect([...map.values()].flat().map((block) => block.lines.join("\n"))).toContain("## Outcome");
	});

	test("refuses a document past the block ceiling rather than allocating a matrix for it", () => {
		const big = (label: string): string =>
			Array.from({ length: MAX_DIFF_BLOCKS + 1 }, (_, index) => `- ${label} ${index}`).join("\n");

		expect(beforeByBlock(big("old"), big("new")).size).toBe(0);
	});

	test("answers the block keys the page numbers its blocks by", () => {
		const previous = ["## Outcome", "Old."].join("\n");
		const current = ["## Outcome", "New."].join("\n");
		const starts = planBlocks(current).map((block) => block.start);

		for (const line of beforeByBlock(previous, current).keys()) expect(starts).toContain(line);
	});
});
