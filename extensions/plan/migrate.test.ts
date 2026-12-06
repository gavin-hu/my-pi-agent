/**
 * The v1 promise block, and its one migration into the document every reader holds.
 *
 * `readPlanFile` calls the migration for a file a previous build wrote, so nothing above the reader
 * ever holds two dialects. Two kinds of case matter: the block's own rules — a bad line, an unknown
 * key, a file that opens with anything but the fence — and the two facts that cannot travel: the
 * approval, which named the block, and a body that spells the ledger's opener.
 */

import { describe, expect, test } from "bun:test";
import { readLedger } from "./ledger.ts";
import { migrateV1, opensPromiseBlock, parseRecord, RECORD_VERSION } from "./migrate.ts";
import { readPlanFile } from "./plan-file.ts";

/** A v1 file: the promise block, and the body it was written above. */
const V1 = [
	"---",
	`plan: ${RECORD_VERSION}`,
	'outcome: "The API answers 429."',
	"checks:",
	'  - claim: "Ten pass"',
	"    run: bun test test/limit.test.ts",
	'  - claim: "The eleventh is refused"',
	"not_doing:",
	'  - "Not renaming a header"',
	"alternatives:",
	'  - chose: "a per-key bucket"',
	'    over: "a per-ip one"',
	'    because: "the abuse is per key"',
	"revision: 3",
	'approved: { at: "2026-12-02T10:00:00.000Z", promises: 5daabb2 }',
	"deviations:",
	'  - did: "skipped the header rename"',
	'    because: "it broke a client"',
	"comments:",
	'  - field: "checks"',
	"    index: 0",
	'    author: "alice"',
	'    text: "which burst?"',
	"---",
	"",
	"# Limit the bucket",
	"",
	"## Steps",
	"",
	"- [ ] Add the bucket",
].join("\n");

describe("a v1 file migrated into the document", () => {
	test("its promise becomes the sections it names, in the order a reader meets them", () => {
		const read = readPlanFile(V1);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		const body = read.file.body;
		expect(body).toContain("## Outcome");
		expect(body).toContain("The API answers 429.");
		expect(body).toContain("- [ ] Ten pass — run: `bun test test/limit.test.ts`");
		expect(body).toContain("- [ ] The eleventh is refused — judged");
		expect(body).toContain("## Not doing");
		expect(body).toContain("- Not renaming a header");
		expect(body).toContain("## Considered");
		expect(body).toContain("**a per-key bucket** over a per-ip one — because the abuse is per key");
	});

	test("the author's `## Steps` heading is left as it is", () => {
		// Nothing renames a heading now: a stored plan's word is its author's, and `Approach` is read
		// as the same section rather than migrated away.
		const read = readPlanFile(V1);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.file.body).toContain("## Steps");
		expect(read.file.body).not.toContain("## Approach");
	});

	test("a section the body already holds is not added a second time", () => {
		const held = V1.replace("## Steps", "## Outcome\n\nThe API answers 429.\n\n## Steps");
		const read = readPlanFile(held);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.file.body.split("## Outcome")).toHaveLength(2);
	});

	test("the ledger carries the revision and the facts, and no approval", () => {
		const read = readPlanFile(V1);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.file.ledger.revision).toBe(3);
		expect(read.file.ledger.approved).toBeUndefined();
		expect(read.file.ledger.deviations).toEqual([{ did: "skipped the header rename", because: "it broke a client" }]);
		expect(read.file.ledger.comments?.[0]?.text).toBe("which burst?");
	});

	test("the migrated text round-trips through the ledger it writes", () => {
		const read = readPlanFile(V1);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		const opener = "<!-- __PLAN_LEDGER__";
		const rendered = `${read.file.body}\n\n${opener}\n${JSON.stringify(read.file.ledger)}\n-->\n`;
		const again = readLedger(rendered);
		expect(again.ok).toBe(true);
	});

	test("a plan an older build left unapproved reads as a document too", () => {
		const bare = V1.replace('approved: { at: "2026-12-02T10:00:00.000Z", promises: 5daabb2 }\n', "");
		const read = readPlanFile(bare);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.file.ledger.approved).toBeUndefined();
	});

	test("a body that spells the ledger's opener is refused rather than migrated", () => {
		const spoilt = V1.replace("## Steps", "## Steps\n\nThe frame is `<!-- __PLAN_LEDGER__`.");
		const read = migrateV1(spoilt);
		expect(read.ok).toBe(false);
		if (read.ok) return;
		expect(read.error.message).toContain("may not spell the ledger's opener");
	});
});

describe("what the block's reader refuses", () => {
	test("a missing line names the field and the line", () => {
		const broken = V1.replace("revision: 3\n", "");
		const read = parseRecord(broken);
		expect(read.ok).toBe(false);
		if (read.ok) return;
		expect(read.error.field).toBe("revision");
		expect(read.error.line).toBeGreaterThan(0);
	});

	test("an unknown key is named against the block's own list", () => {
		const stray = V1.replace("revision: 3\n", "revision: 3\nsurprise: yes\n");
		const read = parseRecord(stray);
		expect(read.ok).toBe(false);
		if (read.ok) return;
		expect(read.error.message).toContain("surprise");
	});

	test("the fence is what makes a file a block, not the text above it", () => {
		expect(opensPromiseBlock(V1)).toBe(true);
		expect(opensPromiseBlock(`\n${V1}`)).toBe(false);
		const read = parseRecord(`\n${V1}`);
		expect(read.ok).toBe(false);
	});
});
