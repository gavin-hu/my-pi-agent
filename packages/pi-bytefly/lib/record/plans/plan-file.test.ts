/**
 * The one reader a plan file has: which shape it is, and the body that goes with it.
 *
 * The cases worth keeping are the two refusals that name a rewrite — a schema-1 promise block and a
 * ledger whose schema is not this build's — and the body a ledger file answers with, which is every
 * line above the frame and nothing else.
 */

import { describe, expect, test } from "bun:test";
import { LEDGER_MARKER, LEDGER_SCHEMA, type PlanLedger, renderLedger } from "./ledger.ts";
import { readPlanFile, stateOf } from "./plan-file.ts";

const BODY = "# Add rate limiting\n\n## Goal\nThe API answers 429.\n";

const LEDGER: PlanLedger = {
	schema: LEDGER_SCHEMA,
	revision: 1,
	sections: { outcome: "3f9a1c2" },
	deviations: [],
};

const V1 = [
	"---",
	"plan: 1",
	'outcome: "The API answers 429."',
	"checks:",
	'  - claim: "the eleventh request is refused"',
	"not_doing:",
	'  - "not renaming a header"',
	"revision: 1",
	"deviations:",
	"  []",
	"comments:",
	"  []",
	"---",
	"",
	"## Steps",
	"- [ ] Bound the store",
].join("\n");

describe("the one shape a file is read as", () => {
	test("a ledger at the end is the document, and the body is every line above it", () => {
		const read = readPlanFile(`${BODY}\n${renderLedger(LEDGER)}`);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.file.ledger).toEqual(LEDGER);
		expect(read.file.body).toBe(BODY.trimEnd());
	});

	test("a promise block is refused on line 1, naming the rewrite", () => {
		const read = readPlanFile(V1);
		expect(read.ok).toBe(false);
		if (read.ok) return;
		expect(read.error.line).toBe(1);
		expect(read.error.message).toContain("schema-1");
		expect(read.error.message).toContain(`schema ${LEDGER_SCHEMA}`);
		expect(read.error.message).toContain("write the plan again");
	});

	test("a `---` inside a body is prose, not a second shape", () => {
		const text = `${BODY}\n---\n\nafter a rule\n\n${renderLedger(LEDGER)}`;
		const read = readPlanFile(text);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.file.body).toContain("after a rule");
	});
});

describe("the state the one reader reports", () => {
	test("a plan with no ledger and a promise block are both unrecorded, naming why", () => {
		const bare = stateOf("# A plan\n\nNo ledger.");
		expect(bare.state).toBe("unrecorded");
		expect(bare.record?.line).toBe(1);
		expect(bare.record?.message).toContain("holds none");
		const legacy = stateOf(V1);
		expect(legacy.state).toBe("unrecorded");
		expect(legacy.record?.message).toContain("schema-1");
	});

	test("a ledger without an approval is unsigned, and one with it is approved", () => {
		const unsigned = stateOf(`${BODY}\n${renderLedger(LEDGER)}`);
		expect(unsigned).toEqual({ state: "unsigned" });
		const approved = stateOf(
			`${BODY}\n${renderLedger({
				...LEDGER,
				approved: { at: "2026-12-03T02:59:50.816Z", sections: LEDGER.sections },
			})}`,
		);
		expect(approved).toEqual({ state: "approved" });
	});

	test("a close outranks the approval, and carries the merge and the unproven count", () => {
		const closed = stateOf(
			`${BODY}\n${renderLedger({
				...LEDGER,
				approved: { at: "2026-12-03T02:59:50.816Z", sections: LEDGER.sections },
				closed: {
					at: "2026-12-03T18:20:00.000Z",
					merge: "a1b2c3d",
					unproven: ["d4e5f60", "0123456"],
				},
			})}`,
		);
		expect(closed).toEqual({ state: "closed", close: { merge: "a1b2c3d", unproven: 2 } });
	});
});

describe("what the reader refuses", () => {
	test("a file with no ledger says so on line 1", () => {
		const read = readPlanFile("# A plan\n\nNo ledger.");
		expect(read.ok).toBe(false);
		if (read.ok) return;
		expect(read.error.line).toBe(1);
		expect(read.error.message).toContain("holds none");
	});

	test("an empty file is not a plan either", () => {
		const read = readPlanFile("");
		expect(read.ok).toBe(false);
	});

	test("a broken ledger's own refusal is passed through unchanged", () => {
		const text = `${BODY}\n<!-- plan-ledger: machine-written, do not edit -->\n<!--\n{ "schema": 9, "revision": 1, "sections": {}, "deviations": [] }\n-->\n`;
		const read = readPlanFile(text);
		expect(read.ok).toBe(false);
		if (read.ok) return;
		expect(read.error.field).toBe("schema");
		expect(read.error.message).toContain(`schema ${LEDGER_SCHEMA}`);
	});

	test("the opener alone, with nothing under it, is a ledger that is not closed", () => {
		const read = readPlanFile(`${BODY}\n${LEDGER_MARKER}\n`);
		expect(read.ok).toBe(false);
		if (read.ok) return;
		expect(read.error.message).toContain("not closed");
	});
});
