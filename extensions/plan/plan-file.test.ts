/**
 * The schema dispatcher: which plan file this is, and the body that goes with it.
 *
 * The case worth keeping is the one that is refused rather than resolved — a file carrying a
 * promise block *and* a ledger. No writer makes one, so reading it either way would hide the half
 * a person did not mean to leave behind.
 */

import { describe, expect, test } from "bun:test";
import { LEDGER_MARKER, LEDGER_SCHEMA, type PlanLedger, renderLedger } from "./ledger.ts";
import { readPlanFile } from "./plan-file.ts";
import { parseRecord, RECORD_VERSION } from "./record.ts";

const BODY = "# Add rate limiting\n\n## Outcome\nThe API answers 429.\n";

const LEDGER: PlanLedger = {
	schema: LEDGER_SCHEMA,
	revision: 1,
	sections: { "0\u0000Outcome": "3f9a1c2" },
	deviations: [],
};

const V1 = [
	"---",
	`plan: ${RECORD_VERSION}`,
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

describe("the schema a file is in", () => {
	test("a ledger at the end makes it schema 2, and the body is every line above it", () => {
		const read = readPlanFile(`${BODY}\n${renderLedger(LEDGER)}`);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.file.schema).toBe(2);
		expect(read.file.schema === 2 ? read.file.ledger : undefined).toEqual(LEDGER);
		expect(read.file.body).toBe(BODY.trimEnd());
	});

	test("a fence on line 1 with no ledger makes it schema 1, and the body excludes the block", () => {
		const read = readPlanFile(V1);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.file.schema).toBe(1);
		expect(read.file.schema === 1 ? read.file.record.outcome : undefined).toBe("The API answers 429.");
		expect(read.file.body).toBe("## Steps\n- [ ] Bound the store");
	});

	test("a `---` inside a schema-2 body is prose, not a second schema", () => {
		const text = `${BODY}\n---\n\nafter a rule\n\n${renderLedger(LEDGER)}`;
		const read = readPlanFile(text);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.file.schema).toBe(2);
		expect(read.file.body).toContain("after a rule");
	});
});

describe("what the dispatcher refuses", () => {
	test("a file that is neither a ledger nor a block names both schemas", () => {
		const read = readPlanFile("# A plan\n\nNo block.");
		expect(read.ok).toBe(false);
		if (read.ok) return;
		expect(read.error.line).toBe(1);
		expect(read.error.message).toContain("neither");
	});

	test("an empty file is not a plan either", () => {
		const read = readPlanFile("");
		expect(read.ok).toBe(false);
	});

	test("a file carrying both is refused rather than resolved", () => {
		const read = readPlanFile(`${V1}\n${renderLedger(LEDGER)}`);
		expect(read.ok).toBe(false);
		if (read.ok) return;
		expect(read.error.message).toContain("both");
	});

	test("a broken ledger's own refusal is passed through unchanged", () => {
		const text = `${BODY}\n<!-- plan-ledger: machine-written, do not edit -->\n<!--\n{ "schema": 9, "revision": 1, "sections": {}, "deviations": [] }\n-->\n`;
		const read = readPlanFile(text);
		expect(read.ok).toBe(false);
		if (read.ok) return;
		expect(read.error.field).toBe("schema");
		expect(read.error.message).toContain("schema 2");
	});

	test("a broken block's own refusal is passed through unchanged", () => {
		const broken = V1.replace("revision: 1\n", "");
		const read = readPlanFile(broken);
		const block = parseRecord(broken);
		expect(read.ok).toBe(false);
		expect(block.ok).toBe(false);
		if (read.ok || block.ok) return;
		expect(read.error).toEqual(block.error);
	});

	test("the marker alone, with nothing under it, is a ledger that is not closed", () => {
		const read = readPlanFile(`${BODY}\n${LEDGER_MARKER}\n`);
		expect(read.ok).toBe(false);
		if (read.ok) return;
		expect(read.error.message).toContain("not closed");
	});
});
