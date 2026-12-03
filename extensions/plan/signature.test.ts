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
	EXPECTED_SECTIONS,
	hasSection,
	REQUIRED_SECTIONS,
	sectionGaps,
	sectionLabel,
	signaturesAgree,
	signableText,
	signatureMap,
	sectionSignature,
	sectionsOf,
} from "./signature.ts";

/** One section, titled as its heading reads. */
function section(title: string, text: string) {
	return { title, text, line: 0, level: 2 };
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
	const BODY = ["## Outcome", "The API answers 429.", "", "## Context", "Why now.", ""].join("\n");

	test("one key per section, titled as its heading reads", () => {
		const map = signatureMap(BODY);
		expect(Object.keys(map)).toEqual(["0\u0000Outcome", "0\u0000Context"]);
	});

	test("two identically titled sections are two keys with their own words", () => {
		const map = signatureMap("## Notes\nfirst\n\n## Notes\nsecond\n");
		const keys = Object.keys(map);
		expect(keys).toEqual(["0\u0000Notes", "1\u0000Notes"]);
		expect(map["0\u0000Notes"]).not.toBe(map["1\u0000Notes"]);
	});

	test("a section's heading is part of what it signs, so a rename is an edit", () => {
		const renamed = signatureMap(BODY.replace("## Context", "## Background"));
		const diff = compareSignatures(signatureMap(BODY), renamed);
		expect(diff.added).toEqual(["0\u0000Background"]);
		expect(diff.removed).toEqual(["0\u0000Context"]);
	});

	test("a comparison names what moved, and agrees when nothing did", () => {
		const approved = signatureMap(BODY);
		expect(signaturesAgree(approved, signatureMap(BODY))).toBe(true);
		const refined = BODY.replace("Why now.", "Why later.");
		const diff = compareSignatures(approved, signatureMap(refined));
		expect(diff).toEqual({ added: [], removed: [], changed: ["0\u0000Context"] });
	});

	test("a label numbers a repeated heading and leaves a single one alone", () => {
		expect(sectionLabel("0\u0000Context")).toBe("Context");
		expect(sectionLabel("1\u0000Notes")).toBe("Notes (2)");
	});

	test("sections are the headings, in file order", () => {
		const titles = sectionsOf(BODY).map((entry) => entry.title);
		expect(titles).toEqual(["Outcome", "Context"]);
	});
});

describe("the gaps a review names", () => {
	test("an empty body is missing every required and expected section", () => {
		expect(sectionGaps("")).toEqual({ required: [...REQUIRED_SECTIONS], expected: [...EXPECTED_SECTIONS] });
	});

	test("a plan holding every section has no gap", () => {
		const body = [...REQUIRED_SECTIONS, ...EXPECTED_SECTIONS].map((title) => `## ${title}\ntext`).join("\n\n");
		expect(sectionGaps(body)).toEqual({ required: [], expected: [] });
	});

	test("a title matches on case and spacing, the way a person writes it", () => {
		expect(hasSection("## NOT DOING\nnothing\n", "Not doing")).toBe(true);
		expect(hasSection("## Not  Doing\nnothing\n", "Not doing")).toBe(true);
		expect(hasSection("## Not-doing\nnothing\n", "Not doing")).toBe(false);
	});

	test("a missing `## Visual` is a gap, not a refusal", () => {
		const body = [...REQUIRED_SECTIONS].map((title) => `## ${title}\ntext`).join("\n\n");
		expect(sectionGaps(body)).toEqual({ required: [], expected: ["Design", "Visual", "Risks", "Considered"] });
	});
});

describe("the text a digest is taken of", () => {
	test("reads as the section's words, one paragraph a line", () => {
		expect(signableText(section("Approach", "## Approach\n\n- one\n- two\n\nlast words\n"))).toBe(
			"## Approach\n\n- one - two\n\nlast words",
		);
	});
});
