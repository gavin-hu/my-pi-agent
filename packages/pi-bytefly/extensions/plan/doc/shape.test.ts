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
import { SHAPE_RULES, shapeFaults } from "./shape.ts";
import { planSkeleton, sectionTitle } from "@gavin-hu/pi-bytefly/lib/record/plans/sections.ts";
import { readPlanDocument } from "./projections.ts";
import { composeSchemaTwo } from "../plan-compose.ts";
import { DESCRIPTION } from "../tools.ts";

/** A body every case below edits: the eight sections, with the files named on the surface. */
const BODY = [
	"## Goal",
	"It still works.",
	"",
	"— not-doing: Nothing else.",
	"",
	"## Context",
	"Why it is needed.",
	"",
	"— files: ~ src/fetch.ts",
	"",
	"## Contracts",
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
	"## Risks",
	"- A bucket per host could leak — guard: the suite shows it",
	"",
	"## Verification",
	"— keeps: it shows → it still shows",
	"",
	"- [ ] It still shows — run: `bun test`.",
	"",
	"## Steps",
	"- One move — gate: judged",
].join("\n");

/** The refusal a compose earns, or a failure saying it composed cleanly. */
function refusalOf(content: string): string {
	const composed = composeSchemaTwo({ content });
	if (composed.ok) throw new Error("expected a refusal, composed cleanly");
	return composed.message;
}

/** A body with three write faults at once: an empty Goal, a missing Context section, and no Step. */
function threeFaults(): string {
	return BODY.replace("## Goal\nIt still works.\n\n— not-doing: Nothing else.", "## Goal")
		.replace("## Context\nWhy it is needed.\n\n— files: ~ src/fetch.ts\n\n", "")
		.replace("## Steps\n- One move — gate: judged", "## Steps\n\n(no step)");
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
		// type is a grammar reached only after the write. The guard and gate marks are now enforced by
		// the write gate, and the opener is no longer taught at all.
		//
		// Three surfaces carry a mark now, and the description is not one of them: the rows teach it, the
		// prompt's bullets print the rows, and the skeleton `enter` answers shows it under each heading.
		// A description that named the marks too was the third copy #1641 removed.
		const taught = SHAPE_RULES.map((rule) => rule.teaches).join("\n");
		for (const mark of [
			"— files: ~ `<path>` · + `<path>`",
			"— surface:",
			"— guard:",
			"— gate:",
			"— run:",
			"— judged",
		]) {
			expect(taught).toContain(mark);
			expect(contractBullets().join("\n")).toContain(mark);
			expect(DESCRIPTION, "the description restates no grammar").not.toContain(mark);
		}
		expect(taught).not.toContain("— keeps:");
		expect(taught).not.toContain("— reproduces:");
		// The skeleton teaches the canonical Context mark with angle-bracket placeholders, and hands
		// the writer no competing `## Files` list.
		for (const mark of ["— files: ~ `<path>` · + `<path>`", "- <rule>", "- <risk>", "- [ ] <claim>", "— guard:"]) {
			expect(planSkeleton()).toContain(mark);
		}
		expect(planSkeleton()).not.toContain("## Files");
		expect(planSkeleton()).not.toContain("— keeps:");
		expect(planSkeleton()).not.toContain("— reproduces:");
		expect(planSkeleton()).not.toContain("→");
	});
});

describe("the specimens a teaching surface prints", () => {
	test("compose into one plan and read back, so the prompt cannot teach a refused shape", () => {
		// The falsifier for every doc, description and prompt line that teaches a section: the specimen
		// is a body this build's own gate writes, and the read-back proves the sections it names are the
		// sections the projections find.
		const body = [
			"# A specimen plan",
			"",
			...SHAPE_RULES.map((rule) => `## ${sectionTitle(rule.id)}\n\n${rule.specimen ?? ""}\n`),
		].join("\n");
		const composed = composeSchemaTwo({ content: body });
		expect(composed.ok).toBe(true);
		if (!composed.ok) return;
		const read = readPlanDocument(composed.text);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.promise.checks.length).toBeGreaterThan(0);
		expect(read.document.promise.kind).toBeUndefined();
	});

	test("every row carries one", () => {
		for (const rule of SHAPE_RULES) expect(rule.specimen, rule.id).toBeTruthy();
	});
});

describe("one fault per fix", () => {
	/** The body with a `## Files` section listing the lines given: the block is the case's subject. */
	function withFiles(lines: readonly string[]): string {
		return `${BODY}\n\n## ${sectionTitle("files")}\n\n${lines.join("\n")}\n`;
	}

	test("a run of unmarked file lines is one review fault, with a span and the first line it read", () => {
		// Ten lines of a list are ten lines and one edit; the refusal counted lines where it owed a
		// count of fixes, and printed the specimen for each of them (#1743).
		const unmarked = Array.from({ length: 10 }, (_, at) => `- file-${at + 1}.ts`);
		const problems = shapeProblems(withFiles(unmarked), "review").filter((problem) =>
			problem.includes("no marker and path"),
		);
		expect(problems).toHaveLength(1);
		expect(problems[0]).toContain("lines ");
		expect(problems[0]).toContain("read `file-1.ts`");
	});

	test("a paragraph under the opener is accepted on write", () => {
		const wrapped = BODY.replace(
			"- [ ] It still shows — run: `bun test`.",
			"The wait stops double-waiting.\nSo the second call returns.\nAnd the third waits.",
		);
		expect(shapeProblems(wrapped, "write").join("\n")).not.toContain("is prose");
		expect(composeSchemaTwo({ content: wrapped }).ok).toBe(true);
	});

	test("a line fault carries the line it read, and a section fault carries none", () => {
		const faults = shapeFaults(withFiles(["- a.ts", "- b.ts"]), "review");
		const onLines = faults.filter((fault) => fault.line !== undefined);
		expect(onLines.length).toBeGreaterThan(0);
		for (const fault of onLines) expect(fault.saw, fault.words).toBeTruthy();
		for (const fault of faults.filter((fault) => fault.line === undefined)) expect(fault.saw).toBeUndefined();
	});

	test("no refusal quotes a path the body did not name", () => {
		// The specimen is the row's, and a refusal that quotes it is a sentence a writer cannot act on:
		// the `## Files` refusal printed `- ~ src/a.ts` ten times for ten lines it had read (#1743).
		const bodies = [threeFaults(), BODY.replace("## Goal\nIt still works.\n\n— not-doing: Nothing else.", "## Goal")];
		for (const body of bodies) expect(refusalOf(body)).not.toContain("src/a.ts");
	});
});

describe("every fault, not the first", () => {
	test("names three faults in one refusal, and counts them", () => {
		const message = refusalOf(threeFaults());
		expect(message).toContain("3 shape faults");
		expect(message).toContain("`## Goal` is empty");
		expect(message).toContain("`## Context`");
		expect(message).toContain("`## Steps` holds no step");
	});

	test("still refuses one fault in the one sentence it always used", () => {
		// A single-fault body is the ordinary retry, and its words are the writer's whole instruction.
		const message = refusalOf(BODY.replace("## Goal\nIt still works.\n\n— not-doing: Nothing else.", "## Goal"));
		expect(message.startsWith("`## Goal` is empty")).toBe(true);
		expect(message).not.toContain("shape faults");
	});
});

describe("the two readers", () => {
	test("accepts prose under Verification on both write and review", () => {
		const stored = BODY.replace("- [ ] It still shows — run: `bun test`.", "It still shows — run: `bun test`.");
		expect(shapeProblems(stored, "write").join("\n")).not.toContain("is prose");
		expect(shapeProblems(stored).join("\n")).not.toContain("is prose");
		expect(composeSchemaTwo({ content: stored }).ok).toBe(true);
	});

	test("asks neither reader for a Verification claim count", () => {
		const noClaim = BODY.replace("- [ ] It still shows — run: `bun test`.\n", "");
		expect(shapeProblems(noClaim, "write").join("\n")).not.toContain("holds no claim");
		expect(shapeProblems(noClaim).join("\n")).not.toContain("holds no claim");
	});

	test("accepts guardless risks, gateless steps, loose Rules and malformed marks on write", () => {
		// The new checks gate on the write reader: a signed plan written before them is a document,
		// and the review reports only the classes it reported before.
		const stored = BODY.replace(
			"- A bucket per host could leak — guard: the suite shows it",
			"- A bucket per host could leak — the suite shows it",
		)
			.replace("- One move — gate: judged", "- One move.")
			.replace("## Contracts", "## Rules\n\nAny prose here.\n\n## Contracts")
			.replace("— files: ~ src/fetch.ts", "— files: junk");
		expect(shapeProblems(stored, "write").join("\n")).toBe("");
		const reviewed = shapeProblems(stored).join("\n");
		for (const fault of ["has no guard", "has no gate", "states no rule", "malformed file mark"]) {
			expect(reviewed).not.toContain(fault);
		}
	});
});

describe("the marks the write gate enforces", () => {
	test("accepts presentation-only variation while keeping required structure", () => {
		const body = BODY.replace(
			"- A bucket per host could leak — guard: the suite shows it",
			"- A bucket per host could leak — the suite shows it",
		)
			.replace("- One move — gate: judged", "- One move.")
			.replace("## Contracts", "## Rules\n\nAny prose here.\n\n## Contracts")
			.replace("— files: ~ src/fetch.ts", "— files: junk");
		expect(shapeFaults(body, "write")).toEqual([]);
	});

	test("accepts a declared absence under Risks and Rules, and keeps nested step bullets as notes", () => {
		const body = BODY.replace(
			"## Risks\n- A bucket per host could leak — guard: the suite shows it",
			"## Risks\n— none: no gate can fail",
		)
			.replace("## Contracts", "## Rules\n\n— none: no rule moves\n\n## Contracts")
			.replace("- One move — gate: judged", "- One move — gate: judged\n  - a note without a gate");
		expect(shapeFaults(body, "write")).toEqual([]);
	});

	test("accepts a Rules table and a gate with no command or judged", () => {
		const body = BODY.replace("## Contracts", "## Rules\n\n| key | value |\n| --- | --- |\n\n## Contracts").replace(
			"- One move — gate: judged",
			"- One move — gate:",
		);
		expect(shapeProblems(body, "write")).toEqual([]);
		expect(composeSchemaTwo({ content: body }).ok).toBe(true);
	});

	test("keeps requiring a non-empty Goal and at least one Step", () => {
		const emptyGoal = BODY.replace("## Goal\nIt still works.\n\n— not-doing: Nothing else.", "## Goal");
		expect(shapeProblems(emptyGoal, "write").join("\n")).toContain("`## Goal` is empty");
		const noSteps = BODY.replace("## Steps\n- One move — gate: judged", "## Steps\n\n(no step)");
		expect(shapeProblems(noSteps, "write").join("\n")).toContain("holds no step");
	});

	test("leaves a Context with no marks untouched, and accepts bare and backticked paths", () => {
		const none = shapeProblems(BODY.replace("\n— files: ~ src/fetch.ts", ""), "write").join("\n");
		expect(none).not.toContain("malformed");
		const marked = BODY.replace(
			"\n— files: ~ src/fetch.ts",
			"\n— files: + src/new.ts · ~ `docs/a page.md` · − src/old.ts",
		);
		expect(shapeProblems(marked, "write").join("\n")).not.toContain("malformed");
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
		expect(composed.body).toContain("## Files");
		expect(composed.body).toContain("- + `src/bucket.ts`");
		expect(composed.body).toContain("- ~ `src/fetch.ts`");
		const section = composed.body.slice(composed.body.indexOf("## Files"));
		expect(section.indexOf("src/bucket.ts")).toBeLessThan(section.indexOf("src/fetch.ts"));
	});

	test("replaces a hand-written section with the marks' composition", () => {
		const written = `${BODY}\n\n## Files\n\n- ~ \`src/fetch.ts\` — a bucket per host`;
		const composed = composeSchemaTwo({ content: written });
		expect(composed.ok).toBe(true);
		if (!composed.ok) return;
		expect(composed.body.split("## Files")).toHaveLength(2);
		expect(composed.body).not.toContain("a bucket per host");
	});

	test("keeps a hand-written section when no marks name files", () => {
		const unmarked = BODY.replace("— files: ~ src/fetch.ts", "The files are not marked.");
		const composed = composeSchemaTwo({ content: `${unmarked}\n\n## Files\n\n- ~ \`src/hand.ts\`` });
		expect(composed.ok).toBe(true);
		if (!composed.ok) return;
		expect(composed.body).toContain("## Files");
		expect(composed.body).toContain("src/hand.ts");
	});
});

describe("a plan that spells a heading this build does not write", () => {
	/** The same body, under the headings this build no longer writes. */
	const STORED = BODY.replace("## Goal", "## Goal & Non-Goals")
		.replace("## Context", "## Context & Reference Patterns")
		.replace("## Contracts", "## Data & Interface Contracts")
		.replace("## Risks", "## Edge Cases & Failure Modes");

	test("is refused by the heading it is missing, never read as that section", () => {
		// One spelling per section: the two stored required headings are two gaps, and the refusal names
		// the heading to write rather than translating the words that were found; the optional headings
		// are omitted without a gap.
		const said = refusalOf(STORED);
		for (const title of ["Goal", "Context"]) expect(said).toContain(`## ${title}`);
		expect(said).not.toContain("`## Contracts`");
		expect(said).not.toContain("`## Risks`");
	});

	test("and the body under the old heading is not judged by the section it meant", () => {
		// The table row is where a body's grammar lives, so a heading it does not name has no shape to
		// break: the table written under `## Data & Interface Contracts` is a gap, not a refused shape.
		const broken = STORED.replace(
			"## Data & Interface Contracts",
			"## Data & Interface Contracts\n\n| key | value |\n| --- | --- |",
		);
		expect(refusalOf(broken)).not.toContain("holds a table");
	});
});
