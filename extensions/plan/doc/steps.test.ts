/**
 * The plan file's own step shapes: what counts as a step, how many approval tracks, and how a
 * display projection lays a row's progress over the list.
 *
 * Pure cases only — the store's write and the tools that read these live elsewhere — so a change
 * to what a step *is* is proved here rather than through a file write. The plan file is no longer
 * written for progress: `setStepStatuses` is what the review draws with, never what the file keeps.
 */

import { describe, expect, test } from "bun:test";
import {
	elideStep,
	extractPlanSteps,
	MAX_STEP_LENGTH,
	MAX_STEPS,
	planStepSummary,
	setStepStatuses,
} from "./projections.ts";

/** A pending step, as the extraction returns it. */
const pending = (content: string) => ({ content, status: "pending" as const });
/** A completed step. */
const completed = (content: string) => ({ content, status: "completed" as const });
describe("step extraction", () => {
	/** The one list a plan's steps come from: the `Steps` heading and what is under it. */
	const stepsOf = (...lines: string[]): string => ["## Execution Steps", ...lines].join("\n");

	test("reads a numbered plan", () => {
		const plan = stepsOf("1. Read the parser", "2. Add a tokenizer", "3. Update tests");
		expect(extractPlanSteps(plan)).toEqual([
			pending("Read the parser"),
			pending("Add a tokenizer"),
			pending("Update tests"),
		]);
	});

	test("reads `1)` numbering and bullet lists", () => {
		expect(extractPlanSteps(stepsOf("1) First", "2) Second"))).toEqual([pending("First"), pending("Second")]);
		expect(extractPlanSteps(stepsOf("- Alpha", "* Beta", "+ Gamma"))).toEqual([
			pending("Alpha"),
			pending("Beta"),
			pending("Gamma"),
		]);
	});

	test("strips emphasis, code, and done markers", () => {
		const plan = stepsOf("1. **Bold** step with `code` [DONE:1]", "2. _Italic_ one");
		expect(extractPlanSteps(plan)).toEqual([completed("Bold step with code"), pending("Italic one")]);
	});

	test("keeps underscores inside identifiers", () => {
		const plan = stepsOf("1. Rename user_id to account_id", "2. Read snake_case_file.ts");
		expect(extractPlanSteps(plan)).toEqual([
			pending("Rename user_id to account_id"),
			pending("Read snake_case_file.ts"),
		]);
	});

	test("turns checkboxes into status", () => {
		const plan = stepsOf("- [ ] First task", "- [x] Done task", "- [X] Also done");
		expect(extractPlanSteps(plan)).toEqual([pending("First task"), completed("Done task"), completed("Also done")]);
	});

	test("skips nested sub-bullets but keeps a uniformly indented plan", () => {
		const nested = stepsOf("1. Add the lexer", "   - nested note", "   - another note", "2. Update tests");
		expect(extractPlanSteps(nested)).toEqual([pending("Add the lexer"), pending("Update tests")]);
		expect(extractPlanSteps(stepsOf("  - One", "  - Two"))).toEqual([pending("One"), pending("Two")]);
	});

	test("ignores list items inside fenced code blocks", () => {
		const plan = stepsOf(
			"```yaml",
			"- name: foo",
			"  1. nested example",
			"```",
			"1. Real step one",
			"2. Real step two",
		);
		expect(extractPlanSteps(plan)).toEqual([pending("Real step one"), pending("Real step two")]);
	});

	test("ignores tilde fences and hides the rest after an unclosed fence", () => {
		expect(extractPlanSteps(stepsOf("~~~", "- not a step", "~~~", "- Real step"))).toEqual([pending("Real step")]);
		expect(extractPlanSteps(stepsOf("1. Before fence", "```", "- inside"))).toEqual([pending("Before fence")]);
	});

	test("uses the shallowest list as the top level regardless of order", () => {
		const plan = stepsOf("  - nested first", "- top level", "  - another nested", "- second top");
		expect(extractPlanSteps(plan)).toEqual([pending("top level"), pending("second top")]);
	});

	test("skips prose and blank lines, and keeps a repeated step as its own item", () => {
		expect(extractPlanSteps(stepsOf("Here is the plan.", "", "1. Only real step", "Done."))).toEqual([
			pending("Only real step"),
		]);
		// The plan's numbering is the file's, so a repeat is a second step a reader can tick:
		// one todo item per distinct text is the merge's rule, not extraction's.
		expect(extractPlanSteps(stepsOf("1. Same", "2. same", "3. Other"))).toEqual([
			pending("Same"),
			pending("same"),
			pending("Other"),
		]);
	});

	test("joins indented continuation lines to their step", () => {
		const plan = stepsOf(
			"- [ ] Replace the body of the file, keeping the",
			"  opening notice and the commit rule",
			"- [ ] Read it back and re-check it against the",
			"  checklist",
		);
		expect(extractPlanSteps(plan)).toEqual([
			pending("Replace the body of the file, keeping the opening notice and the commit rule"),
			pending("Read it back and re-check it against the checklist"),
		]);
	});

	test("ends a step at a nested marker, a blank line, or a shallow line", () => {
		const nested = stepsOf("- [ ] Add the lexer", "  handles tokens", "  - nested note", "- [ ] Update tests");
		expect(extractPlanSteps(nested)).toEqual([pending("Add the lexer handles tokens"), pending("Update tests")]);

		const blank = stepsOf("- [ ] First step", "  continued", "", "  prose after a blank line", "- [ ] Second");
		expect(extractPlanSteps(blank)).toEqual([pending("First step continued"), pending("Second")]);

		const shallow = stepsOf("- [ ] Only real step", "  continued", "Done.");
		expect(extractPlanSteps(shallow)).toEqual([pending("Only real step continued")]);
	});

	test("keeps a long step whole, and caps the list at its item count", () => {
		const long = "x".repeat(MAX_STEP_LENGTH + 50);
		const [step] = extractPlanSteps(stepsOf(`1. ${long}`));
		// Extraction is the file's view; shortening belongs to the surfaces that show one line,
		// and the case below owns those two assertions.
		expect(step.content).toBe(long);

		const plan = stepsOf(...Array.from({ length: MAX_STEPS + 10 }, (_, i) => `${i + 1}. step ${i}`));
		expect(extractPlanSteps(plan)).toHaveLength(MAX_STEPS);
	});

	test("returns nothing for a plan without steps", () => {
		expect(extractPlanSteps("Just some prose.")).toEqual([]);
		expect(extractPlanSteps("")).toEqual([]);
	});
});

describe("step extraction — the Steps section", () => {
	test("reads only the Steps section when the plan has one", () => {
		const plan = [
			"# Plan",
			"## Context & Reference Patterns",
			"- the repo is large",
			"- prior art exists",
			"## Approach",
			"- use a cache",
			"## Execution Steps",
			"- [ ] Add the cache",
			"- [ ] Wire it",
			"## Edge Cases & Failure Modes",
			"- stale reads",
		].join("\n");
		expect(extractPlanSteps(plan)).toEqual([pending("Add the cache"), pending("Wire it")]);
	});

	test("keeps nested notes inside the section but not as steps", () => {
		const plan = [
			"## Execution Steps",
			"1. Add the cache",
			"   - a nested note",
			"### Check the cache",
			"2. Wire it",
			"## Edge Cases & Failure Modes",
			"- stale reads",
		].join("\n");
		expect(extractPlanSteps(plan)).toEqual([pending("Add the cache"), pending("Wire it")]);
	});

	test("an empty Steps section means no steps", () => {
		expect(
			extractPlanSteps(["## Execution Steps", "", "## Edge Cases & Failure Modes", "- stale reads"].join("\n")),
		).toEqual([]);
	});

	test("ignores a Steps heading inside a fence", () => {
		const plan = ["```md", "## Execution Steps", "- not a step", "```", "## Execution Steps", "- Real step"].join("\n");
		expect(extractPlanSteps(plan)).toEqual([pending("Real step")]);
	});

	test("reads an `## Approach` list, and finds none when neither heading is there", () => {
		// The stored spelling is read; anything else is another section's bullets, never steps.
		expect(extractPlanSteps(["## Goal", "- first", "## Approach", "- second"].join("\n"))).toEqual([
			{ content: "second", status: "pending" },
		]);
		expect(extractPlanSteps(["## Goal", "- first", "## Edge Cases & Failure Modes", "- two"].join("\n"))).toEqual([]);
	});

	test("matches the heading case-insensitively and through emphasis", () => {
		// The heading a writer types, in any case and through emphasis: `STEPS` reads as `Execution
		// Steps` no more than `STEPS` reads as anything else, so this asks the writer's own heading.
		const plan = ["## **Execution Steps**", "- One", "## Edge Cases & Failure Modes", "- two"].join("\n");
		expect(extractPlanSteps(plan)).toEqual([pending("One")]);
	});

	test("setStepStatuses edits the section-scoped steps", () => {
		const plan = ["## Context & Reference Patterns", "- prose", "## Execution Steps", "- [ ] One", "- [ ] Two"].join(
			"\n",
		);
		expect(setStepStatuses(plan, [{ step: 1, status: "completed" }])).toBe(
			["## Context & Reference Patterns", "- prose", "## Execution Steps", "- [x] One", "- [ ] Two"].join("\n"),
		);
	});
});

describe("step summary", () => {
	test("counts past the cap and counts steps whose text will be shortened", () => {
		const plan = [
			"## Execution Steps",
			...Array.from({ length: MAX_STEPS + 3 }, (_, index) => `${index + 1}. step ${index}`),
		].join("\n");
		expect(planStepSummary(plan)).toEqual({ total: MAX_STEPS + 3, elided: 0 });
		expect(planStepSummary(`## Execution Steps\n1. ${"x".repeat(MAX_STEP_LENGTH + 1)}\n2. Short`)).toEqual({
			total: 2,
			elided: 1,
		});
	});

	test("scopes the count to the Steps section", () => {
		const plan = ["## Context & Reference Patterns", "- prose", "## Execution Steps", "- One", "- Two"].join("\n");
		expect(planStepSummary(plan)).toEqual({ total: 2, elided: 0 });
		// A list outside the section is prose: `write`'s result and `present`'s refusal count
		// the section only, so what approval seeds is what the count names.
		const prose = ["## Context & Reference Patterns", "- prose", "## Edge Cases & Failure Modes", "- risk"].join("\n");
		expect(planStepSummary(prose)).toEqual({ total: 0, elided: 0 });
		expect(extractPlanSteps(prose)).toEqual([]);
	});
});

describe("step status edits", () => {
	/** A plan whose steps are the list under its `Steps` heading. */
	const stepsOf = (...lines: string[]): string => ["## Execution Steps", ...lines].join("\n");

	test("marks a numbered step done and leaves its text alone", () => {
		const plan = stepsOf("1. Read the parser", "2. Add a tokenizer");
		expect(setStepStatuses(plan, [{ step: 2, status: "completed" }])).toBe(
			stepsOf("1. Read the parser", "2. [x] Add a tokenizer"),
		);
	});

	test("adds a checkbox to a plain list item and returns it to pending", () => {
		expect(setStepStatuses(stepsOf("- Do the thing"), [{ step: 1, status: "completed" }])).toBe(
			stepsOf("- [x] Do the thing"),
		);
		expect(setStepStatuses(stepsOf("- [x] Done"), [{ step: 1, status: "pending" }])).toBe(stepsOf("- [ ] Done"));
	});

	test("applies several steps in one pass", () => {
		const plan = stepsOf("1. One", "2. Two", "3. Three");
		const result = setStepStatuses(plan, [
			{ step: 1, status: "completed" },
			{ step: 3, status: "completed" },
		]);
		expect(result).toBe(stepsOf("1. [x] One", "2. Two", "3. [x] Three"));
	});

	test("reopening drops a DONE marker; completing keeps it", () => {
		const reopened = setStepStatuses(stepsOf("- First [DONE:1]", "- Second"), [{ step: 1, status: "pending" }]);
		expect(reopened).toBe(stepsOf("- [ ] First", "- Second"));
		expect(extractPlanSteps(reopened as string)).toEqual([pending("First"), pending("Second")]);
		expect(setStepStatuses(stepsOf("- First [DONE:1]"), [{ step: 1, status: "completed" }])).toBe(
			stepsOf("- [x] First [DONE:1]"),
		);
	});

	test("a duplicate step takes the last entry", () => {
		const result = setStepStatuses(stepsOf("- One"), [
			{ step: 1, status: "completed" },
			{ step: 1, status: "pending" },
		]);
		expect(result).toBe(stepsOf("- [ ] One"));
	});

	test("aligns its numbering with extractPlanSteps, repeats included", () => {
		const plan = stepsOf("1. Same", "2. same", "3. Other");
		expect(extractPlanSteps(plan)).toEqual([pending("Same"), pending("same"), pending("Other")]);
		// The second occurrence has its own number now, and ticking it leaves the first alone.
		expect(setStepStatuses(plan, [{ step: 2, status: "completed" }])).toBe(
			stepsOf("1. Same", "2. [x] same", "3. Other"),
		);
		expect(setStepStatuses(plan, [{ step: 3, status: "completed" }])).toBe(
			stepsOf("1. Same", "2. same", "3. [x] Other"),
		);
	});

	test("keeps a wrapped step's continuation when the checkbox changes", () => {
		const plan = stepsOf("- [ ] First step", "  continues here", "- [ ] Second");
		expect(setStepStatuses(plan, [{ step: 1, status: "completed" }])).toBe(
			stepsOf("- [x] First step", "  continues here", "- [ ] Second"),
		);
		expect(setStepStatuses(plan, [{ step: 2, status: "completed" }])).toBe(
			stepsOf("- [ ] First step", "  continues here", "- [x] Second"),
		);
	});

	test("ignores steps inside fences", () => {
		const result = setStepStatuses(stepsOf("```", "- nope", "```", "- Real"), [{ step: 1, status: "completed" }]);
		expect(result).toContain("- [x] Real");
		expect(result).toContain("- nope");
	});

	test("changes nothing when any step is out of range or non-integer", () => {
		expect(setStepStatuses(stepsOf("- One"), [{ step: 0, status: "completed" }])).toBeUndefined();
		expect(setStepStatuses(stepsOf("- One"), [{ step: 2, status: "completed" }])).toBeUndefined();
		expect(setStepStatuses(stepsOf("- One"), [{ step: 1.5, status: "completed" }])).toBeUndefined();
		expect(
			setStepStatuses(stepsOf("- One", "- Two"), [
				{ step: 1, status: "completed" },
				{ step: 9, status: "completed" },
			]),
		).toBeUndefined();
	});
});

describe("the cap counts items, not distinct texts", () => {
	test("a repeated step is its own item, so 51 items are 51 steps", () => {
		// A 60-bullet section of 11 repeats used to be counted as 49, and the repeats were
		// untracked; `write` and `present` refuse on this number.
		const repeated = [
			"## Execution Steps",
			...Array.from({ length: MAX_STEPS + 1 }, (_, i) => `${i + 1}. step ${i % 30}`),
		].join("\n");
		expect(planStepSummary(repeated).total).toBe(MAX_STEPS + 1);
		expect(extractPlanSteps(repeated)).toHaveLength(MAX_STEPS);
	});

	test("both occurrences of a repeated step have a number", () => {
		const plan = ["## Execution Steps", "1. Same", "2. same", "3. Other"].join("\n");
		expect(extractPlanSteps(plan)).toEqual([
			{ content: "Same", status: "pending" },
			{ content: "same", status: "pending" },
			{ content: "Other", status: "pending" },
		]);
		expect(setStepStatuses(plan, [{ step: 2, status: "completed" }])).toBe(
			"## Execution Steps\n1. Same\n2. [x] same\n3. Other",
		);
	});
});

describe("a step longer than the display cap", () => {
	test("comes out whole, and the elision belongs to the surface that shows one line", () => {
		const long = "x".repeat(MAX_STEP_LENGTH + 40);
		const [step] = extractPlanSteps(`## Execution Steps\n- [ ] ${long}`);
		expect(step?.content).toBe(long);
		expect(elideStep(long).length).toBe(MAX_STEP_LENGTH);
		expect(elideStep(long).endsWith("…")).toBe(true);
	});
});
