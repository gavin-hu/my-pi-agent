/**
 * The path a stored `## Files` line names, in the two forms a writer types.
 *
 * A new plan's `## Files` section is composed from the `## Context` marks; this suite pins the
 * fallback reader for a stored or hand-edited plan's written section (#1434 eliminated the wall
 * that required backticks while the refusal said "then the path").
 */

import { describe, expect, test } from "bun:test";
import { declaredFiles } from "./doc/contract.ts";
import { shapeProblems } from "./doc/shape.ts";
import { signatureMap } from "./signature.ts";

/** A stored body whose `## Files` is one line. */
const BODY = [
	"# Read a path",
	"## Goal",
	"The line names its file either way.",
	"## Context",
	"The reader wanted backticks and nothing said so.",
	"## Contracts",
	"",
	"— none: no interface moves in this plan",
	"",
	"",
	"- Nothing else",
	"## Changes",
	"### The line",
	"— list: one grammar, two forms",
	"",
	"- One reader for both",
	"## Risks",
	"- A bare path stops at a space — guard: the backticked case shows it",
	"## Verification",
	"— keeps: the line composes → it still composes",
	"",
	"- [ ] The line composes — judged",
	"## Steps",
	"",
	"- Read it — gate: judged",
	"## Files",
	"- ~ `server.ts` — a bucket per client key",
	"",
].join("\n");

/** The body with its one file line replaced, so the form is the only thing under test. */
const withFile = (line: string): string => BODY.replace("- ~ `server.ts` — a bucket per client key", line);

describe("the path a File changes line names", () => {
	test("a bare path is read as the path the writer typed", () => {
		expect(declaredFiles(withFile("- ~ server.ts — a bucket per client key"))).toEqual(["server.ts"]);
	});

	test("both forms name one path, though the backticks are words on a list line", () => {
		// The design said the backticks were markup and could not move a digest. True of a heading and
		// of prose, false of a list item: `planBlockWords` folds a list without `plainInline`, so the
		// two forms are two texts. Nothing compares them — a plan is signed over its own words — but
		// the inequality is pinned here rather than left as the design had it.
		const bare = withFile("- ~ server.ts");
		const backticked = withFile("- ~ `server.ts`");
		expect(declaredFiles(bare)).toEqual(declaredFiles(backticked));
		expect(signatureMap(bare)).not.toEqual(signatureMap(backticked));
	});

	test("a bare path stops at the first space, which is the caveat", () => {
		expect(declaredFiles(withFile("- ~ packages/a b.ts"))).toEqual(["packages/a"]);
	});

	test("a marker with no path is refused for the path, not for the marker", () => {
		const message = shapeProblems(withFile("- ~")).join("\n");
		expect(message).toContain("names no file");
		// The legal form, not a specimen path: the line the writer has to type is the sentence's own.
		expect(message).toContain("`- ~ path`");
		expect(message).toContain("read `~`");
	});

	test("a line with no marker is still refused, and its sentence shows a legal line", () => {
		const message = shapeProblems(withFile("- server.ts")).join("\n");
		expect(message).toContain("no marker and path");
		expect(message).toContain("`- ~ path`");
		// The line it read is quoted, so a writer who wrote several of them finds this one.
		expect(message).toContain("read `server.ts`");
	});
});
