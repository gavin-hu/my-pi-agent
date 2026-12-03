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
import { GLYPHS } from "../../lib/tui/glyphs.ts";
import { planReview, renderReview, scrollRow } from "../../test/helpers/plan-view.ts";
import { LEDGER_SCHEMA, renderLedger } from "./ledger.ts";
import { RECORD_VERSION } from "./record.ts";
import { renderRecord } from "./record-write.ts";

const BODY = [
	"# Add rate limiting",
	"",
	"## Outcome",
	"The API answers 429 after ten a second per key.",
	"",
	"## Context",
	"`server.ts` has no per-client bound.",
	"",
	"## Approach",
	"",
	"- [ ] Add the bucket",
	"",
	"## Verification",
	"",
	"- [ ] Ten pass — run: `bun test test/limit.test.ts`",
	"",
	"## Not doing",
	"",
	"- Not renaming a header",
].join("\n");

/** A schema-2 plan file, with an optional extra section appended. */
function schemaTwo(extra = ""): string {
	const body = extra === "" ? BODY : `${BODY}\n\n${extra}`;
	return `${body}\n\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 1, sections: {}, deviations: [] })}`;
}

/** The review's drawn lines. */
function screenOf(content: string): string {
	return renderReview(planReview(content).component, 100).join("\n");
}

describe("a schema-2 plan in the review", () => {
	test("draws no bands, so its own sections are not repeated above it", () => {
		const screen = screenOf(schemaTwo());
		expect(screen).not.toContain("PROMISE");
		expect(screen).not.toContain("CHECKS");
		expect(screen).not.toContain("CONSIDERED");
	});

	test("names the expected sections it does not have, and where they sit", () => {
		const screen = screenOf(schemaTwo());
		expect(screen).toContain("GAPS");
		expect(screen).toContain("no `## Design`");
		expect(screen).toContain("no `## Visual`");
	});

	test("draws no gaps block when the plan holds what a review expects", () => {
		const complete = schemaTwo(
			[
				"## Design",
				"",
				"One floor, two doors.",
				"",
				"## Visual",
				"",
				"No visible surface.",
				"",
				"## Risks",
				"",
				"None worth a paragraph.",
				"",
				"## Considered",
				"",
				"- **A queue** — because it moves the pain later.",
			].join("\n"),
		);
		const screen = screenOf(complete);
		expect(screen).not.toContain("GAPS");
		expect(screen).not.toContain("no `## Design`");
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

describe("a schema-1 plan in the review", () => {
	test("keeps its bands: the block is machine text, and the bands are its readable form", () => {
		const plan = renderRecord(
			{
				plan: RECORD_VERSION,
				outcome: "A store past its bound is reaped in one pass.",
				checks: [{ claim: "the 20 removed are named", run: "bun test prune.test.ts" }],
				not_doing: ["not changing the default"],
				alternatives: [],
				revision: 1,
				deviations: [],
				comments: [],
			},
			"# Bound the store\n\n## Steps\n\n- [ ] Split the sweep's bound\n",
		);
		const screen = screenOf(plan);
		expect(screen).toContain("PROMISE");
		expect(screen).toContain("A store past its bound is reaped in one pass.");
		expect(screen).toContain("NOT DOING");
		// A v1 body has no sections to be missing, so nothing is called a gap.
		expect(screen).not.toContain("GAPS");
	});
});
