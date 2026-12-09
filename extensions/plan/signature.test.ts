/**
 * The signature's grammar: which edits move a digest, and which are progress.
 *
 * Each case here is a decision the design makes, so each one is pinned: a tick and a proof are
 * execution and never an edit; a re-wrap is an editor and never an edit; a paragraph break, a
 * fenced block's indentation and one changed word are all edits. The last group is what a naive
 * "strip all whitespace" would have quietly destroyed.
 */

import { describe, expect, test } from "bun:test";
import {
	compareSignatures,
	sectionLabel,
	sectionSignature,
	sectionsOf,
	signableText,
	signatureMap,
	signaturesAgree,
} from "./signature.ts";

/** One section, titled as its heading reads, with the body the scanner would have split off. */
function section(title: string, text: string) {
	const [first, ...rest] = text.split("\n");
	return { title, text, body: first?.startsWith("#") === true ? rest.join("\n") : text, line: 0, level: 2 };
}

/** The digest of one section's text, titled the same way every time. */
function digest(text: string): string {
	return sectionSignature(section("Approach", `## Approach\n${text}`));
}

const STEPS = "- [ ] Add the bucket\n- [ ] Wire the middleware\n";

describe("what a signature does not see", () => {
	test("a tick is progress, not an edit", () => {
		expect(digest("- [x] Add the bucket\n- [ ] Wire the middleware\n")).toBe(digest(STEPS));
		expect(digest("- [X] Add the bucket\n- [x] Wire the middleware\n")).toBe(digest(STEPS));
	});

	test("a `[DONE:n]` marker is progress too", () => {
		expect(digest("- Add the bucket [DONE:1]\n- Wire the middleware\n")).toBe(
			digest("- Add the bucket\n- Wire the middleware\n"),
		);
	});

	test("re-wrapping a paragraph is free", () => {
		const wrapped = "The bucket is pure and\nknows nothing about HTTP.\n";
		const flat = "The bucket is pure and knows nothing about HTTP.\n";
		expect(digest(wrapped)).toBe(digest(flat));
	});

	test("trailing whitespace is not an edit", () => {
		expect(digest("One sentence.   \n\nAnother.  \n")).toBe(digest("One sentence.\n\nAnother.\n"));
	});

	test("a reviewer's annotation is not the author's words", () => {
		const annotated = "One sentence.\n\n> [!REVIEW] alice: which case?\n\nAnother.\n";
		expect(digest(annotated)).toBe(digest("One sentence.\n\nAnother.\n"));
	});
});

describe("what a signature does see", () => {
	test("one changed word", () => {
		expect(digest("- [ ] Add the bucket\n")).not.toBe(digest("- [ ] Add a bucket\n"));
	});

	test("a paragraph break", () => {
		expect(digest("One sentence. Another.\n")).not.toBe(digest("One sentence.\n\nAnother.\n"));
	});

	test("a fenced block's indentation", () => {
		const before = "```text\nif (a) {\n  b();\n}\n```\n";
		const after = "```text\nif (a) {\n    b();\n}\n```\n";
		expect(digest(before)).not.toBe(digest(after));
	});

	test("a line added inside a fence", () => {
		expect(digest("```\none\ntwo\n```\n")).not.toBe(digest("```\none\ntwo\nthree\n```\n"));
	});
});

describe("the map a file is signed by", () => {
	const BODY = [
		"## Goal & Non-Goals",
		"The API answers 429.",
		"",
		"## Context & Reference Patterns",
		"Why now.",
		"",
	].join("\n");

	test("one key per section, by the id it keeps across a rename", () => {
		expect(Object.keys(signatureMap(BODY))).toEqual(["outcome", "context"]);
	});

	test("a heading that is nobody's section is not signed", () => {
		const map = signatureMap("## Notes\nfirst\n\n## Notes\nsecond\n");
		expect(Object.keys(map)).toEqual([]);
	});

	test("a section signed under its legacy spelling is the same section", () => {
		const steps = "## Execution Steps\n- [ ] one\n";
		const legacy = "## Approach\n- [ ] one\n";
		expect(signaturesAgree(signatureMap(steps), signatureMap(legacy))).toBe(true);
	});

	test("a rename is not an edit, and a word is", () => {
		const approved = signatureMap(BODY);
		expect(signaturesAgree(approved, signatureMap(BODY))).toBe(true);
		const refined = BODY.replace("Why now.", "Why later.");
		expect(compareSignatures(approved, signatureMap(refined))).toEqual({
			added: [],
			removed: [],
			changed: ["context"],
		});
	});

	test("a label reads a key as the heading it stands for", () => {
		expect(sectionLabel("context")).toBe("Context & Reference Patterns");
		expect(sectionLabel("0\u0000Context")).toBe("Context");
		expect(sectionLabel("1\u0000Notes")).toBe("Notes (2)");
	});

	test("sections are the headings, in file order", () => {
		const titles = sectionsOf(BODY).map((entry) => entry.title);
		expect(titles).toEqual(["Goal & Non-Goals", "Context & Reference Patterns"]);
	});
});

describe("the text a digest is taken of", () => {
	test("reads as the section's words, one block a line", () => {
		// The heading is presentation and the id is the identity, so it is not signed: a rename costs
		// no approval, which is the whole reason the digest is taken of the body.
		expect(signableText(section("Approach", "## Approach\n\n- one\n- two\n\nlast words\n"))).toBe(
			"- one\n\n- two\n\nlast words",
		);
	});
});
