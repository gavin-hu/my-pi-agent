/**
 * `## Verification`'s one grammar: what it reads, and every line it refuses.
 *
 * One pass answers three questions — the opener, the claims, and what else the body says — and this
 * suite is the falsifier for the two holes it closes: a keeps line (or six) that read as nothing,
 * and a fault that named the proof suffix where the missing thing was the bullet. The reader split
 * is pinned here too: the write path owns the whole grammar, and only the two classes a plan written
 * before it could earn are reported by the review.
 */

import { describe, expect, test } from "bun:test";
import { kindOf, scanVerification } from "./verification.ts";

/** A plan body holding only `## Verification`, so a fault's line number is the one a writer counts. */
const section = (lines: readonly string[]): string => ["## Verification", ...lines].join("\n");

/** Every fault the body earns, in the words the refusal prints. */
import { faultText } from "./shape.ts";

const faults = (markdown: string): string[] =>
	scanVerification(markdown).faults.map((fault) =>
		faultText({
			section: "verification",
			words: fault.words,
			...(fault.line === undefined ? {} : { line: fault.line + 1 }),
		}),
	);

describe("what the section reads", () => {
	test("the opener and its claims, each with its proof and its place", () => {
		const scan = scanVerification(
			section([
				"— keeps: `bun test` green → still green",
				"",
				"- [ ] Both suites pass — run: `bun test a && bun test b`",
				"- [x] The page reads well — judged: the reviewer read it",
			]),
		);
		expect(scan.faults).toEqual([]);
		expect(scan.opener?.key).toBe("keeps");
		expect(scan.opener?.readings).toEqual({ before: "`bun test` green", after: "still green" });
		expect(scan.claims.map((claim) => claim.claim)).toEqual(["Both suites pass", "The page reads well"]);
		expect(scan.claims.map((claim) => claim.index)).toEqual([1, 2]);
		expect(scan.claims[0]?.run).toBe("bun test a && bun test b");
		expect(scan.claims[1]?.judged).toBe("the reviewer read it");
		expect(scan.claims[1]?.item.status).toBe("completed");
	});

	test("reads glued em dashes and CJK-parenthesis proof reasons", () => {
		const scan = scanVerification(section(["- [ ] 中文结论）— judged（理由）", "- [ ] 命令通过；— run: `bun test`"]));
		expect(scan.faults).toEqual([]);
		expect(scan.claims.map((claim) => claim.claim)).toEqual(["中文结论）", "命令通过；"]);
		expect(scan.claims[0]?.judged).toBe("（理由）");
		expect(scan.claims[1]?.run).toBe("bun test");
	});

	test("a claim that wraps is one claim, not the prose it wrapped from", () => {
		const scan = scanVerification(
			section([
				"— reproduces: it fails → it passes",
				"",
				"- [ ] A claim that wraps",
				"  onto its second line — run: `bun test`",
			]),
		);
		expect(scan.faults).toEqual([]);
		expect(scan.claims).toHaveLength(1);
		expect(scan.claims[0]?.claim).toBe("A claim that wraps onto its second line");
		expect(scan.claims[0]?.run).toBe("bun test");
	});

	test("a heading this build does not write is not the section, and earns no fault here", () => {
		// `## Definition of Done` was this section's spelling two renames ago. The scanner reads the
		// table's one heading, so a body that still says it holds no section here — the missing-section
		// fault is where the rename is named, and this scanner is not a second place to say it.
		const scan = scanVerification(["## Definition of Done", "", "— keeps: a → a", "", "- [ ] One — judged"].join("\n"));
		expect(scan).toEqual({ claims: [], faults: [] });
	});

	test("a body with no `## Verification` is a missing section, not a fault here", () => {
		expect(scanVerification("# Title\n\n## Context\n\nwhy\n")).toEqual({ claims: [], faults: [] });
	});
});

describe("every line that is not the opener or a claim", () => {
	test("a claim may be the section's first line, with no opener", () => {
		const scan = scanVerification(section(["- [ ] One — judged"]));
		expect(scan.faults).toEqual([]);
		expect(scan.opener).toBeUndefined();
		expect(scan.claims.map((claim) => claim.claim)).toEqual(["One"]);
	});

	test("a stored opener still parses and renders its kind", () => {
		const scan = scanVerification(section(["— keeps: it shows → it still shows", "- [ ] One — judged"]));
		expect(scan.faults).toEqual([]);
		expect(scan.opener?.key).toBe("keeps");
		expect(kindOf(section(["— reproduces: it fails → it passes", "- [ ] One — judged"]))).toEqual({
			key: "reproduces",
			readings: { before: "it fails", after: "it passes" },
		});
	});

	test("an opener below prose is named twice, once per line", () => {
		const said = faults(section(["The wait stops double-waiting.", "— keeps: a → b", "- [ ] One — judged"]));
		expect(said.join(" ")).toContain("`## Verification` line 2: is prose");
		expect(said.join(" ")).toContain("`## Verification` line 3: is a second `— keeps:`");
	});

	test("a second opener is a fault, not a line a reader keeps", () => {
		const said = faults(section(["— keeps: a → b", "— keeps: c → d", "- [ ] One — judged"]));
		expect(said.some((said) => said.includes("line 3: is a second `— keeps:`"))).toBe(true);
	});

	test("an opener with one reading prints the specimen it owes", () => {
		const said = faults(section(["— keeps: the layout is unchanged", "- [ ] One — judged"]));
		expect(said.join(" ")).toContain(
			"names both readings, `— keeps: <what it shows now> → <what it must show after>`; this line reads `the layout is unchanged`",
		);
		expect(said.join(" ")).toContain("the same reading twice");
	});

	test("a dash-led line that is not the opener is told what a claim is", () => {
		const said = faults(section(["— keeps: a → b", "— Three variants exist — judged", "- [ ] One — judged"]));
		expect(said.some((why) => why.includes("opens with a dash"))).toBe(true);
		// It is a dash-led line, not prose: the fix is the checkbox, and the sentence says so.
		expect(said.join(" ")).toContain("a claim is `- [ ]");
	});

	test("a claim that is a plain bullet is told the checkbox it owes", () => {
		const said = faults(section(["— keeps: a → b", "- One — judged"]));
		expect(said.join(" ")).toContain("a claim is a checkbox");
	});

	test("words that mention a kind line are prose or a claim, never the opener", () => {
		// `lineAttributeOf` reads a *trailing* attribute and the opener walk used to accept a `- `
		// bullet, so prose naming a kind line became the section's second opener — and a claim whose
		// words did the same earned three faults, none naming its own defect (#1743).
		const said = faults(section(["— keeps: a → b", "- [ ] One — judged", "So the `— keeps:` value names the pair."]));
		expect(said.join(" ")).toContain("is prose");
		expect(said.join(" ")).not.toContain("is a second");
		expect(said.join(" ")).not.toContain("names both readings");
	});

	test("a plain bullet on the first line is a claim, not an opener", () => {
		// With the opener optional, a non-opener line is read by its own class: a bullet is a claim
		// owing a box and a proof, never a near-opener fault.
		const said = faults(section(["- the chip's words — keeps: live, working"]));
		expect(said).toHaveLength(2);
		expect(said.join(" ")).toContain("a claim is a checkbox");
		expect(said.join(" ")).toContain("a claim names its proof");
		expect(said.join(" ")).not.toContain("is a second");
		expect(said.join(" ")).not.toContain("names both readings");
	});

	test("a kind line typed as a plain bullet is one fault, named as a list marker", () => {
		const scan = scanVerification(section(["- keeps: a → b", "- [ ] One — judged"]));
		expect(scan.faults).toHaveLength(1);
		expect(scan.faults[0]?.words).toContain("is a kind line with a list marker");
		expect(scan.faults[0]?.words).toContain("<what it shows now> → <what it must show after>");
		expect(scan.faults[0]?.text).toBe("keeps: a → b");
	});

	test("a plain bullet that opens a kind key names the list marker wherever it sits", () => {
		const said = faults(section(["— keeps: a → b", "- [ ] One — judged", "- reproduces: it fails → it passes"]));
		expect(said).toHaveLength(1);
		expect(said.join(" ")).toContain("is a kind line with a list marker");
	});

	test("a checkbox that opens a kind key stays a claim, not a list-marker near miss", () => {
		const said = faults(section(["— keeps: a → b", "- [ ] keeps: a → b — judged"]));
		expect(said).toEqual([]);
	});

	test("a claim with no proof is told both spellings", () => {
		const said = faults(section(["— keeps: a → b", "- [ ] One"]));
		expect(said.join(" ")).toContain("a claim names its proof");
	});

	test("a nested bullet is a note, and pointed at the section that takes it", () => {
		const said = faults(section(["— keeps: a → b", "- [ ] One — judged", "  - the detail"]));
		expect(said.join(" ")).toContain("is a nested bullet");
		expect(said.join(" ")).toContain("`## Steps`");
	});

	test("a wrapped nested item is one fault, at the line that owns it", () => {
		// An item owns its continuation, so the second line is the same note rather than a second
		// thing to write: one sentence, at the line a writer starts from.
		const said = faults(
			section(["— keeps: a → b", "- [ ] One — judged", "  - the detail", "    and the line it wraps to"]),
		);
		expect(said).toHaveLength(1);
		expect(said.join(" ")).toContain("line 4: is a nested bullet");
	});

	test("a fence and a table are refused, and the fenced rows are not called a table", () => {
		const said = faults(section(["— keeps: a → b", "```text", "| a | b |", "```", "- [ ] One — judged"]));
		expect(said.join(" ")).toContain("starts a fenced block");
		expect(said.join(" ")).not.toContain("holds a table");
		const table = faults(section(["— keeps: a → b", "| a | b |", "- [ ] One — judged"]));
		expect(table.join(" ")).toContain("holds a table");
	});

	test("a `###` ends the claims and is named rather than swallowing them", () => {
		const said = faults(section(["— keeps: a → b", "- [ ] One — judged", "### The example", "- [ ] Not a claim"]));
		expect(said.join(" ")).toContain("is a heading");
	});

	test("`— none:` is not an answer the section takes", () => {
		const said = faults(section(["— keeps: a → b", "— none: nothing to prove"]));
		expect(said.join(" ")).toContain("opens with a dash");
		expect(said.join(" ")).toContain("holds no claim");
	});

	test("only the opener is told it is not a claim", () => {
		const said = faults(section(["— keeps: a → b"]));
		expect(said.join(" ")).toContain("holds no claim: the opener is not a claim");
	});

	test("an empty section refuses for holding no claim", () => {
		const said = faults(section([]));
		expect(said.join(" ")).toContain("holds no claim");
		expect(said.join(" ")).not.toContain("line 1 is");
	});
});

describe("the two readers", () => {
	/** A plan an older build wrote: claims as plain bullets, and no opener at all. */
	const STORED = section(["- One — judged", "- Two — run: `bun test`"]);

	test("the write path owns the grammar the review did not report before", () => {
		// A signed plan is a document: the review reported the missing claim count and the table,
		// and never re-litigated the line classes a later grammar added.
		const scan = scanVerification(STORED);
		expect(scan.faults.length).toBeGreaterThan(0);
		for (const fault of scan.faults) expect(fault.reader).toBe("write");
	});

	test("a stored body mixing a checkbox and a plain bullet keeps every index", () => {
		// The projection reads every top-level item, so the write gate's checkbox requirement cannot
		// renumber a plan already on disk: a tick, the close and the outline all count this list.
		const scan = scanVerification(section(["- One — judged", "- [ ] Two — run: `bun test`", "- [x] Three — judged"]));
		expect(scan.claims.map((claim) => claim.index)).toEqual([1, 2, 3]);
		expect(scan.claims.map((claim) => claim.claim)).toEqual(["One", "Two", "Three"]);
		expect(scan.claims.map((claim) => claim.item.status)).toEqual(["pending", "pending", "completed"]);
	});

	test("the two classes a plan written before the grammar could earn are shared", () => {
		const table = scanVerification(section(["— keeps: a → b", "| a | b |", "- [ ] One — judged"])).faults.find(
			(fault) => fault.words.includes("holds a table"),
		);
		expect(table?.reader).toBeUndefined();
		const opener = scanVerification(section(["— keeps: one reading", "- [ ] One — judged"])).faults.find((fault) =>
			fault.words.includes("names both readings"),
		);
		expect(opener?.reader).toBeUndefined();
	});
});

describe("the kind a plan declares", () => {
	test("is the opener's key and pair, without its line", () => {
		expect(kindOf(section(["— reproduces: `bun test` fails → passes", "- [ ] One — judged"]))).toEqual({
			key: "reproduces",
			readings: { before: "`bun test` fails", after: "passes" },
		});
	});

	test("is nothing for a plan that declares nothing", () => {
		expect(kindOf(section(["- [ ] One — judged"]))).toBeUndefined();
	});
});
