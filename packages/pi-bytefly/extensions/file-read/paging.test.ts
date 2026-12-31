/**
 * Paging: one page-state rule for the model text and the transcript summary, and a code-point
 * slice that keeps astral characters well-formed without copying the whole text.
 */

import { describe, expect, test } from "bun:test";
import { formatPage, pageKind, sliceCodePoints, summarizeRead } from "./paging.ts";

describe("sliceCodePoints", () => {
	test("slices ASCII by code point and reports the next offset", () => {
		expect(sliceCodePoints("abcdef", 1, 3)).toEqual({
			body: "bcd",
			chars: 6,
			nextIndex: 4,
			truncated: true,
		});
	});

	test("keeps astral characters and CJK whole", () => {
		const text = "a😀b中c";
		expect(sliceCodePoints(text, 1, 2)).toEqual({
			body: "😀b",
			chars: 5,
			nextIndex: 3,
			truncated: true,
		});
		expect(sliceCodePoints(text, 3, 5)).toEqual({
			body: "中c",
			chars: 5,
			nextIndex: 5,
			truncated: false,
		});
	});

	test("a page at or past the end is empty and points at the total", () => {
		expect(sliceCodePoints("abc", 3, 2)).toEqual({ body: "", chars: 3, nextIndex: 3, truncated: false });
		expect(sliceCodePoints("abc", 9, 2)).toEqual({ body: "", chars: 3, nextIndex: 3, truncated: false });
		expect(sliceCodePoints("", 5, 2)).toEqual({ body: "", chars: 0, nextIndex: 0, truncated: false });
	});
});

describe("pageKind", () => {
	test("classifies every page state once", () => {
		expect(pageKind({ chars: 0, startIndex: 0, truncated: false })).toBe("empty");
		expect(pageKind({ chars: 10, startIndex: 10, truncated: false })).toBe("past-end");
		expect(pageKind({ chars: 10, startIndex: 0, truncated: false })).toBe("whole");
		expect(pageKind({ chars: 10, startIndex: 0, truncated: true })).toBe("range");
		expect(pageKind({ chars: 10, startIndex: 5, truncated: false })).toBe("range");
	});
});

describe("formatPage", () => {
	test("an empty document reports no text and nextIndex 0", () => {
		const page = formatPage({
			tool: "read_doc",
			path: "empty.pdf",
			format: "pdf",
			bytes: 12,
			text: "",
			startIndex: 4,
			maxChars: 200,
		});
		expect(page.body).toBe("");
		expect(page.chars).toBe(0);
		expect(page.nextIndex).toBe(0);
		expect(page.truncated).toBe(false);
		expect(page.text).toContain("no extractable text");
	});

	test("a start past the end names the total", () => {
		const page = formatPage({
			tool: "read_doc",
			path: "doc.docx",
			format: "docx",
			bytes: 10,
			text: "hello",
			startIndex: 9,
			maxChars: 200,
		});
		expect(page.body).toBe("");
		expect(page.chars).toBe(5);
		expect(page.nextIndex).toBe(5);
		expect(page.text).toContain("no text at startIndex 9; total 5 characters");
	});

	test("a truncated page names the continuation offset and the final page does not", () => {
		const first = formatPage({
			tool: "read_doc",
			path: "doc.pdf",
			format: "pdf",
			bytes: 100,
			text: "abcdefghij",
			startIndex: 0,
			maxChars: 4,
		});
		expect(first.body).toBe("abcd");
		expect(first.truncated).toBe(true);
		expect(first.nextIndex).toBe(4);
		expect(first.chars).toBe(10);
		expect(first.text).toContain("truncated at 4 of 10 characters; call read_doc again with startIndex=4");

		const last = formatPage({
			tool: "read_doc",
			path: "doc.pdf",
			format: "pdf",
			bytes: 100,
			text: "abcdefghij",
			startIndex: 4,
			maxChars: 10,
		});
		expect(last.body).toBe("efghij");
		expect(last.truncated).toBe(false);
		expect(last.nextIndex).toBe(10);
		expect(last.text).not.toContain("truncated at");
	});
});

describe("summarizeRead", () => {
	test("describes empty, past-end, whole and paged results", () => {
		expect(summarizeRead({ format: "pdf", chars: 0, startIndex: 0, nextIndex: 0, truncated: false })).toEqual({
			format: "PDF",
			detail: "no extractable text",
			truncated: false,
		});
		expect(summarizeRead({ format: "docx", chars: 10, startIndex: 10, nextIndex: 10, truncated: false })).toEqual({
			format: "DOCX",
			detail: "no text at 10 of 10 chars",
			truncated: false,
		});
		expect(summarizeRead({ format: "pdf", chars: 1_200, startIndex: 0, nextIndex: 1_200, truncated: false })).toEqual({
			format: "PDF",
			detail: "1,200 chars",
			truncated: false,
		});
		expect(summarizeRead({ format: "pdf", chars: 42_478, startIndex: 0, nextIndex: 40_000, truncated: true })).toEqual({
			format: "PDF",
			detail: "chars 1–40,000 of 42,478",
			note: "next at 40,000",
			truncated: true,
		});
		expect(
			summarizeRead({ format: "pdf", chars: 42_478, startIndex: 40_000, nextIndex: 42_478, truncated: false }),
		).toEqual({
			format: "PDF",
			detail: "chars 40,001–42,478 of 42,478",
			note: "complete",
			truncated: false,
		});
	});

	test("the model text and the summary derive their state from the same page", () => {
		const text = "a😀b中c".repeat(50);
		const input = {
			tool: "read_doc",
			path: "a.pdf",
			format: "pdf" as const,
			bytes: 1,
			text,
			startIndex: 0,
			maxChars: 10,
		};
		const page = formatPage(input);
		expect(page.chars).toBe(250);
		expect(page.nextIndex).toBe(10);
		const summary = summarizeRead({ format: input.format, startIndex: input.startIndex, ...page });
		expect(summary).toEqual({ format: "PDF", detail: "chars 1–10 of 250", note: "next at 10", truncated: true });
	});
});
