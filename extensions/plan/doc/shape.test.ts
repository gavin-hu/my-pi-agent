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
import { SHAPE_RULES } from "./shape.ts";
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
	"— files: ~ src/fetch.ts",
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
		.replace("- It still shows — run: `bun test`.", "| a | b |");
}

describe("the shape table", () => {
	test("holds a row for every section, in the reviewer's order", () => {
		// The other table's reader assigns the gaps; this one's assigns the faults, and a section
		// arriving with a shape nobody teaches is the drift this case exists for. Every row, the
		// optional one included: an optional section still owes a shape when it is there.
		expect(SHAPE_RULES.map((rule) => rule.id)).toEqual(SECTION_RULES.map((rule) => rule.id));
	});

	test("teaches every row something, and names the marks a body is built from", () => {
		for (const rule of SHAPE_RULES) expect(rule.teaches.trim(), rule.id).not.toBe("");
		// The falsifier #1466 was written against: a table that teaches titles and nothing a writer can
		// type is a grammar reached only after the write. `— keeps:` and its `→` are #1584's row: the
		// arrow is a required token of the value, and a table that printed the key alone sent every
		// writer to the refusal to learn it.
		const taught = SHAPE_RULES.map((rule) => rule.teaches).join("\n");
		for (const mark of ["— files:", "- ~ path", "— gate:", "— keeps:", "→"]) {
			expect(taught).toContain(mark);
			expect(contractBullets().join("\n")).toContain(mark);
			expect(DESCRIPTION).toContain(mark);
		}
	});
});

describe("every fault, not the first", () => {
	test("names three faults in one refusal, and counts them", () => {
		const message = refusalOf(threeFaults());
		expect(message).toContain("4 shape faults");
		expect(message).toContain("`## Goal & Non-Goals` is empty");
		expect(message).toContain("`## Edge Cases & Failure Modes` states no risk");
		expect(message).toContain("`## Definition of Done` holds a table");
		expect(message).toContain("`## Definition of Done` holds no claim");
	});

	test("still refuses one fault in the one sentence it always used", () => {
		// A single-fault body is the ordinary retry, and its words are the writer's whole instruction.
		const message = refusalOf(BODY.replace("- A bucket per host could leak — the suite shows it", "Nothing much."));
		expect(message.startsWith("`## Edge Cases & Failure Modes` states no risk")).toBe(true);
		expect(message).not.toContain("shape faults");
	});
});

describe("the two readers", () => {
	test("asks the write path for a claim, and asks a stored plan nothing about its count", () => {
		// A plan being saved owes a claim; a stored one is a document a person approved, and the review
		// does not re-litigate a count it cannot add to.
		const noClaim = BODY.replace("- It still shows — run: `bun test`.\n", "");
		expect(shapeProblems(noClaim, "write").join("\n")).toContain("holds no claim");
		expect(shapeProblems(noClaim).join("\n")).not.toContain("holds no claim");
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
