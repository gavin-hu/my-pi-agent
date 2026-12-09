/**
 * The shape a plan body owes, bound to the one table that states it (`doc/shape.ts`'s `SHAPE_RULES`).
 *
 * Two questions, and this suite is where they are held together. The table must teach what a writer
 * can type — the marks, in the words both teaching surfaces print — and it must report *every* fault
 * a body has, because one refusal per fault is four writes for one plan. The suite also pins the
 * half the two predicates used to disagree about: `— list:` is not a promise a body keeps by carrying
 * the marker alone.
 */

import { describe, expect, test } from "bun:test";
import { contractBullets, shapeProblems } from "./contract.ts";
import { SECTION_RULES } from "./contract.ts";
import { missingMedium, SHAPE_RULES, surfaceProblem } from "./shape.ts";
import { composeSchemaTwo } from "../plan-compose.ts";
import { DESCRIPTION } from "../tools.ts";

/** A body every case below edits: the eight sections, with the files named on the surface. */
const BODY = [
	"## Goal & Non-Goals",
	"It still works.",
	"",
	"— not-doing: Nothing else.",
	"",
	"## Context & Reference Patterns",
	"Why it is needed.",
	"",
	"## Data & Interface Contracts",
	"",
	"— none: no interface moves in this plan",
	"",
	"",
	"## Changes",
	"",
	"### API",
	"— files: ~ src/fetch.ts",
	"— list: one option, defaulted",
	"",
	"- `fetch(url, { limit })` — one option, defaulted",
	"",
	"## Edge Cases & Failure Modes",
	"- A bucket per host could leak — the suite shows it",
	"",
	"## Definition of Done",
	"- It still shows — run: `bun test`.",
	"",
	"## Execution Steps",
	"- One move.",
].join("\n");

/** The refusal a compose earns, or a failure saying it composed cleanly. */
function refusalOf(content: string): string {
	const composed = composeSchemaTwo({ content });
	if (composed.ok) throw new Error("expected a refusal, composed cleanly");
	return composed.message;
}

/** A body with three faults at once: no claim, a risk that states none, and a list with no item. */
function threeFaults(): string {
	return BODY.replace("## Goal & Non-Goals\nIt still works.\n\n— not-doing: Nothing else.", "## Goal & Non-Goals")
		.replace("- A bucket per host could leak — the suite shows it", "Nothing much.")
		.replace("- `fetch(url, { limit })` — one option, defaulted", "The API takes one more option.");
}

describe("the shape table", () => {
	test("holds a row for every section, in the reviewer's order", () => {
		// The other table's reader assigns the gaps; this one's assigns the faults, and a section
		// arriving with a shape nobody teaches is the drift this case exists for. Every row, the
		// optional one included: an optional section still owes a shape when it is there.
		expect(SHAPE_RULES.map((rule) => rule.id)).toEqual(SECTION_RULES.map((rule) => rule.id));
	});

	test("teaches every row something, and names the three marks a body is built from", () => {
		for (const rule of SHAPE_RULES) expect(rule.teaches.trim(), rule.id).not.toBe("");
		// The falsifier #1466 was written against: a table that teaches titles and nothing a writer can
		// type is a grammar reached only after the write.
		const taught = SHAPE_RULES.map((rule) => rule.teaches).join("\n");
		for (const mark of ["— medium:", "— files:", "- ~ path"]) {
			expect(taught).toContain(mark);
			expect(contractBullets().join("\n")).toContain(mark);
			expect(DESCRIPTION).toContain(mark);
		}
	});
});

describe("every fault, not the first", () => {
	test("names three faults in one refusal, and counts them", () => {
		const message = refusalOf(threeFaults());
		expect(message).toContain("3 shape faults");
		expect(message).toContain("`## Goal & Non-Goals` is empty");
		expect(message).toContain("`## Edge Cases & Failure Modes` states no risk");
		expect(message).toContain("`### API` shows nothing");
	});

	test("still refuses one fault in the one sentence it always used", () => {
		// A single-fault body is the ordinary retry, and its words are the writer's whole instruction.
		const message = refusalOf(BODY.replace("- A bucket per host could leak — the suite shows it", "Nothing much."));
		expect(message.startsWith("`## Edge Cases & Failure Modes` states no risk")).toBe(true);
		expect(message).not.toContain("shape faults");
	});

	test("names every surface that states no how, not the first one reached", () => {
		// Two undeclared surfaces, one refusal: the walk that answered one surface is how a second fault
		// survived the first write.
		const two = BODY.replace(
			"### API\n— files: ~ src/fetch.ts\n— list: one option, defaulted\n\n- `fetch(url, { limit })` — one option, defaulted",
			"### API\n\n- one option\n\n### Data\n\n- one column",
		);
		expect(missingMedium(two)).toHaveLength(2);
		expect(missingMedium(BODY)).toEqual([]);
	});
});

describe("one predicate per surface", () => {
	const surface = (text: string): string[] => surfaceProblem({ title: "API", text }, "write");

	test("refuses a `— list:` that carries no item, once", () => {
		// The seam #1466 closes: the declaration was accepted by one predicate and the missing list
		// refused by another, so the accepted grammar was never the required one.
		const problems = surface(["— list: why bullets carry it", "", "The API takes one more option."].join("\n"));
		expect(problems).toHaveLength(1);
		expect(problems[0]).toContain("shows nothing");
	});

	test("takes a `— list:` that carries its items", () => {
		expect(surface(["— list: why bullets carry it", "", "- one item"].join("\n"))).toEqual([]);
	});

	test("refuses `— none:` with no reason, and takes the reason", () => {
		expect(surface("— none:")).toHaveLength(1);
		expect(surface("— none:")[0]).toContain("names why");
		expect(surface("— none: nothing a person sees")).toEqual([]);
	});

	test("refuses a medium that is not one, and a medium that draws nothing", () => {
		expect(surface("— medium: diagram")[0]).toContain("is not a medium");
		expect(surface("— medium: sequence")[0]).toContain("draws nothing");
		expect(surface(["— medium: sequence", "", "```text", "a ──▶ b", "```"].join("\n"))).toEqual([]);
	});
});

describe("the two readers", () => {
	test("asks no medium of a stored plan, and asks it of a plan being written", () => {
		// Every plan written before the rule says nothing about a medium: only `write` may ask, and the
		// review drawing it would light up the whole store for a rule it predates.
		const undeclared = BODY.replace("— list: one option, defaulted\n", "");
		expect(shapeProblems(undeclared).join("\n")).not.toContain("states how it is shown");
		expect(shapeProblems(undeclared, "write").join("\n")).toContain("states how it is shown");
	});
});

describe("the section composed from the marks", () => {
	test("is written from the surfaces' `— files:` marks, in path order", () => {
		// Step 4's half: the marks are the ordinary shape, so a writer names a file once.
		const composed = composeSchemaTwo({
			content: BODY.replace("— files: ~ src/fetch.ts", "— files: ~ src/fetch.ts · + src/bucket.ts"),
		});
		expect(composed.ok).toBe(true);
		if (!composed.ok) return;
		expect(composed.body).toContain("## File Changes");
		expect(composed.body).toContain("- + `src/bucket.ts`");
		expect(composed.body).toContain("- ~ `src/fetch.ts`");
		const section = composed.body.slice(composed.body.indexOf("## File Changes"));
		expect(section.indexOf("src/bucket.ts")).toBeLessThan(section.indexOf("src/fetch.ts"));
	});

	test("keeps a hand-written section rather than replacing it", () => {
		// The fallback, and the half that must not be lost: a hand edit or a refine keeps its own words,
		// so the section is composed only when the body has none.
		const written = `${BODY}\n\n## File Changes\n\n- ~ \`src/fetch.ts\` — a bucket per host`;
		const composed = composeSchemaTwo({ content: written });
		expect(composed.ok).toBe(true);
		if (!composed.ok) return;
		expect(composed.body.split("## File Changes")).toHaveLength(2);
		expect(composed.body).toContain("a bucket per host");
	});

	test("refuses two spellings that disagree, naming each side", () => {
		// The review's row, not a silent correction: the only reader who can settle it is the writer.
		const written = `${BODY}\n\n## File Changes\n\n- ~ \`src/hand.ts\``;
		expect(refusalOf(written)).toContain("disagree");
	});
});
