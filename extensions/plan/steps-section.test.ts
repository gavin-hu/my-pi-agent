/**
 * Which heading a plan's steps live under.
 *
 * `Approach` is schema 2 and `Steps` is schema 1, and the store holds both for as long as the
 * migration takes. Every case here is about the seam between them: a plan naming both means the
 * name it moved to, and a `## Execution Steps` written inside an example never means anything.
 */

import { describe, expect, test } from "bun:test";
import { LEDGER_SCHEMA, renderLedger } from "./ledger.ts";
import { extractPlanSteps, planStepSummary } from "./doc/projections.ts";

/** A ledger, so a body reads as the schema-2 plan the test means. */
const LEDGER = renderLedger({
	schema: LEDGER_SCHEMA,
	revision: 1,
	sections: { "0\u0000Approach": "9e3b7d1" },
	deviations: [],
}).trimEnd();

describe("the step list's heading", () => {
	test("`## Approach` is the list in a schema-2 plan", () => {
		const plan = `# T\n\n## Approach\n\n- [ ] Add the bucket\n- [ ] Wire it\n\n## Context & Reference Patterns\nwhy\n\n${LEDGER}\n`;
		expect(extractPlanSteps(plan).map((step) => step.content)).toEqual(["Add the bucket", "Wire it"]);
	});

	test("`## Execution Steps` is still read, so a stored plan opens", () => {
		const plan = "# T\n\n## Execution Steps\n\n- [ ] Add the bucket\n";
		expect(extractPlanSteps(plan).map((step) => step.content)).toEqual(["Add the bucket"]);
	});

	test("a plan naming both reads `Steps`, because that is the list the contract names", () => {
		const plan = [
			"# T",
			"",
			"## Execution Steps",
			"- [ ] the old list",
			"",
			"## Approach",
			"- [ ] the list now",
			"",
			LEDGER,
		].join("\n");
		// The old ordering read `Approach` first for a schema-2 file; with one title there is no
		// schema to consult, and the prose accident is what `Steps`-first guards against.
		expect(extractPlanSteps(plan).map((step) => step.content)).toEqual(["the old list"]);
	});

	test("a schema-1 plan naming both keeps `Steps` as its list, so prose bullets never become steps", () => {
		const plan = ["# T", "", "## Approach", "- use a cache", "", "## Execution Steps", "- [ ] the list", ""].join("\n");
		expect(extractPlanSteps(plan).map((step) => step.content)).toEqual(["the list"]);
	});

	test("a `## Execution Steps` inside a fence is an example", () => {
		const plan = [
			"## Approach",
			"",
			"- [ ] real",
			"",
			"```text",
			"## Execution Steps",
			"- [ ] not this",
			"```",
			"",
			LEDGER,
		].join("\n");
		expect(extractPlanSteps(plan).map((step) => step.content)).toEqual(["real"]);
	});

	test("a subsection under `## Approach` is a note, not a second list", () => {
		const plan = ["## Approach", "", "- [ ] one", "", "### Detail", "", "- [ ] nested", "", LEDGER].join("\n");
		expect(extractPlanSteps(plan).map((step) => step.content)).toEqual(["one", "nested"]);
	});

	test("the summary counts `## Approach`, cap and all", () => {
		const plan = ["## Approach", "", "- [ ] one", "- [ ] two", "", LEDGER].join("\n");
		expect(planStepSummary(plan).total).toBe(2);
	});

	test("a plan with neither heading has no steps to approve", () => {
		expect(extractPlanSteps("- [ ] one\n- [ ] two\n")).toEqual([]);
	});
});
