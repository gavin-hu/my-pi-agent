/**
 * What a review draws above the document, and what it no longer draws.
 *
 * A schema-2 plan *is* its sections, so the bands that used to repeat the promise block would be a
 * second copy of words the body already holds — the duplication the format ends. What is left to
 * draw is the one thing the body cannot say about itself: which sections a review expects and the
 * plan does not have. A schema-1 plan keeps its bands, because its block is machine text and the
 * bands are the only readable form of it.
 */

import { describe, expect, test } from "bun:test";
import { v1File } from "../../../../test/helpers/plan-files.ts";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { planReview, renderReview, scrollRow } from "../../../../test/helpers/plan-view.ts";
import { LEDGER_SCHEMA, renderLedger } from "./ledger.ts";

const BODY = [
	"# Add rate limiting",
	"",
	"## Goal",
	"The API answers 429 after ten a second per key.",
	"",
	"## Context",
	"`server.ts` has no per-client bound.",
	"",
	"## Contracts",
	"",
	"— none: no interface moves in this plan",
	"",
	"",
	"- Not renaming a header",
	"",
	"## Changes",
	"",
	"### API",
	"— list: the change is a list of edits",
	"",
	"",
	"- `GET /items` answers 429 after ten a second",
	"",
	"## Risks",
	"",
	"- A burst from one key is refused — the suite names the boundary",
	"",
	"## Verification",
	"",
	"— keeps: ten pass → ten still pass",
	"",
	"- [ ] Ten pass — run: `bun test test/limit.test.ts`",
	"",
	"## Steps",
	"",
	"- [ ] Add the bucket",
	"",
	"## Files",
	"",
	"- ~ `server.ts` — a bucket per client key",
].join("\n");

/** A schema-2 plan file, with an optional extra section appended. */
function schemaTwo(extra = ""): string {
	const body = extra === "" ? BODY : `${BODY}\n\n${extra}`;
	return `${body}\n\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 1, sections: {}, deviations: [] })}`;
}

/** The review's drawn lines, over a viewport tall enough to hold the whole body. */
function screenOf(content: string, rows = 80): string {
	return renderReview(planReview(content, { rows }).component, 100).join("\n");
}

describe("a schema-2 plan in the review", () => {
	test("draws the delta above the document, and repeats no section", () => {
		// The one band a schema-2 plan draws is the pair its opener declares; the sections below it are
		// the document's own, so no group restates a claim or an exclusion.
		const screen = screenOf(schemaTwo());
		expect(screen).toContain("PROMISE");
		expect(screen).toContain("keeps: ten pass → ten still pass");
		expect(screen).not.toContain("CHECKS");
		expect(screen).not.toContain("CONSIDERED");
	});

	test("names a required section a hand edit removed, and where it sits", () => {
		const screen = screenOf(schemaTwo());
		expect(screen).not.toContain("GAPS");

		// A hand edit, not a write: `## Risks` taken out of the file still opens, and the review
		// says so above the document rather than refusing to draw it.
		const edited = schemaTwo().replace(
			"## Risks\n\n- A burst from one key is refused — the suite names the boundary\n\n",
			"",
		);
		expect(screenOf(edited)).toContain("`## Risks` how it could go wrong and what would show it");
	});

	test("draws no gaps block when the plan holds every section", () => {
		const screen = screenOf(schemaTwo());
		expect(screen).not.toContain("GAPS");
	});

	test("still draws the document itself, in file order", () => {
		const screen = screenOf(schemaTwo());
		expect(screen).toContain("The API answers 429 after ten a second per key.");
		expect(screen).toContain("Add the bucket");
	});

	test("names the section it opens on, though the gap rows come first", () => {
		const row = scrollRow(planReview(schemaTwo(), { rows: 20 }).component);
		expect(row).toContain(`${GLYPHS.plan} Add rate limiting`);
		expect(row).toContain("lines 1–");
	});
});

describe("a plan a previous build wrote, in the review", () => {
	test("is drawn as the text it is, and invents no section it cannot read", () => {
		const screen = screenOf(v1File("# Bound the store\n\n## Steps\n\n- [ ] Split the sweep's bound\n"));
		// A schema-1 block is refused rather than migrated, so there are no sections to be gaps: the
		// review shows the file's own words, and the store's lane carries the refusal that says why.
		expect(screen).toContain("plan: 1");
		expect(screen).toContain("Bound the store");
		expect(screen).not.toContain("GAPS");
		expect(screen).not.toContain("required and missing");
	});
});
