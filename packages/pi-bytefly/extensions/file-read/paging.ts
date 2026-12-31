/**
 * Model-facing text formatting, paging, and the transcript summary for `read_doc`.
 *
 * `formatPage` and `summarizeRead` share one page-state rule and one code-point slice,
 * so the model's text and the transcript's summary cannot drift. The slice walks the
 * text's code points in place rather than materializing an array of them, so CJK and
 * emoji stay well-formed without copying the whole document.
 */

import { formatCount } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { FormatId } from "./formats.ts";

export interface PageInput {
	/** The tool that produced this page; named in the truncation note. */
	tool: string;
	path: string;
	format: FormatId;
	bytes: number;
	text: string;
	startIndex: number;
	maxChars: number;
}

export interface FormattedPage {
	/** The requested slice of the extracted text. */
	body: string;
	/** Header, body, and any truncation note. */
	text: string;
	truncated: boolean;
	/** Offset to pass as `startIndex` for the next chunk. */
	nextIndex: number;
	/** Total characters in the extracted text. */
	chars: number;
}

/** The one page-state rule both the model text and the transcript summary read. */
export type PageKind = "empty" | "past-end" | "whole" | "range";

export interface PageFacts {
	/** Total characters in the extracted text. */
	chars: number;
	startIndex: number;
	nextIndex: number;
	truncated: boolean;
}

export function pageKind(input: Pick<PageFacts, "chars" | "startIndex" | "truncated">): PageKind {
	if (input.chars === 0) return "empty";
	if (input.startIndex >= input.chars) return "past-end";
	if (input.startIndex <= 0 && !input.truncated) return "whole";
	return "range";
}

export interface CodePointSlice {
	body: string;
	chars: number;
	nextIndex: number;
	truncated: boolean;
}

/**
 * Slice `text` by code point from `startIndex`, keeping at most `maxChars` code points.
 *
 * One pass counts the code points and records where the requested range starts and ends;
 * only the requested range is sliced out. A page past the end has an empty body and
 * `nextIndex` at the text's total length.
 */
export function sliceCodePoints(text: string, startIndex: number, maxChars: number): CodePointSlice {
	let total = 0;
	let startOffset = -1;
	let endOffset = text.length;
	for (let offset = 0; offset < text.length; ) {
		if (total === startIndex) startOffset = offset;
		if (total === startIndex + maxChars) endOffset = offset;
		const codePoint = text.codePointAt(offset) ?? 0;
		offset += codePoint > 0xffff ? 2 : 1;
		total++;
	}
	if (startIndex >= total) return { body: "", chars: total, nextIndex: total, truncated: false };
	const nextIndex = Math.min(total, startIndex + maxChars);
	return {
		body: text.slice(startOffset, endOffset),
		chars: total,
		nextIndex,
		truncated: nextIndex < total,
	};
}

export function formatPage(input: PageInput): FormattedPage {
	const slice = sliceCodePoints(input.text, input.startIndex, input.maxChars);
	const header = `Path: ${input.path}\nFormat: ${input.format.toUpperCase()}\nSize: ${input.bytes} bytes`;
	const kind = pageKind({
		chars: slice.chars,
		startIndex: input.startIndex,
		truncated: slice.truncated,
	});

	if (kind === "empty") {
		const text = `${header}\n\n(no extractable text; the file may be empty or contain no readable text)`;
		return { body: "", text, truncated: false, nextIndex: 0, chars: 0 };
	}

	if (kind === "past-end") {
		const text = `${header}\n\n(no text at startIndex ${input.startIndex}; total ${slice.chars} characters)`;
		return { body: "", text, truncated: false, nextIndex: slice.chars, chars: slice.chars };
	}

	let text = `${header}\n\n${slice.body}`;
	if (slice.truncated) {
		text += `\n\n… (truncated at ${slice.nextIndex} of ${slice.chars} characters; call ${input.tool} again with startIndex=${slice.nextIndex})`;
	}

	return {
		body: slice.body,
		text,
		truncated: slice.truncated,
		nextIndex: slice.nextIndex,
		chars: slice.chars,
	};
}

/** Inputs for `summarizeRead`, the fields the transcript summary reads. */
export interface SummaryInput extends PageFacts {
	format: FormatId;
}

/** Theme-free transcript summary: the format, the range detail, and any note. */
export interface PageSummary {
	/** Uppercase format id, e.g. `PDF`. */
	format: string;
	/** Range detail, e.g. `chars 1–40,000 of 42,478`. */
	detail: string;
	/** `next at N` when truncated, `complete` for a non-first final page. */
	note?: string;
	/** Whether more text remains; the renderer colours the note with this. */
	truncated: boolean;
}

/**
 * Describe a file-read result for the transcript, without theme colours.
 *
 * A complete first read shows the total; a paged read shows the returned range
 * and where to continue, so a truncated result is never mistaken for the whole
 * file.
 */
export function summarizeRead(input: SummaryInput): PageSummary {
	const format = input.format.toUpperCase();
	const kind = pageKind(input);
	if (kind === "empty") return { format, detail: "no extractable text", truncated: false };
	if (kind === "past-end") {
		return {
			format,
			detail: `no text at ${formatCount(input.startIndex)} of ${formatCount(input.chars)} chars`,
			truncated: false,
		};
	}
	if (kind === "whole") {
		return { format, detail: `${formatCount(input.chars)} chars`, truncated: false };
	}
	const range = `chars ${formatCount(input.startIndex + 1)}–${formatCount(input.nextIndex)} of ${formatCount(input.chars)}`;
	return {
		format,
		detail: range,
		note: input.truncated ? `next at ${formatCount(input.nextIndex)}` : "complete",
		truncated: input.truncated,
	};
}
