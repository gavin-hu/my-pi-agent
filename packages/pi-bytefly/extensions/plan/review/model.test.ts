/**
 * One plan's review facts, read once.
 *
 * These cases are the model's whole promise: the sections and their change marks, the gaps, the
 * promise bands, the title and the counts all come from the file, the display text and the
 * baseline; nothing here knows a width or a theme, which is what lets one model serve the screen,
 * the dialog and (in #1301) the page.
 */

import { describe, expect, test } from "bun:test";
import { sectionDigests } from "../doc/digest.ts";
import { composeSchemaTwo } from "../plan-compose.ts";
import { withPlanNotes } from "../plan-note.ts";
import { reviewModel } from "./model.ts";

const BODY = [
	"# The review model",
	"",
	"## Goal",
	"The review reads one model.",
	"",
	"— not-doing: Nothing else",
	"",
	"## Context",
	"Why one reading is worth it.",
	"",
	"— files: ~ `extensions/plan/review/model.ts`",
	"",
	"## Contracts",
	"",
	"— none: no interface moves in this plan",
	"",
	"",
	"## Changes",
	"",
	"### Model",
	"— list: the change is a list of edits",
	"",
	"",
	"- one reading of the file, drawn by every surface",
	"",
	"## Risks",
	"",
	"- A reader that keeps its own copy drifts — guard: this suite is the check",
	"",
	"## Verification",
	"— keeps: the gate passes → still passes",
	"",
	"- [ ] The gate passes — run: `bun test extensions/plan/`",
	"",
	"## Steps",
	"1. Read the file — gate: judged",
	"2. Draw the model — gate: judged",
	"",
	"## Files",
	"",
	"- ~ `extensions/plan/review/model.ts`",
].join("\n");

/** A stored plan's content: the body plus the ledger `write` would put on it. */
function plan(body: string): string {
	const composed = composeSchemaTwo({ content: body });
	if (!composed.ok) throw new Error(composed.message);
	return composed.text;
}

describe("reviewModel", () => {
	test("names the title, the sections and the counts from the file", () => {
		const model = reviewModel({ content: plan(BODY) });
		expect(model.title).toBe("The review model");
		expect(model.sections.map((section) => section.title)).toEqual([
			"The review model",
			"Goal",
			"Context",
			"Contracts",
			"Changes",
			"Model",
			"Risks",
			"Verification",
			"Steps",
			"Files",
		]);
		expect(model.counts).toEqual({ steps: 2, done: 0, notes: 0 });
		expect(model.steps.map((step) => step.content)).toEqual([
			"Read the file — gate: judged",
			"Draw the model — gate: judged",
		]);
		expect(model.empty).toBe(false);
	});

	test("names the gaps the document leaves and the promise bands it holds", () => {
		const model = reviewModel({ content: plan(BODY) });
		expect(model.bands).toEqual([{ kind: "readings", text: "keeps: the gate passes → still passes" }]);
		expect(model.promise).toContainEqual({ kind: "outcome", text: "The review reads one model." });
		expect(model.promise).toContainEqual({ kind: "check", text: "The gate passes", index: 0 });
	});

	test("carries each note under the line its quote names, and counts it", () => {
		const noted = withPlanNotes(plan(BODY), [
			{
				at: "2026-12-09T10:00:00.000Z",
				section: "outcome",
				quote: "The review reads one model.",
				text: "say which model",
			},
		]);
		const model = reviewModel({ content: noted });
		expect(model.counts.notes).toBe(1);
		expect(model.notes[0]?.note.text).toBe("say which model");
		expect(model.notes[0]?.line).toBe(noted.split("\n").indexOf("The review reads one model."));
	});

	test("marks a section only when the baseline it is compared against says it moved", () => {
		const content = plan(BODY);
		const unchanged = reviewModel({ content, baseline: sectionDigests(content) });
		expect(unchanged.sections.every((section) => !section.changed)).toBe(true);

		const revised = plan(BODY.replace("The review reads one model.", "The review reads one document."));
		const changed = reviewModel({ content: revised, baseline: sectionDigests(content) });
		expect(changed.sections.find((section) => section.title === "Goal")?.changed).toBe(true);
		expect(changed.sections.find((section) => section.title === "Context")?.changed).toBe(false);
	});

	test("names where each section sits, so an outline needs no second scan", () => {
		const model = reviewModel({ content: plan(BODY) });
		// The line is the drawn text's own, and the H1 that names the page is a section like any
		// other: the page filters it out, the model does not decide for it.
		expect(model.sections.map((section) => section.line)).toEqual(
			model.sections
				.map((section) => section.line)
				.slice()
				.sort((a, b) => a - b),
		);
		expect(model.sections[0]?.line).toBe(0);
		expect(model.sections.map((section) => section.level)).toEqual([1, 2, 2, 2, 2, 3, 2, 2, 2, 2]);
		expect(model.sections.find((section) => section.title === "Goal")?.line).toBe(
			model.body.split("\n").indexOf("## Goal"),
		);
	});

	test("states how many blocks a section shrank by, and nothing when it grew or held", () => {
		const content = plan(BODY);
		const shorter = plan(
			BODY.replace(
				"\n## Steps\n1. Read the file — gate: judged\n2. Draw the model — gate: judged",
				"\n## Steps\n1. Read the file — gate: judged",
			),
		);
		const model = reviewModel({ content: shorter, baseline: sectionDigests(content) });
		expect(model.sections.find((section) => section.title === "Steps")?.removed).toBe(1);
		expect(model.sections.find((section) => section.title === "Goal")?.removed).toBeUndefined();
		// A first review has no baseline to shrink against.
		expect(reviewModel({ content: shorter }).sections.every((section) => section.removed === undefined)).toBe(true);
	});

	test("draws the display body when one is given, and still signs the file's words", () => {
		const content = plan(BODY.replace("1. Read the file", "1. [ ] Read the file"));
		const display = plan(BODY.replace("1. Read the file", "1. [x] Read the file"));
		const model = reviewModel({ content, display });
		expect(model.body).toBe(display);
		expect(model.body).toContain("[x] Read the file");
		expect(model.counts.steps).toBe(2);
	});

	test("is empty when the plan has no body to draw", () => {
		const model = reviewModel({ content: "" });
		expect(model.empty).toBe(true);
		expect(model.sections).toEqual([]);
		expect(model.bands).toEqual([]);
	});

	test("carries the approval it is handed, and nothing when it is handed none", () => {
		const approval = { steps: 2, judged: 1, setsGoal: true };
		expect(reviewModel({ content: plan(BODY), approval }).approval).toEqual(approval);
		expect(reviewModel({ content: plan(BODY) }).approval).toBeUndefined();
	});
});
