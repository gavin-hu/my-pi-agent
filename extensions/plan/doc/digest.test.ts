/**
 * The document's own model: its text, and the blocks it parses into.
 *
 * The sanitizer and review comparison, and the block parser the review screen and the steps
 * both read. No store here — these are pure functions over a string.
 */

import { describe, expect, test } from "bun:test";
import { blockAt, codeBody, contentBlockAt, fenceInfo, planBlocks, type PlanBlockKind } from "../blocks.ts";
import { sameSections, sanitizePlanText, sectionDigests } from "./digest.ts";

describe("plan text — sanitizing and review comparison", () => {
	test("strips control characters but keeps newlines", () => {
		// Each control character becomes a printable space, so a plan cannot drive
		// the terminal; the newlines that split sections are kept.
		const text = sanitizePlanText("hello\u001b[31mred\u001b[0m\u0007\nworld\u009b");
		expect(text).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/);
		expect(text.split("\n")).toEqual(["hello [31mred [0m ", "world "]);
	});

	test("expands a tab to four spaces so the terminal width model holds", () => {
		// Built rather than written out, so the width rule stays the assertion.
		expect(sanitizePlanText("-\tstep")).toBe(`-${" ".repeat(4)}step`);
	});

	test("keeps one digest per heading section, in document order", () => {
		const digests = sectionDigests(["# Plan", "## Goal", "Ship it.", "## Execution Steps", "- [ ] One"].join("\n"));
		expect(digests.map((section) => section.title)).toEqual(["Plan", "Goal", "Execution Steps"]);
		for (const section of digests) expect(section.digest).toMatch(/^[0-9a-f]{64}$/);
	});

	test("labels a section the way the review screen does", () => {
		expect(sectionDigests(["## **Goal**", "Ship it."].join("\n")).map((section) => section.title)).toEqual(["Goal"]);
	});

	test("digests the plan with its stored review comments removed", () => {
		const plain = ["# Plan", "## Goal", "Ship it."].join("\n");
		const withComment = ["# Plan", "## Goal", "Ship it.", "> [!REVIEW] make it concrete"].join("\n");
		expect(sectionDigests(withComment)).toEqual(sectionDigests(plain));
	});

	test("sameSections reports an identical baseline as unchanged", () => {
		const plan = ["# Plan", "## Goal", "Ship it."].join("\n");
		expect(sameSections(sectionDigests(plan), sectionDigests(plan))).toBe(true);
	});

	test("sameSections reports a changed section, and a different section count", () => {
		const plan = ["# Plan", "## Goal", "Ship it."].join("\n");
		expect(sameSections(sectionDigests(plan), sectionDigests(plan.replace("Ship it.", "Ship it now.")))).toBe(false);
		expect(
			sameSections(sectionDigests(plan), sectionDigests(`${plan}\n## Edge Cases & Failure Modes\n- stale reads`)),
		).toBe(false);
	});
});

describe("plan block model", () => {
	/** `start:end:kind` for each block, so a whole parse is one comparable list. */
	function outline(plan: string): string[] {
		return planBlocks(plan).map((block) => `${block.start}:${block.end}:${block.kind}`);
	}

	test("returns no blocks for an empty string", () => {
		expect(planBlocks("")).toEqual([]);
	});

	test("marks blank lines, headings, and paragraphs", () => {
		expect(outline("a\n\nb")).toEqual(["0:0:paragraph", "1:1:blank", "2:2:paragraph"]);
		expect(outline("# Title\n\n## Goal\ntext")).toEqual(["0:0:heading", "1:1:blank", "2:2:heading", "3:3:paragraph"]);
		expect(outline("one\ntwo\nthree")).toEqual(["0:2:paragraph"]);
	});

	test("gives each list item its own block and keeps continuations with it", () => {
		expect(outline("- one\n- two\n1. three")).toEqual(["0:0:list", "1:1:list", "2:2:list"]);
		expect(outline("- parent\n  - child\n    continuation")).toEqual(["0:0:list", "1:2:list"]);
		expect(outline("- step\n  a note on the step\nnext paragraph")).toEqual(["0:1:list", "2:2:paragraph"]);
	});

	test("groups consecutive blockquotes and tables", () => {
		expect(outline("> one\n> two\n\n> three")).toEqual(["0:1:quote", "2:2:blank", "3:3:quote"]);
		expect(outline("| risk | fix |\n| --- | --- |\n| slow | cache |\nafter")).toEqual(["0:2:table", "3:3:paragraph"]);
		expect(outline("a | b\n--- | ---\n1 | 2")).toEqual(["0:2:table"]);
	});

	test("does not treat a lone pipe row or a bare rule as a table", () => {
		expect(outline("a | b\ntext")).toEqual(["0:1:paragraph"]);
		expect(outline("---")).toEqual(["0:0:hr"]);
	});

	test("keeps a table together when a body row has spaces around pipes", () => {
		expect(outline("| a |\n| :-: |\n| 1 |\n| 2 |")).toEqual(["0:3:table"]);
	});

	test("treats fenced code as one opaque block and runs an unterminated fence to the end", () => {
		const plan = "```ts\n# not a heading\n- not a step\n```\nafter";
		expect(outline(plan)).toEqual(["0:3:code", "4:4:paragraph"]);
		expect(planBlocks(plan)[0].kind).toBe<PlanBlockKind>("code");
		expect(outline("before\n```\nstill code")).toEqual(["0:0:paragraph", "1:2:code"]);
	});

	test("keeps the fence marker in the block so it can be rewritten verbatim", () => {
		expect(planBlocks("~~~\nbody\n~~~")[0].lines).toEqual(["~~~", "body", "~~~"]);
	});

	test("strips carriage returns and keeps line numbers aligned", () => {
		expect(outline("a\r\n\r\nb")).toEqual(["0:0:paragraph", "1:1:blank", "2:2:paragraph"]);
		expect(planBlocks("a\r\nb")[0].lines).toEqual(["a", "b"]);
	});

	test("treats a tab-indented fence as prose, the same as the section parser", () => {
		// The fence rule is shared with `steps.ts` and allows up to three spaces; a
		// tab-indented fence must not shift annotation anchors by being code here
		// and prose in the review screen.
		expect(planBlocks("\t```\n- [ ] inside\n\t```\n").some((block) => block.kind === "code")).toBe(false);
	});

	test("blockAt finds the containing block and falls back to the nearest before it", () => {
		const blocks = planBlocks("# Title\ntext\n- one\n- two");
		expect(blockAt(blocks, 0)?.kind).toBe("heading");
		expect(blockAt(blocks, 1)?.kind).toBe("paragraph");
		expect(blockAt(blocks, 2)).toMatchObject({ kind: "list", start: 2 });
		expect(blockAt(blocks, 99)?.start).toBe(3);
	});

	test("contentBlockAt skips a blank line for the block a comment belongs to", () => {
		const blocks = planBlocks("# Title\n- one\n\n- two\n");
		// Line 2 is the blank between the steps: a comment there belongs to `- one`.
		expect(contentBlockAt(blocks, 2)).toMatchObject({ kind: "list", start: 1 });
		// Above the plan's own first block, the answer is that block.
		expect(contentBlockAt(blocks, -1)).toMatchObject({ kind: "heading", start: 0 });
		expect(contentBlockAt(blocks, 99)).toMatchObject({ kind: "list", start: 3 });
		expect(contentBlockAt(blocks, 1)).toMatchObject({ kind: "list", start: 1 });
	});

	test("contentBlockAt has nothing to name in a plan of blank lines", () => {
		expect(contentBlockAt(planBlocks("\n\n"), 1)).toBeUndefined();
		expect(contentBlockAt(planBlocks(""), 0)).toBeUndefined();
	});

	test("codeBody drops the fence lines and keeps a non-code block unchanged", () => {
		expect(codeBody(planBlocks("```ts\nconst x = 1;\n```")[0])).toEqual(["const x = 1;"]);
		expect(codeBody(planBlocks("```\nstill code")[0])).toEqual(["still code"]);
		expect(codeBody(planBlocks("plain text")[0])).toEqual(["plain text"]);
	});

	test("fenceInfo extracts the info string after a fence", () => {
		expect(fenceInfo("```ts")).toBe("ts");
		expect(fenceInfo("~~~ python")).toBe("python");
		expect(fenceInfo("plain text")).toBe("");
	});
});
