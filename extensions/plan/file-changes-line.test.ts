/**
 * The path a `## File Changes` line names, in the two forms a writer types.
 *
 * The reader used to require backticks while the refusal, the contract row and the page all said
 * "then the path" (#1434) — the wall the session census found. Both forms are read now, and these
 * cases are the wall's replacement: each one names a form and the answer `declaredFiles` gives it.
 */

import { describe, expect, test } from "bun:test";
import { declaredFiles } from "./doc/contract.ts";
import { composeSchemaTwo } from "./plan-compose.ts";
import { signatureMap } from "./signature.ts";

/** A body the composer accepts, whose `## File Changes` is one line. */
const BODY = [
	"# Read a path",
	"## Goal & Non-Goals",
	"The line names its file either way.",
	"## Context & Reference Patterns",
	"The reader wanted backticks and nothing said so.",
	"## Data & Interface Contracts",
	"",
	"— none: no interface moves in this plan",
	"",
	"## Not doing",
	"",
	"- Nothing else",
	"## Changes",
	"### The line",
	"— list: one grammar, two forms",
	"",
	"- One reader for both",
	"## Edge Cases & Failure Modes",
	"- A bare path stops at a space",
	"## Definition of Done",
	"- The line composes — judged",
	"## Approach",
	"",
	"- Read it",
	"## File Changes",
	"- ~ `server.ts` — a bucket per client key",
	"",
].join("\n");

/** The body with its one file line replaced, so the form is the only thing under test. */
const withFile = (line: string): string => BODY.replace("- ~ `server.ts` — a bucket per client key", line);

/** A composed plan for that form, or the refusal. */
const composed = (line: string) => composeSchemaTwo({ content: withFile(line) });

describe("the path a File changes line names", () => {
	test("a bare path composes, and is read as the path the writer typed", () => {
		const plan = composed("- ~ server.ts — a bucket per client key");
		expect(plan.ok).toBe(true);
		if (!plan.ok) return;
		expect(declaredFiles(plan.body)).toEqual(["server.ts"]);
	});

	test("both forms name one path, though the backticks are words on a list line", () => {
		// The design said the backticks were markup and could not move a digest. True of a heading and
		// of prose, false of a list item: `planBlockWords` folds a list without `plainInline`, so the
		// two forms are two texts. Nothing compares them — a plan is signed over its own words — but
		// the inequality is pinned here rather than left as the design had it.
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
		const refused = composed("- ~");
		expect(refused.ok).toBe(false);
		if (refused.ok) return;
		expect(refused.message).toContain("names no file");
		expect(refused.message).toContain("- ~ src/a.ts");
	});

	test("a line with no marker is still refused, and its sentence shows a legal line", () => {
		const refused = composed("- server.ts");
		expect(refused.ok).toBe(false);
		if (refused.ok) return;
		expect(refused.message).toContain("no marker and path");
		expect(refused.message).toContain("- ~ src/a.ts");
	});
});
