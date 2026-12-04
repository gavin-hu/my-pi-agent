/**
 * The words a signature signs: the plan's own grammar, read once.
 *
 * Each case here is one rule from `words.ts` — a checkbox and a `[DONE:n]` marker are state,
 * a soft wrap is an editor, a paragraph break and a fence's inner whitespace are meaning —
 * so the signature above can rely on them instead of keeping a second grammar.
 */

import { describe, expect, test } from "bun:test";
import { sectionWords } from "./words.ts";

describe("sectionWords", () => {
	test("keeps a list's marker and its words, and drops the task box", () => {
		expect(sectionWords("- [ ] Add the bucket\n- [x] Wire the middleware\n")).toBe(
			"- Add the bucket\n\n- Wire the middleware",
		);
	});

	test("drops a [DONE:n] marker, the state an older build wrote in the text", () => {
		expect(sectionWords("- Add the bucket [DONE:1]\n")).toBe("- Add the bucket");
	});

	test("folds a wrapped list item into one run of words", () => {
		expect(sectionWords("- Add the bucket\n  and the middleware\n")).toBe("- Add the bucket and the middleware");
	});

	test("joins a paragraph's soft wraps but keeps the break between paragraphs", () => {
		expect(sectionWords("One sentence\nwrapped here.\n\nAnother.\n")).toBe("One sentence wrapped here.\n\nAnother.");
	});

	test("keeps a fence verbatim, indentation and line breaks included", () => {
		expect(sectionWords("```text\nif (a) {\n  b();\n}\n```\n")).toBe("```text\nif (a) {\n  b();\n}\n```");
	});

	test("a heading signs its level and its words", () => {
		expect(sectionWords("## **Approach**\n\n- one\n")).toBe("## Approach\n\n- one");
		expect(sectionWords("### Approach\n")).toBe("### Approach");
	});
});
