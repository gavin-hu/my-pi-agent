/**
 * What `write` refuses before it writes: a promise field, a missing section, an empty list, a
 * surface that does not say how it is shown, and a body that spells the ledger's frame opener.
 *
 * Every refusal is one sentence a model can act on in one call — the section it names — because a
 * refusal that only says "invalid" costs the same round trip and teaches nothing.
 */

import { describe, expect, test } from "bun:test";
import { declaredFiles, sectionProblems } from "./doc/contract.ts";
import { LEGACY_LEDGER_MARKER, LEDGER_MARKER, LEDGER_SCHEMA, readLedger } from "./ledger.ts";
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
	"— list: one option added, nothing reordered",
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
	"## Steps",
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

	test("no `## Steps`", () => {
		expect(missing("## Steps")).toContain("`## Steps`");
	});

	test("a body spelling the list `## Approach` composes, and is not renamed", () => {
		// The alias is read, not rewritten: a stored plan keeps its author's word, and the file a
		// writer hands back is the file the review shows.
		const legacy = composeSchemaTwo({ content: BODY.replace("## Steps", "## Approach"), given: [] });
		expect(legacy.ok).toBe(true);
		if (!legacy.ok) return;
		expect(legacy.text).toContain("## Approach");
		expect(legacy.text).not.toContain("## Steps");
	});

	test("no `## Verification`", () => {
		expect(missing("## Verification")).toContain("`## Verification`");
	});

	test("no `## Not doing`", () => {
		expect(missing("## Not doing")).toContain("`## Not doing`");
	});

	test("`## Steps` holding no step is refused for the list, not the heading", () => {
		const message = refusalOf({ content: BODY.replace("- [ ] Add the bucket\n- [ ] Wire the middleware\n", "") });
		expect(message).toContain("`## Steps` holds no step");
	});

	test("`## Verification` holding no claim is refused for the same reason", () => {
		const message = refusalOf({
			content: BODY.replace("- [ ] Ten pass, the eleventh is refused — run: `bun test test/limit.test.ts`\n", ""),
		});
		expect(message).toContain("`## Verification` holds no claim");
	});

	/** The body with its Outcome paragraph removed: the heading alone, which is what a writer leaves. */
	const withoutOutcome = (): string => BODY.replace("The API answers 429 after ten requests a second per key.\n", "");

	test("`## Outcome` holding no paragraph is refused for the claim, not the heading", () => {
		// The heading is there, so the missing-section refusal cannot catch this one: the goal set at
		// approval would be the plan's own H1 (`tools/approve.ts:147`).
		const message = refusalOf({ content: withoutOutcome() });
		expect(message).toContain("`## Outcome` is empty");
		expect(message).toContain("Nothing was written");
	});

	test("`— none: why` is not an answer `## Outcome` takes", () => {
		// The escape every other section has is refused here: no plan honestly claims nothing.
		const message = refusalOf({
			content: BODY.replace("The API answers 429 after ten requests a second per key.", "— none: nothing to claim"),
		});
		expect(message).toContain("`## Outcome` is empty");
	});

	test("a claim that mentions `none` is a claim, not the escape", () => {
		// Only a line that is the escape and nothing else is refused: an Outcome may honestly say
		// "none of the clients retries", and a rule that read the word would refuse an honest plan.
		const composed = composeSchemaTwo({
			content: BODY.replace(
				"The API answers 429 after ten requests a second per key.",
				"The API answers 429 after ten a second — none of the clients retries",
			),
			given: [],
		});
		expect(composed.ok).toBe(true);
	});

	test("an empty Outcome does not mask the section's other problems", () => {
		// The review reads every row of `sectionProblems`, so the rule is one row beside the rest and
		// never a first refusal that hides them.
		const problems = sectionProblems(
			withoutOutcome().replace("- A burst from one key is refused — the suite names the boundary", "Nothing much."),
		);
		expect(problems.some((problem) => problem.includes("`## Outcome` is empty"))).toBe(true);
		expect(problems.some((problem) => problem.includes("`## Risks` states no risk"))).toBe(true);
	});

	test("an empty write with nothing to refine is refused", () => {
		expect(refusalOf({ content: "" })).toContain("needs content");
	});

	test("a refusal says nothing was written", () => {
		expect(missing("## Context")).toContain("Nothing was written");
	});
});

describe("a body that spells the ledger's frame", () => {
	/** The body with one paragraph swapped for the line under test: line 7 of `BODY`. */
	const withLine = (line: string): string => BODY.replace("`server.ts` has no per-client bound.", line);

	test("the opener this build writes is refused, at the line it sits on", () => {
		const message = refusalOf({ content: withLine(LEDGER_MARKER) });
		expect(message).toContain("`content` line 7 spells the ledger's frame opener");
		expect(message).toContain("Nothing was written");
	});

	test("the opener a previous build wrote is refused the same way", () => {
		// A second opener is a second string a writer can type that no build writes any more.
		expect(refusalOf({ content: withLine(LEGACY_LEDGER_MARKER) })).toContain(
			"`content` line 7 spells the ledger's frame opener",
		);
	});

	test("a quote inside a fence is refused too, because the reader cannot tell it from the frame", () => {
		// The design answer this card owes: `readLedger` takes the first opener in a file for the
		// frame's, and honouring a fenced one means a markdown reader inside the codec — plus a body
		// whose fence is left open swallowing the real frame. So a plan *about* the frame names the
		// constant instead of spelling it, which is what the refusal says.
		const message = refusalOf({ content: withLine(["```text", LEDGER_MARKER, "```"].join("\n")) });
		// Line 8, not 7: the refusal names the line the opener sits on, fence line included.
		expect(message).toContain("`content` line 8 spells the ledger's frame opener");
		expect(message).toContain("`LEDGER_SENTINEL`");
	});

	test("a body that names the frame composes: the refusal is the opener, not the word", () => {
		const composed = composeSchemaTwo({
			content: withLine("The frame is the `plan-ledger` comment a renderer leaves out."),
			given: [],
		});
		expect(composed.ok).toBe(true);
	});

	test("a whole file handed back still composes, its own frame being no body", () => {
		const first = composeSchemaTwo({ content: BODY, given: [] });
		expect(first.ok).toBe(true);
		if (!first.ok) return;
		expect(composeSchemaTwo({ content: first.text, given: [] }).ok).toBe(true);
	});

	test("a v1 file still composes, its promise block migrated above the body", () => {
		// The reader asks the opener last for a v1 file: `migrateV1` owns that refusal, and a body
		// with a block above it is the shape the migration exists for.
		const v1 = [
			"---",
			"plan: 1",
			'outcome: "The API answers 429."',
			"checks:",
			'  - claim: "it lands"',
			"    run: bun test",
			"not_doing:",
			'  - "nothing"',
			"alternatives:",
			"revision: 3",
			"deviations:",
			"---",
			"",
			BODY,
		].join("\n");
		const composed = composeSchemaTwo({ content: v1, given: [] });
		expect(composed.ok).toBe(true);
		if (!composed.ok) return;
		expect(composed.body.startsWith("# Add rate limiting\n")).toBe(true);
		expect(composed.body).not.toContain("plan: 1");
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

describe("the heading a compose leaves", () => {
	/** A composed plan, or a failure naming the sentence that refused it. */
	function composed(content: string): string {
		const result = composeSchemaTwo({ content, given: [] });
		if (!result.ok) throw new Error(result.message);
		return result.text;
	}

	/** The body with its step list moved ahead of `## Changes`, under the stored spelling. */
	function misplaced(): string {
		const list = "- [ ] Add the bucket\n- [ ] Wire the middleware";
		return BODY.replace(`## Steps\n\n${list}\n\n`, "").replace("## Changes", `## Approach\n\n${list}\n\n## Changes`);
	}

	test("a `## Steps` body comes back saying `## Steps`, and nothing renames it", () => {
		// The rule is that the compose path names nothing: rename a `Steps` heading on the way through
		// and this is red, where the read and migrate cases cannot see it.
		const text = composed(BODY);
		expect(text).toContain("## Steps");
		expect(text).not.toContain("## Approach");
	});

	test("an `## Approach` out of place is refused for the order, naming `## Steps`", () => {
		// The order sentence, not the gap: `gapsOf` reports a missing section first. The rule is
		// `requiredTitleOf`'s legacy clause — delete it and the section is skipped, not refused.
		const message = refusalOf({ content: misplaced() });
		expect(message).toContain("`## Changes` comes after `## Steps`");
		// Both spellings are fine in their own place, which is the half a refusal alone cannot say.
		expect(composed(BODY)).toContain("## Steps");
		expect(composed(BODY.replace("## Steps", "## Approach"))).toContain("## Approach");
	});
});

describe("how a surface is shown", () => {
	const surface = (lines: readonly string[]): string =>
		BODY.replace(
			"— list: one option added, nothing reordered\n\n",
			lines.length === 0 ? "" : `${lines.join("\n")}\n\n`,
		);

	test("a surface saying neither its medium nor why a list is enough is refused, naming both", () => {
		const message = refusalOf({ content: surface([]) });
		expect(message).toContain("states how it is shown");
		expect(message).toContain("— medium:");
		expect(message).toContain("— list:");
	});

	test("a medium claimed over bullets is refused for the drawing it does not have", () => {
		const message = refusalOf({ content: surface(["— medium: sequence"]) });
		expect(message).toContain("draws nothing");
		expect(message).toContain("`text` fence");
	});

	test("a word that is not one of the seven names them", () => {
		const message = refusalOf({ content: surface(["— medium: diagram"]) });
		expect(message).toContain("is not a medium");
		expect(message).toContain("component-graph");
	});

	test("a drawn medium composes, and so does a list with its reason", () => {
		const drawing = ["— medium: sequence", "", "```text", "a ──▶ b", "```"];
		expect(composeSchemaTwo({ content: surface(drawing), given: [] }).ok).toBe(true);
		expect(composeSchemaTwo({ content: surface(["— list: two edits, in order"]), given: [] }).ok).toBe(true);
	});

	test("a stored body that claims no medium earns no row", () => {
		// Plans written before the rule say nothing about a medium: only a claim can be wrong.
		const body = BODY.replace("— list: one option added, nothing reordered\n\n", "");
		expect(sectionProblems(body).filter((problem) => problem.includes("medium"))).toEqual([]);
	});
});

describe("the path a File changes line names", () => {
	/** The body with one file line, so the form is the only thing under test. */
	const withFile = (line: string): string => BODY.replace("- ~ `server.ts` — a bucket per client key", line);
	const composed = (line: string) => composeSchemaTwo({ content: withFile(line), given: [] });

	test("a bare path composes, and is read as the path the writer typed", () => {
		// The form the refusal and the page both describe, and the one the reader refused (#1434).
		const plan = composed("- ~ server.ts — a bucket per client key");
		expect(plan.ok).toBe(true);
		if (!plan.ok) return;
		expect(declaredFiles(plan.body)).toEqual(["server.ts"]);
	});

	test("both forms name one path, though the backticks are words on a list line", () => {
		// The design said the backticks were markup and could not move a digest. That is true of a
		// heading and of prose, and false of a list item: `planBlockWords` folds a list line without
		// `plainInline`, so the two forms are two texts. Nothing compares them — a plan is signed
		// over its own words — but the fact is pinned here rather than left as the design had it.
		const bare = composed("- ~ server.ts");
		const backticked = composed("- ~ `server.ts`");
		expect(bare.ok && backticked.ok).toBe(true);
		if (!bare.ok || !backticked.ok) return;
		expect(declaredFiles(bare.body)).toEqual(declaredFiles(backticked.body));
		expect(signatureMap(bare.body)).not.toEqual(signatureMap(backticked.body));
	});

	test("a bare path stops at the first space, which is the caveat", () => {
		const plan = composed("- ~ packages/a b.ts");
		expect(plan.ok).toBe(true);
		if (!plan.ok) return;
		expect(declaredFiles(plan.body)).toEqual(["packages/a"]);
	});

	test("a marker with no path is refused for the path, not for the marker", () => {
		const message = refusalOf({ content: withFile("- ~") });
		expect(message).toContain("names no file");
		expect(message).toContain("- ~ src/a.ts");
	});

	test("a line with no marker is still refused, and the sentence shows a legal line", () => {
		const message = refusalOf({ content: withFile("- server.ts") });
		expect(message).toContain("no marker and path");
		expect(message).toContain("- ~ src/a.ts");
	});
});
