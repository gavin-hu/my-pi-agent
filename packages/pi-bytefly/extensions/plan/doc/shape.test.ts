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
import { planSkeleton, sectionTitle } from "./sections.ts";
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

/** A body with three faults at once: no claim, a risk that states none, and a list with no item. */
function threeFaults(): string {
	return BODY.replace("## Goal\nIt still works.\n\n— not-doing: Nothing else.", "## Goal")
		.replace("- A bucket per host could leak — guard: the suite shows it", "Nothing much.")
		.replace("- [ ] It still shows — run: `bun test`.", "| a | b |");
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
		for (const mark of ["— files: ~ `<path>` · + `<path>`", "— guard:", "— gate:", "— run:", "— judged"]) {
			expect(taught).toContain(mark);
			expect(contractBullets().join("\n")).toContain(mark);
			expect(DESCRIPTION, "the description restates no grammar").not.toContain(mark);
		}
		expect(taught).not.toContain("— keeps:");
		expect(taught).not.toContain("— reproduces:");
		// The skeleton teaches the canonical Context mark with angle-bracket placeholders, and hands
		// the writer no competing `## Files` list.
		for (const mark of [
			"— files: ~ `<path>` · + `<path>`",
			"- <rule>",
			"- <contract>",
			"- <risk>",
			"- [ ] <claim> — run: `<command>`",
			"— guard:",
			"— gate:",
			"— run:",
			"— judged",
		]) {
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

	test("a run of unmarked file lines is one fault, with a span and the first line it read", () => {
		// Ten lines of a list are ten lines and one edit; the refusal counted lines where it owed a
		// count of fixes, and printed the specimen for each of them (#1743).
		const unmarked = Array.from({ length: 10 }, (_, at) => `- file-${at + 1}.ts`);
		const problems = shapeProblems(withFiles(unmarked), "write").filter((problem) =>
			problem.includes("no marker and path"),
		);
		expect(problems).toHaveLength(1);
		expect(problems[0]).toContain("lines ");
		expect(problems[0]).toContain("read `file-1.ts`");
	});

	test("a paragraph under the opener is one fault, not one per line", () => {
		const wrapped = BODY.replace(
			"- [ ] It still shows — run: `bun test`.",
			"The wait stops double-waiting.\nSo the second call returns.\nAnd the third waits.",
		);
		const prose = shapeProblems(wrapped, "write").filter((problem) => problem.includes("is prose"));
		expect(prose).toHaveLength(1);
		expect(prose[0]).toContain("lines ");
	});

	test("a line fault carries the line it read, and a section fault carries none", () => {
		const faults = shapeFaults(withFiles(["- a.ts", "- b.ts"]), "write");
		const onLines = faults.filter((fault) => fault.line !== undefined);
		expect(onLines.length).toBeGreaterThan(0);
		for (const fault of onLines) expect(fault.saw, fault.words).toBeTruthy();
		for (const fault of faults.filter((fault) => fault.line === undefined)) expect(fault.saw).toBeUndefined();
	});

	test("no refusal quotes a path the body did not name", () => {
		// The specimen is the row's, and a refusal that quotes it is a sentence a writer cannot act on:
		// the `## Files` refusal printed `- ~ src/a.ts` ten times for ten lines it had read (#1743).
		const bodies = [
			BODY.replace("— files: ~ src/fetch.ts", "— files: junk"),
			threeFaults(),
			BODY.replace("— keeps: it shows → it still shows", "— keeps: it shows"),
		];
		for (const body of bodies) expect(refusalOf(body)).not.toContain("src/a.ts");
	});
});

describe("every fault, not the first", () => {
	test("names three faults in one refusal, and counts them", () => {
		const message = refusalOf(threeFaults());
		expect(message).toContain("4 shape faults");
		expect(message).toContain("`## Goal` is empty");
		expect(message).toContain("`## Risks` states no risk");
		expect(message).toContain("`## Verification`");
		expect(message).toContain("holds a table");
		expect(message).toContain("`## Verification` holds no claim");
	});

	test("still refuses one fault in the one sentence it always used", () => {
		// A single-fault body is the ordinary retry, and its words are the writer's whole instruction.
		const message = refusalOf(
			BODY.replace("- A bucket per host could leak — guard: the suite shows it", "Nothing much."),
		);
		expect(message.startsWith("`## Risks` states no risk")).toBe(true);
		expect(message).not.toContain("shape faults");
	});
});

describe("the kind line's refusal", () => {
	/** The body above, with the kind line it opens on replaced. */
	function withKind(first: string): string {
		// The line is looked up rather than typed twice: a rename that reached the fixture but not this
		// line would leave every case below composing cleanly, and the suite would pass on nothing.
		const opener = "— keeps: it shows → it still shows";
		if (!BODY.includes(opener)) throw new Error("the fixture lost its opener");
		return BODY.replace(opener, first);
	}

	test("prints the specimen to copy, and the value it refused", () => {
		// The round trip #1584 paid for: before this, the sentence named the arrow and showed no line, so
		// a writer whose value carried none had nothing to compare its own words with.
		const message = refusalOf(withKind("— keeps: the layout is unchanged"));
		expect(message).toContain("`— keeps: <what it shows now> → <what it must show after>`");
		expect(message).toContain("this line reads `the layout is unchanged`");
	});

	test("names the same-reading escape for keeps, and for no other kind", () => {
		// A design plan often has no second reading: the page it keeps is the page it keeps. Saying so
		// is the honest write, and only a `keeps` line is owed that sentence.
		expect(refusalOf(withKind("— keeps: the layout is unchanged"))).toContain("the same reading twice");
		const reproduces = refusalOf(withKind("— reproduces: the bug shows"));
		expect(reproduces).toContain("`— reproduces:`");
		expect(reproduces).not.toContain("the same reading twice");
	});

	test("still accepts both spellings of the arrow, and refuses a blank side", () => {
		// The specimen teaches `→`; `->` is what a keyboard produces, and either side blank is a
		// comparison against nothing.
		expect(composeSchemaTwo({ content: withKind("— keeps: none -> three columns") }).ok).toBe(true);
		expect(refusalOf(withKind("— keeps: → three columns"))).toContain("names both readings");
		expect(refusalOf(withKind("— keeps: three columns →"))).toContain("names both readings");
	});

	test("keeps a long value to one line", () => {
		const long = "— keeps: " + "a very long reading ".repeat(6);
		const message = refusalOf(withKind(long));
		expect(message).toContain("this line reads `a very long reading ");
		expect(message).toContain("…");
	});
});

describe("the two readers", () => {
	test("keeps a stored plan's line classes out of the review", () => {
		// A signed plan is a document: the review reports the two classes it always did, and the line
		// grammar this build writes is the write path's. The asymmetry is deliberate — a fault class
		// added to the shared reader would red every plan already on disk.
		const stored = BODY.replace("- [ ] It still shows — run: `bun test`.", "It still shows — run: `bun test`.");
		expect(shapeProblems(stored, "write").join("\n")).toContain("is prose");
		expect(shapeProblems(stored).join("\n")).not.toContain("is prose");
	});

	test("asks the write path for a claim, and asks a stored plan nothing about its count", () => {
		// A plan being saved owes a claim; a stored one is a document a person approved, and the review
		// does not re-litigate a count it cannot add to.
		const noClaim = BODY.replace("- [ ] It still shows — run: `bun test`.\n", "");
		expect(shapeProblems(noClaim, "write").join("\n")).toContain("holds no claim");
		expect(shapeProblems(noClaim).join("\n")).not.toContain("holds no claim");
	});

	test("keeps a stored plan's guardless risk, gateless step, loose rules and malformed mark clean on review", () => {
		// The new checks gate on the write reader: a signed plan written before them is a document,
		// and the review reports only the classes it reported before.
		const stored = BODY.replace(
			"- A bucket per host could leak — guard: the suite shows it",
			"- A bucket per host could leak — the suite shows it",
		)
			.replace("- One move — gate: judged", "- One move.")
			.replace("## Contracts", "## Rules\n\nAny prose here.\n\n## Contracts")
			.replace("— files: ~ src/fetch.ts", "— files: junk");
		const written = shapeProblems(stored, "write").join("\n");
		expect(written).toContain("`## Risks` line");
		expect(written).toContain("has no guard");
		expect(written).toContain("`## Steps` line");
		expect(written).toContain("has no gate");
		expect(written).toContain("`## Rules` states no rule");
		expect(written).toContain("`## Context` line");
		expect(written).toContain("has a malformed file mark");
		const reviewed = shapeProblems(stored).join("\n");
		for (const fault of ["has no guard", "has no gate", "states no rule", "malformed file mark"]) {
			expect(reviewed).not.toContain(fault);
		}
	});
});

describe("the marks the write gate enforces", () => {
	test("names the line and words for a guardless risk, gateless step, loose Rules and malformed file mark", () => {
		const body = BODY.replace(
			"- A bucket per host could leak — guard: the suite shows it",
			"- A bucket per host could leak — the suite shows it",
		)
			.replace("- One move — gate: judged", "- One move.")
			.replace("## Contracts", "## Rules\n\nAny prose here.\n\n## Contracts")
			.replace("— files: ~ src/fetch.ts", "— files: junk");
		const faults = shapeFaults(body, "write");
		const find = (word: string) => faults.find((fault) => fault.words.includes(word));
		expect(find("has no guard")).toMatchObject({
			section: "risks",
			saw: "A bucket per host could leak — the suite shows it",
		});
		expect(find("has no gate")).toMatchObject({ section: "steps", saw: "One move." });
		expect(find("states no rule")).toMatchObject({ section: "rules" });
		expect(find("malformed file mark")).toMatchObject({ section: "context", saw: "— files: junk" });
		for (const word of ["has no guard", "has no gate", "malformed file mark"]) {
			expect(find(word)?.line, word).toBeGreaterThan(0);
		}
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

	test("refuses a Rules table and a gate with no command or judged", () => {
		const body = BODY.replace("## Contracts", "## Rules\n\n| key | value |\n| --- | --- |\n\n## Contracts").replace(
			"- One move — gate: judged",
			"- One move — gate:",
		);
		const words = shapeProblems(body, "write").join("\n");
		expect(words).toContain("`## Rules` holds a table");
		expect(words).toContain("has no gate");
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

	test("refuses malformed marks naming the canonical `·` production and the single-line rule", () => {
		const malformed = ["— files: ~ a.ts, ~ b.ts", "— files:", "— files: ~ a.ts\n  - ~ b.ts", "— files: ~ src/"];
		for (const mark of malformed) {
			const message = refusalOf(BODY.replace("— files: ~ src/fetch.ts", mark));
			expect(message, mark).toContain("malformed file mark");
			expect(message, mark).toContain("·");
			expect(message, mark).toContain("<path>");
			expect(message, mark).toContain("one — files: line");
		}
	});

	test("refuses a second `— files:` line as one line only", () => {
		const message = refusalOf(
			BODY.replace("— files: ~ src/fetch.ts", "— files: ~ src/fetch.ts\n— files: + src/other.ts"),
		);
		expect(message).toContain("has a second — files: line");
		expect(message).toContain("one line only");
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

	test("refuses a hand-written section with no marks, naming the Context line", () => {
		const unmarked = BODY.replace("— files: ~ src/fetch.ts", "The files are not marked.");
		const message = refusalOf(`${unmarked}\n\n## Files\n\n- ~ \`src/hand.ts\``);
		expect(message).toContain("must not be hand-written");
		expect(message).toContain("`## Context`");
	});

	test("keeps the review's disagreement row for a hand-edited stored plan", () => {
		const written = `${BODY}\n\n## Files\n\n- ~ \`src/hand.ts\``;
		const composed = composeSchemaTwo({ content: written });
		expect(composed.ok).toBe(true);
		if (composed.ok) expect(composed.body).not.toContain("src/hand.ts");
		expect(shapeProblems(written).join("\n")).toContain("only the section: src/hand.ts");
	});
});

describe("a plan that spells a heading this build does not write", () => {
	/** The same body, under the headings this build no longer writes. */
	const STORED = BODY.replace("## Goal", "## Goal & Non-Goals")
		.replace("## Context", "## Context & Reference Patterns")
		.replace("## Contracts", "## Data & Interface Contracts")
		.replace("## Risks", "## Edge Cases & Failure Modes");

	test("is refused by the heading it is missing, never read as that section", () => {
		// One spelling per section: the four stored headings are four gaps, and the refusal names the
		// heading to write rather than translating the words that were found.
		const said = refusalOf(STORED);
		for (const title of ["Goal", "Context", "Contracts", "Risks"]) expect(said).toContain(`## ${title}`);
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
