/**
 * Where a note sits: the block its quote came from, or its section's heading.
 *
 * The placement is derived, so these cases are about what the derivation promises rather than about a
 * stored anchor: the block whose words still hold the quote, the opening of a quote that was clipped or
 * that spans a block, the section's heading when the words are gone, and no line at all when the body
 * lost the section. And two sections holding the same words: the note names one, so it lands there.
 */

import { describe, expect, test } from "bun:test";
import type { PlanNote } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import { briefNotes, placeNotes } from "./notes.ts";

/** A note as the page files one, over the fields a placement reads. */
function note(section: string, quote?: string): PlanNote {
	return {
		at: "2026-12-09T10:00:00.000Z",
		section,
		text: "say more",
		...(quote === undefined ? {} : { quote }),
	};
}

const BODY = [
	"# Add rate limiting",
	"",
	"## Goal",
	"",
	"The API answers 429 with a retry budget.",
	"",
	"- the burst case is not covered",
	"",
	"## Risks",
	"",
	"- a burst retries forever",
	"",
	"## Steps",
	"",
	"1. Add the bucket",
].join("\n");

/** The 0-based line of the first line of `text` in the body. */
function lineOf(text: string): number {
	return BODY.split("\n").indexOf(text);
}

describe("a note is placed by its section and its quote", () => {
	test("a quote lands on the block that holds it", () => {
		const [placed] = placeNotes(BODY, [note("outcome", "The API answers 429")]);
		expect(placed?.line).toBe(lineOf("The API answers 429 with a retry budget."));
	});

	test("a quote the page rendered still lands, though the source carries the markup", () => {
		const body = BODY.replace("The API answers 429", "The **API** answers 429");
		const [placed] = placeNotes(body, [note("outcome", "The API answers 429 with a retry budget.")]);
		expect(placed?.line).toBe(lineOf("The API answers 429 with a retry budget."));
	});

	test("a quote that spans two blocks lands on the first block that opens it", () => {
		const [placed] = placeNotes(BODY, [
			note("outcome", "The API answers 429 with a retry budget. the burst case is not covered"),
		]);
		expect(placed?.line).toBe(lineOf("The API answers 429 with a retry budget."));
	});

	test("a note with no quote is about the section, so it hangs on its heading", () => {
		const [placed] = placeNotes(BODY, [note("risks")]);
		expect(placed?.line).toBe(lineOf("## Risks"));
	});

	test("a quote whose words are gone falls to the heading, and the note keeps its quote", () => {
		const [placed] = placeNotes(BODY, [note("outcome", "a claim this plan no longer makes")]);
		expect(placed?.line).toBe(lineOf("## Goal"));
		expect(placed?.note.quote).toBe("a claim this plan no longer makes");
	});

	test("the same words in two sections land on the one the note names", () => {
		const body = BODY.replace("## Steps", "## Steps\n\n- the burst case is covered");
		const [outcome] = placeNotes(body, [note("outcome", "the burst case")]);
		const [steps] = placeNotes(body, [note("steps", "the burst case")]);
		expect(outcome?.line).toBe(lineOf("- the burst case is not covered"));
		expect(steps?.line).toBe(body.split("\n").indexOf("- the burst case is covered"));
	});

	test("a section the body has lost leaves the note unplaced rather than guessed at", () => {
		const [placed] = placeNotes(BODY, [note("verification", "Ten pass")]);
		expect(placed?.line).toBeUndefined();
		expect(placed?.note.section).toBe("verification");
	});

	test("no notes is no work, and the order a page wrote them in is kept", () => {
		expect(placeNotes(BODY, [])).toEqual([]);
		const placed = placeNotes(BODY, [note("steps", "Add the bucket"), note("outcome", "The API answers 429")]);
		expect(placed.map((entry) => entry.note.section)).toEqual(["steps", "outcome"]);
		expect(placed[1]?.line).toBe(lineOf("The API answers 429 with a retry budget."));
	});
});

describe("the brief a model reads", () => {
	test("keeps a note's lines, indented under its instant", () => {
		const brief = briefNotes([
			{
				at: "2026-12-09T10:00:00.000Z",
				section: "outcome",
				text: "first line\nsecond line\nthird line",
			},
		]);
		expect(brief).toContain("2026-12-09T10:00:00.000Z first line\n  second line\n  third line");
		// One line per note stays exactly the line it was before notes could carry lines.
		const single = briefNotes([
			{ at: "2026-12-09T10:00:00.000Z", section: "outcome", text: "say more", resolved: true },
		]);
		expect(single).toContain("2026-12-09T10:00:00.000Z say more (resolved)");
	});
});
