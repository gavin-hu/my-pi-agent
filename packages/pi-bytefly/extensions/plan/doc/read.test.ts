/**
 * One document out of one body.
 *
 * The case that matters is the derivation: a plan's promise is *read out of its prose* — no second
 * copy in the file — and a `## Considered` line that says only a reason still gives the bands
 * something to draw. A schema-1 block is not a second input any more: it is a refusal that names the
 * rewrite, so no surface has to answer two dialects.
 */

import { describe, expect, test } from "bun:test";
import { readPlanDocument } from "./projections.ts";
import { LEDGER_SCHEMA, renderLedger } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";

/** A schema-2 file with the same words, in sections. */
const V2_BODY = [
	"# Add rate limiting",
	"",
	"## Goal",
	"The API answers 429.",
	"",
	"— not-doing: Not renaming a header",
	"",
	"## Steps",
	"",
	"- [ ] Add the bucket",
	"",
	"## Verification",
	"",
	"— keeps: ten pass → ten still pass",
	"",
	"- [ ] Ten pass — run: `bun test test/limit.test.ts`",
	"",
	"## Contracts",
	"",
	"— none: no interface moves in this plan",
	"",
	"## Considered",
	"",
	"- **a per-key bucket** over a per-ip one — because the abuse is per key",
].join("\n");

/** A schema-2 file: the body, then a ledger. */
function v2(body = V2_BODY): string {
	return `${body}\n\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 2, sections: {}, deviations: [] })}`;
}

/** The same file, carrying the notes a review filed against its sections. */
function v2WithNotes(): string {
	return `${V2_BODY}\n\n${renderLedger({
		schema: LEDGER_SCHEMA,
		revision: 2,
		sections: {},
		deviations: [],
		notes: [
			{
				at: "2026-12-09T10:00:00.000Z",
				section: "outcome",
				quote: "The API answers 429.",
				text: "say what the 429 answers",
			},
		],
	})}`;
}

describe("a schema-1 plan as a file", () => {
	test("is refused, and the refusal names the rewrite rather than a dialect", () => {
		const read = readPlanDocument('---\nplan: 1\noutcome: "The API answers 429."\n---\n\n## Steps\n- [ ] one\n');
		expect(read.ok).toBe(false);
		if (read.ok) return;
		expect(read.error.message).toContain("schema-1");
		expect(read.error.message).toContain("write the plan again");
	});
});

describe("a schema-2 plan as a document", () => {
	test("its notes are the ledger's, so the page and the terminal read one list", () => {
		const read = readPlanDocument(v2WithNotes());
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.notes).toEqual([
			{
				at: "2026-12-09T10:00:00.000Z",
				section: "outcome",
				quote: "The API answers 429.",
				text: "say what the 429 answers",
			},
		]);
	});

	test("a plan with no notes answers an empty list, not a missing one", () => {
		const read = readPlanDocument(v2());
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.notes).toEqual([]);
	});

	test("the promise is read out of the sections, not kept beside them", () => {
		const read = readPlanDocument(v2());
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.promise).toEqual({
			outcome: "The API answers 429.",
			kind: { key: "keeps", readings: { before: "ten pass", after: "ten still pass" } },
			checks: [{ claim: "Ten pass", run: "bun test test/limit.test.ts" }],
			not_doing: ["Not renaming a header"],
			alternatives: [{ chose: "a per-key bucket", over: "a per-ip one", because: "the abuse is per key" }],
		});
	});

	test("its steps are the `## Steps` list", () => {
		const read = readPlanDocument(v2());
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.steps.map((step) => step.content)).toEqual(["Add the bucket"]);
	});

	test("the body carries no note: a comment a reader writes is a record, not a quote in the prose", () => {
		const read = readPlanDocument(v2());
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.body).not.toContain("[!REVIEW]");
		expect(read.document.notes).toEqual([]);
	});
});

describe("what a thin plan answers", () => {
	test("a `## Considered` line with only a reason still splits", () => {
		const body = V2_BODY.replace(
			"- **a per-key bucket** over a per-ip one — because the abuse is per key",
			"- **a queue** — because a queue moves the pain later",
		);
		const read = readPlanDocument(v2(body));
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.promise.alternatives).toEqual([{ chose: "a queue", because: "a queue moves the pain later" }]);
	});

	test("a missing `## Goal` is an empty promise, not a failed read", () => {
		const body = V2_BODY.replace("## Goal\nThe API answers 429.\n", "");
		const read = readPlanDocument(v2(body));
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.promise.outcome).toBe("");
	});

	test("an unreadable file is a refusal, not a document with nothing in it", () => {
		const read = readPlanDocument("# A plan with no schema\n\nprose\n");
		expect(read.ok).toBe(false);
	});
});
