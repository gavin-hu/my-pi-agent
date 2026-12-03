/**
 * A stored schema-1 plan refined into schema 2.
 *
 * The store holds plans nobody will open again, so the migration is lazy: a v1 file reads,
 * approves and closes as it always did, and only a refinement rewrites it. That rewrite is where
 * the promise block becomes sections — transposed, never re-typed — and where the v1 approval is
 * cleared, because a stamp over four fields is not a stamp over a document.
 *
 * The case worth keeping is the one the upgrade *cannot* do: a v1 body has `## Steps` and prose and
 * no `## Context`, and a review needs one, so the refinement is refused and says so.
 */

import { describe, expect, test } from "bun:test";
import { readLedger } from "./ledger.ts";
import { composeSchemaTwo } from "./plan-compose.ts";
import { RECORD_VERSION } from "./record.ts";

/** A schema-1 plan file: the promise block, then the body it was written with. */
function v1(body: string, approved = false): string {
	return [
		"---",
		`plan: ${RECORD_VERSION}`,
		'outcome: "The API answers 429 after ten a second per key."',
		"checks:",
		'  - claim: "Ten pass, the eleventh is refused"',
		"    run: bun test test/limit.test.ts",
		'  - claim: "A person reads the 429 and backs off"',
		"not_doing:",
		'  - "Not renaming a header"',
		"alternatives:",
		'  - chose: "a per-key bucket"',
		'    over: "a per-ip one"',
		'    because: "the abuse is per key"',
		"revision: 4",
		...(approved ? ['approved: { at: "2026-12-02T10:00:00.000Z", promises: 5daabb2 }'] : []),
		"deviations:",
		"  []",
		"comments:",
		"  []",
		"---",
		"",
		body,
	].join("\n");
}

/** A v1 body that already holds the one section a review insists on. */
const BODY = [
	"# Add rate limiting",
	"",
	"## Context",
	"`server.ts` has no bound.",
	"",
	"## Steps",
	"",
	"- [ ] Add the bucket",
	"",
].join("\n");

/** The upgraded file, composed from a v1 plan and an unchanged body. */
function upgraded(content: string): string {
	const composed = composeSchemaTwo({ content: "", previous: content, given: [] });
	if (!composed.ok) throw new Error(`expected an upgrade, refused: ${composed.message}`);
	return composed.text;
}

describe("a v1 plan refined into schema 2", () => {
	test("its promise becomes the sections it names", () => {
		const text = upgraded(v1(BODY));
		expect(text).toContain("## Outcome");
		expect(text).toContain("The API answers 429 after ten a second per key.");
		expect(text).toContain("## Verification");
		expect(text).toContain("- [ ] Ten pass, the eleventh is refused — run: `bun test test/limit.test.ts`");
		expect(text).toContain("- [ ] A person reads the 429 and backs off — judged");
		expect(text).toContain("## Not doing");
		expect(text).toContain("## Considered");
		expect(text).toContain("**a per-key bucket** over a per-ip one — because the abuse is per key");
	});

	test("`## Steps` is renamed to `## Approach`, once", () => {
		const text = upgraded(v1(BODY));
		expect(text).not.toContain("## Steps");
		expect(text).toContain("## Approach");
		expect(text.match(/## Approach/g)?.length).toBe(1);
	});

	test("`## Outcome` lands under the title, where a reader starts", () => {
		const text = upgraded(v1(BODY));
		const lines = text.split("\n");
		expect(lines[0]).toBe("# Add rate limiting");
		expect(lines[2]).toBe("## Outcome");
	});

	test("the revision continues from the v1 count, and the body is signed", () => {
		const composed = composeSchemaTwo({ content: "", previous: v1(BODY), given: [] });
		expect(composed.ok).toBe(true);
		if (!composed.ok) return;
		const read = readLedger(composed.text);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.ledger.revision).toBe(5);
		expect(Object.keys(read.ledger.sections)).toContain("0\u0000Outcome");
	});

	test("a v1 approval does not survive the rewrite", () => {
		const composed = composeSchemaTwo({ content: "", previous: v1(BODY, true), given: [] });
		expect(composed.ok).toBe(true);
		if (!composed.ok) return;
		const read = readLedger(composed.text);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.ledger.approved).toBeUndefined();
	});
});

describe("what the upgrade fills, and what it leaves", () => {
	test("a section the body already holds is not written twice", () => {
		const body = BODY.replace("## Context", "## Outcome\n\nAlready said here.\n\n## Context");
		const text = upgraded(v1(body));
		expect(text.match(/## Outcome/g)?.length).toBe(1);
		expect(text).toContain("Already said here.");
	});

	test("a `## Steps` inside a fence is an example, not the list", () => {
		const body = [
			"# T",
			"",
			"## Context",
			"why",
			"",
			"```text",
			"## Steps",
			"- not this",
			"```",
			"",
			"## Steps",
			"- [ ] real",
			"",
		].join("\n");
		const text = upgraded(v1(body));
		expect(text).toContain("- not this");
		expect(text).toContain("## Approach");
	});

	test("a v1 body with no `## Context` is refused, naming the one section it never had", () => {
		const composed = composeSchemaTwo({ content: "", previous: v1("# T\n\n## Steps\n\n- [ ] one\n"), given: [] });
		expect(composed.ok).toBe(false);
		if (composed.ok) return;
		expect(composed.message).toContain("`## Context`");
	});

	test("a v1 body with no step is refused for the list", () => {
		const composed = composeSchemaTwo({ content: "", previous: v1("# T\n\n## Context\nwhy\n\n## Steps\n"), given: [] });
		expect(composed.ok).toBe(false);
		if (composed.ok) return;
		expect(composed.message).toContain("holds no step");
	});
});
