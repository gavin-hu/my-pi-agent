/**
 * A plan's notes, as the review screen draws them: one block after the plan's own words.
 *
 * The terminal cannot thread a note through the body — a rendered section keeps no source lines
 * (`Markdown` exposes no map) — so the notes are one list at the end, each row saying what became of
 * it, where it was filed, and the words it quoted. The cases pin that shape: the block's place, the
 * verdict column, a draft the reader has not sent, a note whose section the plan lost, and the count
 * the scroll row carries so a reader knows the block is down there.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { planReview, renderReview } from "../../../../../test/helpers/plan-view.ts";
import { MANY_LINES } from "../../../../../test/helpers/fixtures/plan-bodies.ts";

const ESCAPE = "\x1b";
import { LEDGER_SCHEMA, renderLedger, type PlanNote } from "../ledger.ts";

/** The strip a reading of the screen makes: a colour code is not a word. */
const strip = (line: string): string => line.replace(/\u001b\[[0-9;]*m/g, "");

/** A plan file with the ledger a note lives in: the screen reads the record, not the prose. */
const BODY = "# Plan\n\n## Goal\n\nThe API answers 429.\n\n## Steps\n\n- [ ] one\n";

function noted(notes: readonly PlanNote[]): string {
	return `${BODY}\n\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 1, sections: {}, deviations: [], notes: [...notes] })}`;
}

describe("plan review notes", () => {
	test("draws one block after the plan's own words, verdict first and quoting what it was written on", () => {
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
		const label = lines.findIndex((line) => line.includes("NOTES"));
		const note = lines.findIndex((line) => line.includes("say what it answers with a burst"));
		const steps = lines.findIndex((line) => line.includes("Steps"));

		// The block closes the body, so the plan reads uninterrupted and `G` is how it is reached.
		expect(note).toBeGreaterThan(steps);
		expect(label).toBeGreaterThan(steps);
		expect(note).toBeGreaterThan(label);
		// The verdict leads the row; the place, the quote and the words follow it.
		expect(lines[note]).toContain("open");
		expect(lines[note]).toContain("§ Goal");
		expect(lines[note]).toContain("The API answers 429.");
	});

	test("an answered note names the revision it came back in", () => {
		const content = noted([
			{
				at: "2026-12-09T10:00:00.000Z",
				section: "outcome",
				text: "say what it answers with a burst",
				intent: "refine",
				outcome: { state: "applied", rev: "rev-3" },
			},
		]);
		const { component } = planReview(content);
		const text = renderReview(component, 80).map(strip).join("\n");

		expect(text).toContain("rev rev-3");
		expect(text).toContain(GLYPHS.check);
	});

	test("a draft the reader has not sent leads the block and says it is a draft", () => {
		const { component } = planReview();
		renderReview(component, 80);
		component.handleInput("c");
		for (const key of "name the ceiling") component.handleInput(key);
		component.handleInput("\r");

		const text = renderReview(component, 80).map(strip).join("\n");
		expect(text).toContain("NOTES  1");
		expect(text).toContain("draft");
		expect(text).toContain("name the ceiling");
	});

	test("the scroll row carries the count when the body overflows", () => {
		// A plan with a section to file under and more body than the terminal shows: the count is the
		// only cue that the block exists below the fold.
		const { component } = planReview(`# Plan\n\n## Goal\n\n${MANY_LINES}`);
		renderReview(component, 80);
		component.handleInput("c");
		for (const key of "name the ceiling") component.handleInput(key);
		component.handleInput("\r");

		expect(renderReview(component, 80).map(strip).join("\n")).toContain("1 note · 1 draft");
	});

	test("a note whose section this plan no longer holds still gets a row", () => {
		const content = noted([{ at: "2026-12-09T10:00:00.000Z", section: "verification", text: "Ten pass" }]);
		const { component } = planReview(content);
		const text = renderReview(component, 80).map(strip).join("\n");

		// The record survives the section: the row names the section it was filed under, and is still a
		// note the model can be asked about.
		expect(text).toContain("§ Verification");
		expect(text).toContain("Ten pass");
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
		expect(text).toContain("settled");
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

describe("the screen's note keys", () => {
	/** Type one note into the composer and add it. */
	function write(component: ReturnType<typeof planReview>["component"], text: string): void {
		component.handleInput("c");
		for (const key of text) component.handleInput(key);
		component.handleInput("\r");
	}

	test("c opens the composer at the section the viewport is in, and Enter finishes the note", () => {
		const { component, actions, notes } = planReview();
		renderReview(component, 80);

		component.handleInput("c");
		expect(renderReview(component, 80).join("\n")).toContain("Enter add");

		for (const key of "tighten the goal") component.handleInput(key);
		component.handleInput("\r");

		expect(notes()).toEqual([{ place: "steps", kind: "note", body: "tighten the goal" }]);
		// Adding a note is not a decision: the review stays open.
		expect(actions).toEqual([]);
		expect(renderReview(component, 80).join("\n")).not.toContain("Enter add");
	});

	test("Esc puts the pen down and keeps the words, and c reopens them", () => {
		const { component, actions, notes } = planReview();
		renderReview(component, 80);
		component.handleInput("c");
		for (const key of "half written") component.handleInput(key);
		component.handleInput(ESCAPE);

		expect(actions).toEqual([]);
		expect(notes()).toEqual([{ place: "steps", kind: "note", body: "half written" }]);

		component.handleInput("c");
		expect(renderReview(component, 80).join("\n")).toContain("half written");
	});

	test("an empty Enter takes the draft back, because a note with no words is nothing", () => {
		const { component, notes } = planReview();
		renderReview(component, 80);
		write(component, "and this");
		expect(notes()).toHaveLength(1);

		component.handleInput("c");
		for (let back = 0; back < "and this".length; back += 1) component.handleInput("\u007f");
		component.handleInput("\r");

		expect(notes()).toEqual([]);
	});

	test("s sends the drafts, and sends nothing when there is nothing queued", () => {
		const queued = planReview();
		renderReview(queued.component, 80);
		write(queued.component, "make it concrete");
		queued.component.handleInput("s");

		expect(queued.actions).toEqual(["send"]);

		const empty = planReview();
		renderReview(empty.component, 80);
		empty.component.handleInput("s");

		// A send with nothing to send would ask the model for nothing: the key answers nothing.
		expect(empty.actions).toEqual([]);
	});

	test("Ctrl+C in the composer ends the turn, as it does on every other layer", () => {
		const { component, actions } = planReview();
		renderReview(component, 80);
		component.handleInput("c");
		component.handleInput("\u0003");

		expect(actions).toEqual(["interrupt"]);
	});

	test("Esc and x refuse while a draft is unsent, and say which two keys settle it", () => {
		for (const key of [ESCAPE, "x"]) {
			const { component, actions } = planReview();
			renderReview(component, 80);
			write(component, "make it concrete");

			component.handleInput(key);

			// A draft is the reader's to send: the review stays open and the footer names the way out.
			expect(actions, key).toEqual([]);
			expect(renderReview(component, 80).join("\n"), key).toContain("There is a draft note");
		}
	});

	test("the store's read draws no composer: no key that signs, and none that writes", () => {
		const { component, actions, notes } = planReview(undefined, { mode: "view" });
		renderReview(component, 80);
		component.handleInput("c");

		expect(actions).toEqual([]);
		expect(notes()).toEqual([]);
	});

	test("opens on the draft the ledger holds: one row, counted, and a key that sends it", () => {
		// A draft is written into the plan as it is made, so the next screen reads it back. Seeding it is
		// what keeps the two views one list: drawn once, counted as a draft, and `s` reaches it.
		const content = noted([
			{ at: "2026-12-09T10:01:00.000Z", section: "steps", text: "make it concrete", intent: "note", draft: true },
		]);
		const { component, actions } = planReview(content);
		const lines = renderReview(component, 80).map(strip);
		expect(lines.slice(0, -3).filter((line) => line.includes("draft")).length).toBe(1);
		expect(lines.at(-3)).toContain("1 draft");

		component.handleInput("s");

		expect(actions).toEqual(["send"]);
	});

	test("w is not the review's key, so a draft has nothing to refuse", () => {
		// A review's surface is chosen before the screen opens (#1724), so there is no browser round
		// to leave over the reader's words: `x` is the one way out that refuses while a note is unsent.
		const { component, actions } = planReview();
		renderReview(component, 80);
		write(component, "hold this");

		component.handleInput("w");

		expect(actions).toEqual([]);
		expect(renderReview(component, 80).join("\n")).not.toContain("There is a draft note");
	});

	test("c says why it cannot file a note on a plan that names no section", () => {
		// It returned silently here, which reads as a broken key rather than as a plan with nowhere to
		// put a note.
		const { component, notes } = planReview("# Plan\n\nA paragraph, and no heading under it.");
		renderReview(component, 80);

		component.handleInput("c");

		expect(notes()).toEqual([]);
		expect(renderReview(component, 80).join("\n")).toContain("names no section");
	});
});
