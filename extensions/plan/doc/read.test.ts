/**
 * One document out of two dialects.
 *
 * The cases that matter are the two derivations: a schema-2 plan's promise is *read out of its
 * prose* — no second copy in the file — and a `## Considered` line that says only a reason still
 * gives the bands something to draw. A surface asking the document never learns which schema it
 * holds, so a v1 file and a v2 file with the same words must answer the same four things.
 */

import { describe, expect, test } from "bun:test";
import { readPlanDocument } from "./projections.ts";
import { LEDGER_SCHEMA, renderLedger } from "../ledger.ts";
import { RECORD_VERSION } from "../record.ts";

/** A schema-1 file with the four promise fields and a step list. */
const V1 = [
	"---",
	`plan: ${RECORD_VERSION}`,
	'outcome: "The API answers 429."',
	"checks:",
	'  - claim: "Ten pass"',
	"    run: bun test test/limit.test.ts",
	"not_doing:",
	'  - "Not renaming a header"',
	"alternatives:",
	'  - chose: "a per-key bucket"',
	'    over: "a per-ip one"',
	'    because: "the abuse is per key"',
	"revision: 2",
	'approved: { at: "2026-12-02T10:00:00.000Z", promises: 5daabb2 }',
	"deviations:",
	"  []",
	"comments:",
	'  - field: "checks"',
	"    index: 0",
	'    author: "alice"',
	'    text: "which burst?"',
	"---",
	"",
	"## Steps",
	"",
	"- [ ] Add the bucket",
].join("\n");

/** A schema-2 file with the same words, in sections. */
const V2_BODY = [
	"# Add rate limiting",
	"",
	"## Outcome",
	"The API answers 429.",
	"",
	"## Approach",
	"",
	"- [ ] Add the bucket",
	"",
	"## Verification",
	"",
	"- [ ] Ten pass — run: `bun test test/limit.test.ts`",
	"",
	"## Not doing",
	"",
	"- Not renaming a header",
	"",
	"## Considered",
	"",
	"- **a per-key bucket** over a per-ip one — because the abuse is per key",
].join("\n");

/** A schema-2 file: the body, then a ledger. */
function v2(body = V2_BODY): string {
	return `${body}\n\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 2, sections: {}, deviations: [] })}`;
}

/** The same file, carrying the field notes a review page wrote into its ledger. */
function v2WithNotes(): string {
	return `${V2_BODY}\n\n${renderLedger({
		schema: LEDGER_SCHEMA,
		revision: 2,
		sections: {},
		deviations: [],
		comments: [{ field: "outcome", author: "lily", text: "say what the 429 answers" }],
	})}`;
}

describe("a schema-1 plan as a document", () => {
	test("the four fields are the promise, as the block words them", () => {
		const read = readPlanDocument(V1);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.schema).toBe(1);
		expect(read.document.promise).toEqual({
			outcome: "The API answers 429.",
			checks: [{ claim: "Ten pass", run: "bun test test/limit.test.ts" }],
			not_doing: ["Not renaming a header"],
			alternatives: [{ chose: "a per-key bucket", over: "a per-ip one", because: "the abuse is per key" }],
		});
	});

	test("its steps are the `## Steps` list, and its comments ride with it", () => {
		const read = readPlanDocument(V1);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.steps.map((step) => step.content)).toEqual(["Add the bucket"]);
		expect(read.document.comments[0]?.text).toBe("which burst?");
	});

	test("the approval it carries names the promise digest", () => {
		const read = readPlanDocument(V1);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.approved).toEqual({ at: "2026-12-02T10:00:00.000Z", promises: "5daabb2" });
	});
});

describe("a schema-2 plan as a document", () => {
	test("its notes are the ledger's, so the page and the terminal read one list", () => {
		const read = readPlanDocument(v2WithNotes());
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.comments).toEqual([{ field: "outcome", author: "lily", text: "say what the 429 answers" }]);
	});

	test("a plan with no notes answers an empty list, not a missing one", () => {
		const read = readPlanDocument(v2());
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.comments).toEqual([]);
	});

	test("the promise is read out of the sections, not kept beside them", () => {
		const read = readPlanDocument(v2());
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.schema).toBe(2);
		expect(read.document.promise).toEqual({
			outcome: "The API answers 429.",
			checks: [{ claim: "Ten pass", run: "bun test test/limit.test.ts" }],
			not_doing: ["Not renaming a header"],
			alternatives: [{ chose: "a per-key bucket", over: "a per-ip one", because: "the abuse is per key" }],
		});
	});

	test("its steps are the `## Approach` list", () => {
		const read = readPlanDocument(v2());
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.steps.map((step) => step.content)).toEqual(["Add the bucket"]);
	});

	test("no block comments: a schema-2 comment is a quote in the body", () => {
		const read = readPlanDocument(v2());
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.document.comments).toEqual([]);
	});

	test("the same words in two schemas read as the same document", () => {
		const one = readPlanDocument(V1);
		const two = readPlanDocument(v2());
		expect(one.ok && two.ok).toBe(true);
		if (!one.ok || !two.ok) return;
		expect(two.document.promise).toEqual(one.document.promise);
		expect(two.document.steps).toEqual(one.document.steps);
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

	test("a missing `## Outcome` is an empty promise, not a failed read", () => {
		const body = V2_BODY.replace("## Outcome\nThe API answers 429.\n", "");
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
