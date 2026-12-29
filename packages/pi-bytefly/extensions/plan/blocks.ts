/**
 * Block model for a plan document (pure).
 *
 * The browser review page anchors comments to source lines, and the plan's
 * grammar scanner (`doc/scan.ts`) records headings and list items rather than
 * the block ranges a page renders. This module maps markdown to source-line
 * ranges over the shared block scanner: `planBlocks` splits a plan into
 * fence-aware blocks (heading, paragraph, list item, code, quote, blank), and
 * the renderer, the feedback codec, and their tests all agree on that shape.
 *
 * It is deliberately smaller than a CommonMark parser. Every block keeps its
 * raw source lines, so the caller can render or edit them exactly as written.
 * Fenced code is opaque: a `#` or `- ` inside a fence is never a heading or a
 * step.
 */

import {
	FENCE,
	type MarkdownAlign,
	type MarkdownFence,
	type MarkdownListItem,
	scanBlocks,
	splitLines,
} from "@gavin-hu/pi-bytefly/lib/base/markdown/scan.ts";

/** How a block is rendered and grouped. */
export type PlanBlockKind = "heading" | "paragraph" | "list" | "code" | "quote" | "table" | "hr" | "blank";

/**
 * A contiguous, source-line-anchored chunk of a plan, with the structure its renderer reads.
 *
 * The scan already knows what a block is — a heading's level, a fence's body, a table's cells,
 * an item's marker — and the page used to parse all of it again out of `lines`. The fields are
 * per kind, and the island carries them, so the browser renderer draws instead of re-reading.
 */
export interface PlanBlock {
	/** 0-based first source line (inclusive). */
	start: number;
	/** 0-based last source line (inclusive). */
	end: number;
	kind: PlanBlockKind;
	/** The block's raw source lines, in order. */
	lines: string[];
	/** Heading level, 1-6. */
	level?: number;
	/** Heading text as written, inline markup included. */
	text?: string;
	/** A code block's fence marker. */
	fence?: MarkdownFence;
	/** A code block's source, its own delimiter lines removed. */
	body?: string[];
	/** A table's column alignment, from its delimiter row. */
	align?: MarkdownAlign[];
	/** A table's cells, header row first. */
	cells?: string[][];
	/** A list item's marker, indent and task box. */
	item?: MarkdownListItem;
	/** A quote's lines with their `>` markers removed. */
	quote?: string[];
}

/**
 * Split `plan` into source-line-anchored blocks, on the kit's one scan
 * (`lib/base/markdown/scan.ts`): this module is the plan's naming of it. A `fence` is
 * `code` here, and `start`/`end`/`lines` are the scan's, so a digest, an anchor or a
 * stored comment keeps meaning what it meant.
 */
export function planBlocks(plan: string): PlanBlock[] {
	if (plan === "") return [];
	return scanBlocks(splitLines(plan)).map((block): PlanBlock => {
		const base = { start: block.start, end: block.end, lines: block.lines };
		switch (block.kind) {
			case "heading":
				return { ...base, kind: "heading", level: block.level, text: block.text };
			case "fence":
				return { ...base, kind: "code", fence: block.fence, body: block.body };
			case "list":
				return { ...base, kind: "list", item: block.item };
			case "table":
				return { ...base, kind: "table", align: block.align, cells: block.cells };
			case "quote":
				return { ...base, kind: "quote", quote: block.quote };
			case "html":
				// The plan passes no `htmlEnd`, so the scan cannot yield an `html` block: HTML is prose
				// here, and the cast names that guarantee rather than widening the plan's own kinds.
				return { ...base, kind: block.kind as PlanBlockKind };
			default:
				return { ...base, kind: block.kind };
		}
	});
}

/** The block containing source line `line`, or the nearest block before it. */
export function blockAt(blocks: readonly PlanBlock[], line: number): PlanBlock | undefined {
	let candidate: PlanBlock | undefined;
	for (const block of blocks) {
		if (block.start <= line && line <= block.end) return block;
		if (block.start > line) break;
		candidate = block;
	}
	return candidate;
}

/**
 * The nearest block with content at or before `line`, else the first one after
 * it: what a comment in blank space belongs to.
 *
 * A blank line is a block, so {@link blockAt} may name one, but a comment cannot
 * hang on nothing: the review page renders no line for a blank block, so an
 * anchor there is one it can never attach a thread to.
 */
export function contentBlockAt(blocks: readonly PlanBlock[], line: number): PlanBlock | undefined {
	let before: PlanBlock | undefined;
	for (const block of blocks) {
		const content = block.kind !== "blank";
		if (block.start <= line) {
			if (content) before = block;
			continue;
		}
		if (content) return before ?? block;
	}
	return before;
}

/** The source inside a fenced code block, without its opening and closing fence lines. */
export function codeBody(block: PlanBlock): string[] {
	if (block.kind !== "code") return block.lines.slice();
	const lines = block.lines.slice();
	if (lines.length > 0 && FENCE.test(lines[0])) lines.shift();
	if (lines.length > 0 && FENCE.test(lines[lines.length - 1])) lines.pop();
	return lines;
}

/** The info string after an opening fence (`ts` in ```` ```ts ````), or `""` for a plain line. */
export function fenceInfo(line: string): string {
	const match = line.match(/^ {0,3}(?:`{3,}|~{3,})\s*(.*?)\s*$/);
	return match ? match[1] : "";
}
