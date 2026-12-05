/**
 * What `write` refuses before it writes: a promise field, a missing section, an empty list.
 *
 * Every refusal is one sentence a model can act on in one call — the section it names, or the
 * field whose sentence belongs in a section — because a refusal that only says "invalid" costs the
 * same round trip and teaches nothing. The last group is the one that matters to a reviewer: a
 * plan approved with no claim and no exclusion is a plan nobody can be held to.
 */

import { describe, expect, test } from "bun:test";
import { LEDGER_SCHEMA, readLedger } from "./ledger.ts";
import { composeSchemaTwo, type ComposeInput } from "./plan-compose.ts";
import { signatureMap } from "./signature.ts";

/** A body holding every required section, so a case can remove exactly one. */
const BODY = [
	"# Add rate limiting",
	"",
	"## Outcome",
	"The API answers 429 after ten requests a second per key.",
	"",
	"## Context",
	"`server.ts` has no per-client bound.",
	"",
	"## Not doing",
	"",
	"- Not renaming a header",
	"",
	"## Changes",
	"",
	"### API",
	"",
	"- `GET /items` answers 429 after ten a second",
	"",
	"## Risks",
	"",
	"- A burst from one key is refused — the suite names the boundary",
	"",
	"## Verification",
	"",
	"- [ ] Ten pass, the eleventh is refused — run: `bun test test/limit.test.ts`",
	"",
	"## Approach",
	"",
	"- [ ] Add the bucket",
	"- [ ] Wire the middleware",
	"",
	"## File changes",
	"",
	"- ~ `server.ts` — a bucket per client key",
	"",
].join("\n");

/** The refusal a compose earns, or a failure saying it composed. */
function refusalOf(input: Partial<ComposeInput>): string {
	const composed = composeSchemaTwo({ content: BODY, given: [], ...input });
	if (composed.ok) throw new Error("expected a refusal, composed cleanly");
	return composed.message;
}

describe("a promise field has no place in a schema-2 write", () => {
	test("`outcome` is refused, and renamed to its section", () => {
		const message = refusalOf({ given: ["outcome"] });
		expect(message).toContain("`outcome` is `## Outcome` now");
	});

	test("each of the four names its own section", () => {
		expect(refusalOf({ given: ["checks"] })).toContain("`## Verification`");
		expect(refusalOf({ given: ["not_doing"] })).toContain("`## Not doing`");
		expect(refusalOf({ given: ["alternatives"] })).toContain("`## Considered`");
	});

	test("no field given is the ordinary write", () => {
		const composed = composeSchemaTwo({ content: BODY, given: [] });
		expect(composed.ok).toBe(true);
	});
});

describe("a plan a review cannot be held to", () => {
	const missing = (heading: string): string => refusalOf({ content: BODY.replace(heading, "## Something else") });

	test("no `## Outcome`", () => {
		expect(missing("## Outcome")).toContain("`## Outcome`");
	});

	test("no `## Context`", () => {
		expect(missing("## Context")).toContain("`## Context`");
	});

	test("no `## Approach`", () => {
		expect(missing("## Approach")).toContain("`## Approach`");
	});

	test("no `## Verification`", () => {
		expect(missing("## Verification")).toContain("`## Verification`");
	});

	test("no `## Not doing`", () => {
		expect(missing("## Not doing")).toContain("`## Not doing`");
	});

	test("`## Approach` holding no step is refused for the list, not the heading", () => {
		const message = refusalOf({ content: BODY.replace("- [ ] Add the bucket\n- [ ] Wire the middleware\n", "") });
		expect(message).toContain("`## Approach` holds no step");
	});

	test("`## Verification` holding no claim is refused for the same reason", () => {
		const message = refusalOf({
			content: BODY.replace("- [ ] Ten pass, the eleventh is refused — run: `bun test test/limit.test.ts`\n", ""),
		});
		expect(message).toContain("`## Verification` holds no claim");
	});

	test("an empty write with nothing to refine is refused", () => {
		expect(refusalOf({ content: "" })).toContain("needs content");
	});

	test("a refusal says nothing was written", () => {
		expect(missing("## Context")).toContain("Nothing was written");
	});
});

describe("the file a good write leaves", () => {
	test("the body, then the ledger, at revision 1", () => {
		const composed = composeSchemaTwo({ content: BODY, given: [] });
		expect(composed.ok).toBe(true);
		if (!composed.ok) return;
		const read = readLedger(composed.text);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.ledger.schema).toBe(LEDGER_SCHEMA);
		expect(read.ledger.revision).toBe(1);
		expect(read.ledger.sections).toEqual(signatureMap(BODY));
		expect(composed.text.split("\n")[0]).toBe("# Add rate limiting");
	});

	test("a refinement keeps the approval while every signed section agrees", () => {
		const first = composeSchemaTwo({ content: BODY, given: [] });
		expect(first.ok).toBe(true);
		if (!first.ok) return;
		const signed = first.text.replace(
			'"revision": 1,',
			`"revision": 1,\n  "approved": { "at": "2026-12-03T02:59:50.816Z", "sections": ${JSON.stringify(signatureMap(BODY))} },`,
		);
		const refined = composeSchemaTwo({ content: "", previous: signed, given: [] });
		expect(refined.ok).toBe(true);
		if (!refined.ok) return;
		const read = readLedger(refined.text);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.ledger.revision).toBe(2);
		expect(read.ledger.approved).toBeDefined();
	});

	test("a refinement that edits one sentence drops the approval", () => {
		const first = composeSchemaTwo({ content: BODY, given: [] });
		expect(first.ok).toBe(true);
		if (!first.ok) return;
		const signed = first.text.replace(
			'"revision": 1,',
			`"revision": 1,\n  "approved": { "at": "2026-12-03T02:59:50.816Z", "sections": ${JSON.stringify(signatureMap(BODY))} },`,
		);
		const edited = composeSchemaTwo({
			content: "",
			previous: signed,
			given: [],
		});
		expect(edited.ok).toBe(true);
		if (!edited.ok) return;
		const changed = composeSchemaTwo({
			content: BODY.replace("no per-client bound", "no per-client limit"),
			previous: edited.text,
			given: [],
		});
		expect(changed.ok).toBe(true);
		if (!changed.ok) return;
		const read = readLedger(changed.text);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.ledger.approved).toBeUndefined();
	});

	test("a refinement that only ticks a box keeps the approval", () => {
		const first = composeSchemaTwo({ content: BODY, given: [] });
		expect(first.ok).toBe(true);
		if (!first.ok) return;
		const signed = first.text.replace(
			'"revision": 1,',
			`"revision": 1,\n  "approved": { "at": "2026-12-03T02:59:50.816Z", "sections": ${JSON.stringify(signatureMap(BODY))} },`,
		);
		const ticked = composeSchemaTwo({
			content: BODY.replace("- [ ] Add the bucket", "- [x] Add the bucket"),
			previous: signed,
			given: [],
		});
		expect(ticked.ok).toBe(true);
		if (!ticked.ok) return;
		const read = readLedger(ticked.text);
		expect(read.ok).toBe(true);
		if (!read.ok) return;
		expect(read.ledger.approved).toBeDefined();
	});
});
