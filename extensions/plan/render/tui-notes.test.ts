/**
 * A plan's notes, as the review screen draws them.
 *
 * The terminal places a note at the end of its section: a rendered section keeps no source lines
 * (`Markdown` exposes no map), so the section is the finest place this surface has. Each case pins one
 * of the three things a note owes a reader here — where it sits, that it marks a settlement, and that
 * a long one still fits the width — and the record it reads is the ledger's, never a marker in the body.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { GLYPHS } from "../../../lib/surface/tui/glyphs.ts";
import { planReview, renderReview } from "../../../test/helpers/plan-view.ts";
import { LEDGER_SCHEMA, renderLedger, type PlanNote } from "../ledger.ts";

/** The strip a reading of the screen makes: a colour code is not a word. */
const strip = (line: string): string => line.replace(/\u001b\[[0-9;]*m/g, "");

/** A plan file with the ledger a note lives in: the screen reads the record, not the prose. */
const BODY = "# Plan\n\n## Goal & Non-Goals\n\nThe API answers 429.\n\n## Execution Steps\n\n- [ ] one\n";

function noted(notes: readonly PlanNote[]): string {
	return `${BODY}\n\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 1, sections: {}, deviations: [], notes: [...notes] })}`;
}

describe("plan review notes", () => {
	test("draws a note at the end of the section it is filed under, quoting its words", () => {
		const content = noted([
			{
				at: "2026-12-09T10:00:00.000Z",
				section: "outcome",
				quote: "The API answers 429.",
				text: "say what it answers with a burst",
			},
		]);
		const { component } = planReview(content);
		const lines = renderReview(component, 80).map(strip);
		const claim = lines.findIndex((line) => line.includes("The API answers 429."));
		const note = lines.findIndex((line) => line.includes("say what it answers with a burst"));
		const steps = lines.findIndex((line) => line.includes("Execution Steps"));
		expect(note).toBeGreaterThan(claim);
		expect(note).toBeLessThan(steps);
		// The quote is the note's own record of the words: the terminal prints it beside the text.
		expect(lines[note]).toContain("The API answers 429.");
	});

	test("marks a settled note, and the body never carries a marker", () => {
		const content = noted([
			{
				at: "2026-12-09T10:00:00.000Z",
				section: "outcome",
				text: "what about bursts",
				resolved: true,
			},
		]);
		const { component } = planReview(content);
		const text = renderReview(component, 80).map(strip).join("\n");
		expect(text).toContain("what about bursts");
		expect(text).toContain(GLYPHS.check);
		expect(text).not.toContain("[!REVIEW]");
	});

	test("keeps a plan carrying a note inside the terminal width", () => {
		const content = noted([
			{
				at: "2026-12-09T10:00:00.000Z",
				section: "outcome",
				quote: "The API answers 429.",
				text: "a note long enough to wrap several times over, which is the case the wrap exists for",
			},
		]);
		const { component } = planReview(content);
		for (const width of [80, 40, 20]) {
			for (const line of renderReview(component, width)) {
				expect(visibleWidth(line)).toBeLessThanOrEqual(width);
			}
		}
	});
});
