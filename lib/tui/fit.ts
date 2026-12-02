/**
 * Fitting text to the columns a frame gives it: width arithmetic and indent.
 *
 * Every function works in terminal columns via `visibleWidth` / `truncateToWidth`,
 * never string length, and every result fits the width it was given: a width, a
 * clip, a wrap, and an indent are one job, because a line is fitted the same way
 * whether it is a row, a label, or the body of a block.
 *
 * Named `fit.ts`, not `text.ts`, because `lib/core/text.ts` already owns the
 * sanitizers this module chooses between for a kind of text; the name says what
 * this module does to a line, not what a line is made of.
 *
 * Value-only: pure functions and constants over their arguments, no theme.
 */

import {
	type Component,
	sliceByColumn,
	stripTerminalSequences,
	truncateToWidth,
	visibleWidth,
} from "@earendil-works/pi-tui";
import { sanitizeLine, sanitizeUntrustedLine } from "../core/text.ts";

/** The columns a label gets before it stops reading as a label. */
export const LABEL_WIDTH = 48;

/**
 * A usable drawing width in columns: terminal arithmetic starts from one column,
 * never zero, so a narrow or unknown width never produces an empty frame.
 */
export function usableWidth(width: number): number {
	return Math.max(1, Math.floor(width));
}

/** Clip a possibly-themed string to `width` columns, marking a cut with `ellipsis`. */
export function clip(text: string, width: number, ellipsis = "…"): string {
	return truncateToWidth(text, usableWidth(width), ellipsis);
}

/**
 * Clip from the middle, keeping both ends: `example.com/…/retry-policy`.
 *
 * Use it when the tail carries the identity (a path's basename, a URL's path)
 * and the head carries the context (a host, a directory). Prose should use
 * {@link clip} instead, because its opening words matter more than its tail.
 * A themed string keeps its colours on both the head and the tail.
 */
export function clipMiddle(text: string, width: number, ellipsis = "…"): string {
	const w = usableWidth(width);
	if (visibleWidth(text) <= w) return text;
	const ellipsisWidth = visibleWidth(ellipsis);
	const budget = w - ellipsisWidth;
	if (budget <= 0) return clip(text, w, ellipsis);

	// One more column for the head, so an odd budget leaves the longer half where
	// the eye starts; the tail is sliced by grapheme, never split.
	const headWidth = Math.ceil(budget / 2);
	const tailWidth = budget - headWidth;
	const head = truncateToWidth(text, headWidth, "");
	const tail = tailWidth > 0 ? sliceByColumn(text, visibleWidth(text) - tailWidth, tailWidth, true) : "";
	return clip(`${head}${ellipsis}${tail}`, w, ellipsis);
}

/** How a line gives up columns when the terminal is narrow. */
export type LineClip = "end" | "middle";

/**
 * One line clipped to `width` columns in the mode its caller chose.
 *
 * The one body behind both the call line (`ToolCallText`) and the identity lines a result
 * builds at its width (`LinesAtWidth`): `middle` keeps a path's or URL's head and tail, `end`
 * keeps the opening words of prose. A line that fits passes through untouched.
 */
export function clipLine(text: string, width: number, mode: LineClip = "end"): string {
	return mode === "middle" ? clipMiddle(text, width) : clip(text, width);
}

/**
 * A single-line label clipped to {@link LABEL_WIDTH}.
 *
 * The sanitizer runs first, then the clip: cutting the raw text first would put
 * a cut inside an escape sequence a sanitizer can no longer recognize, and a
 * newline would be left to break the row in two. The default is
 * {@link sanitizeLine}; an extension with its own log- or file-authored text
 * passes that sanitizer instead.
 */
export function labelLine(text: string, sanitize: (text: string) => string = sanitizeLine): string {
	return clip(sanitize(text), LABEL_WIDTH);
}

/** A label clipped to one safe display line. */
export function clipLabel(text: string): string {
	return labelLine(text, sanitizeUntrustedLine);
}

/** Pad `text` on the right to exactly `width` columns. Never truncates. */
export function padTo(text: string, width: number): string {
	const missing = usableWidth(width) - visibleWidth(text);
	return missing > 0 ? text + " ".repeat(missing) : text;
}

/**
 * Left/right justify on one line: the left cell sits at the margin, the right
 * cell at the edge, and at least `minGap` columns separate them.
 *
 * The right cell is the anchor — it is clipped only after the left cell has
 * been clipped away — so a value at the end of a line (a model name, a metric)
 * survives a tight terminal instead of vanishing. An empty right cell means a
 * plain left-aligned line with no trailing spaces.
 */
export function splitRow(left: string, right: string, width: number, minGap = 1): string {
	const w = usableWidth(width);
	if (!right) return clip(left, w);
	const gap = Math.max(0, Math.floor(minGap));
	const rightCell = clip(right, w);
	const rightWidth = visibleWidth(rightCell);
	const leftBudget = w - rightWidth - gap;
	if (leftBudget <= 0) return rightCell;
	return padTo(clip(left, leftBudget), w - rightWidth) + rightCell;
}

/**
 * Left cell, then a gap, then the right cell, with the result ending after the
 * right cell instead of filling the width.
 *
 * The sibling of {@link splitRow}: a label and its value read as one pair on a
 * wide terminal instead of sitting at opposite edges, while a tight line still
 * keeps the value — the left cell is clipped to make room, and the gap shrinks
 * in whole columns before the right cell loses anything.
 */
export function inlineRow(left: string, right: string, width: number, gap = 2): string {
	const w = usableWidth(width);
	if (!right) return clip(left, w);
	const space = Math.max(0, Math.floor(gap));
	const rightCell = clip(right, w);
	const rightWidth = visibleWidth(rightCell);
	const leftBudget = w - rightWidth - space;
	if (leftBudget <= 0) return rightCell;
	const leftCell = clip(left, leftBudget);
	const separator = " ".repeat(Math.max(0, Math.min(space, w - visibleWidth(leftCell) - rightWidth)));
	return `${leftCell}${separator}${rightCell}`;
}

/**
 * Join as many whole cells as fit, dropping trailing cells rather than
 * clipping one in half. The first cell is always kept, so an over-wide line
 * degrades to a clipped first cell instead of an empty one.
 *
 * A dropped cell is marked: the line ends with `overflow`, reserved before the
 * prefix is fitted, so a narrow line reads as a summary that lost a cell rather
 * than as the whole one. The separator before the mark is spent only when it
 * costs no cell — a three-column ` · ` would otherwise drop a cell to say it
 * dropped one, so the mark then sits against the last cell that fits. Pass a
 * themed `overflow` to keep the mark in the same role as the separator.
 */
export function fitCells(cells: readonly string[], width: number, separator = " ", overflow = "…"): string {
	const w = usableWidth(width);
	const markWidth = visibleWidth(overflow);
	const tight = fitPrefix(cells, w - markWidth, separator);
	if (tight.length === cells.length) return clip(tight.join(separator), w);
	const spent = w - markWidth - visibleWidth(separator);
	const spaced = fitPrefix(cells, spent, separator);
	const punctuate = spaced.length === tight.length && visibleWidth(spaced[0]) <= spent;
	const head = (punctuate ? spaced : tight).join(separator);
	// The first cell keeps its place even when the mark cannot sit beside it: its own
	// clip already says the line was cut.
	if (visibleWidth(head) + markWidth > w) return clip(head, w);
	return clip(`${head}${punctuate ? separator : ""}${overflow}`, w);
}

/** The longest leading run of whole cells that fits `width`, the first always kept. */
function fitPrefix(cells: readonly string[], width: number, separator: string): string[] {
	const kept: string[] = [];
	for (const cell of cells) {
		const candidate = [...kept, cell].join(separator);
		if (kept.length > 0 && visibleWidth(candidate) > width) break;
		kept.push(cell);
	}
	return kept;
}

/**
 * Lay atomic, already-themed cells onto lines no wider than `width`.
 *
 * Cells are never split: one that would not fit moves to the next line, and one
 * wider than the whole width is clipped. Use this for a row of independent
 * tokens (tabs, tags) where `fitCells`' single-line drop would lose one; unlike
 * {@link fitCells} it may return several lines, and always returns one.
 */
export function flowCells(cells: readonly string[], width: number): string[] {
	const w = usableWidth(width);
	const lines: string[] = [];
	let current = "";
	let currentWidth = 0;
	for (const cell of cells) {
		let text = cell;
		let cellWidth = visibleWidth(cell);
		if (cellWidth > w) {
			text = truncateToWidth(cell, w);
			cellWidth = visibleWidth(text);
		}
		if (currentWidth > 0 && currentWidth + cellWidth > w) {
			lines.push(current);
			current = "";
			currentWidth = 0;
		}
		current += text;
		currentWidth += cellWidth;
	}
	lines.push(current);
	return lines;
}

// The transcript indent: how a non-prose block sits under its headline. A tool block, a
// shared notice, and a subagent's quoted output all hang from one left edge. A block may
// lead with a headline (a tool's own call line) at the outer indent; the body sits
// `BODY_INDENT` further in, directly under it with no separator line, which is what keeps a
// tool block compact. The body's first indent column may instead carry a rail glyph, passed
// in pre-painted by the caller so this module stays value-only.

/** Columns the body sits in beyond a block's outer indent. */
export const BODY_INDENT = 2;

/** How an indented block is placed. */
export interface IndentOptions {
	/** Columns the body is indented; a headline sits `BODY_INDENT` to its left. */
	indent?: number;
	/**
	 * A pre-painted, one-column rail glyph for the body's first indent column; the
	 * rest of the indent stays spaces. Ignored below `BODY_INDENT`, where there is
	 * no column to spare. Default: no rail.
	 */
	rail?: string;
	/**
	 * Start the rail after the headline's continuation: keep the leading run of
	 * non-blank body lines plain-indented, up to the first blank line. Set when the
	 * headline degenerated to the bare subject name (a tool's call line whose path
	 * moved onto the body), so the rail begins with the result instead of the
	 * wrapped call. Ignored without a rail. Default false.
	 */
	railAfterCall?: boolean;
	/** Drop leading lines with no visible content. Default false. */
	trimLeading?: boolean;
	/** Drop trailing lines with no visible content. Default true. */
	trimTrailing?: boolean;
	/**
	 * Lead with the first non-blank line as the block's headline, at
	 * `indent - BODY_INDENT`, with the body immediately after it. Default false.
	 */
	headline?: boolean;
	/**
	 * Suffix appended when a body line is clipped. Default empty: a body is clipped
	 * silently. The headline always clips with `…`. A notice sets `…` so a
	 * truncated row reads as truncated.
	 */
	bodyClip?: string;
}

/**
 * A line with no visible text. Tested after stripping terminal sequences, so a
 * line that is only spaces carrying a background (a `Box`'s own padding) counts
 * as blank rather than as content.
 */
export function isBlank(line: string): boolean {
	return stripTerminalSequences(line).trim().length === 0;
}

/** An image-protocol line must pass through unprefixed, or the sequence corrupts. */
const IMAGE_LINE = /^\u001b(?:P|_G|\]1337;)/;

/** The body indent, clamped so the prefix always leaves at least one column. */
function clampIndent(indent: number, width: number): number {
	return Math.max(0, Math.min(Math.floor(indent), Math.max(0, width - 1)));
}

/**
 * The body prefix: the rail glyph in the indent's first body column, or plain
 * spaces. The glyph must be one visible column, so the prefix is exactly `indent`
 * columns wide; the gap after it is the remaining `BODY_INDENT - 1`.
 */
function bodyPrefix(indent: number, rail: string | undefined): string {
	if (!rail || indent < BODY_INDENT) return " ".repeat(indent);
	const base = Math.max(0, indent - BODY_INDENT);
	return `${" ".repeat(base)}${rail}${" ".repeat(indent - base - 1)}`;
}

/**
 * A source line with no visible text; an image sequence is never blank. Tested
 * on the block's own line, not the placed one, so a rail glyph does not make an
 * empty body line read as content.
 */
function isBlankBody(line: string): boolean {
	return !IMAGE_LINE.test(line) && isBlank(line);
}

/**
 * Whether a placed line already fits its width.
 *
 * A tab expands to three columns, so a line carrying one always needs measuring.
 * Otherwise a string no longer than the width cannot be wider — painted text only
 * inflates `length` — so only a longer one is measured, which is worth doing
 * because `visibleWidth` falls back to grapheme segmentation for the non-ASCII
 * glyphs a transcript uses.
 */
function fitsWidth(placed: string, width: number): boolean {
	if (placed.includes("\t")) return visibleWidth(placed) <= width;
	return placed.length <= width || visibleWidth(placed) <= width;
}

/**
 * Place a line behind `prefix`, clipped to `width`.
 *
 * `truncateToWidth` measures and rebuilds the whole line on every call, and
 * placing runs per line, so a line that already fits is a plain concat instead.
 */
function place(prefix: string, line: string, width: number, clip: string): string {
	const placed = `${prefix}${line}`;
	return fitsWidth(placed, width) ? placed : truncateToWidth(placed, width, clip);
}

/**
 * Indent each line of an already-rendered block by `indent` columns, clipping
 * each to `width`. The block should be built at `width - indent` so nothing is
 * lost to the prefix; the clip is only a safety net. A line carrying an image
 * protocol sequence is passed through untouched, and trailing lines with no
 * visible content are dropped (by default). When `headline` is set, the first
 * non-blank line leads at `indent - BODY_INDENT` and the body follows directly —
 * no separator line — and its own leading blanks are dropped so a tool's spacing
 * never leaves a gap under the headline. With `rail` set, the body's first indent
 * column carries the glyph instead of a space; `railAfterCall` keeps the call's
 * continuation lines plain, so the rail starts with the result.
 */
export function indentBlockLines(body: readonly string[], width: number, options: IndentOptions = {}): string[] {
	const w = Math.max(1, width);
	const indent = clampIndent(options.indent ?? 0, w);
	const prefix = bodyPrefix(indent, options.rail);
	const plainPrefix = " ".repeat(indent);
	const clip = options.bodyClip ?? "";

	// The headline is the first line with something to say; it leads at the base.
	let headline: string | undefined;
	let rest: readonly string[] = body;
	if (options.headline) {
		const index = body.findIndex((line) => !IMAGE_LINE.test(line) && !isBlank(line));
		if (index >= 0) {
			headline = body[index];
			rest = body.slice(index + 1);
		}
	}

	// A call whose subject moved onto the body keeps those lines unrailed, so the
	// rail starts with the result rather than under a bare tool name.
	let railStart = 0;
	if (options.rail && options.railAfterCall) {
		while (railStart < rest.length && !isBlank(rest[railStart] ?? "")) railStart++;
	}

	const placed: string[] = [];
	for (const [index, line] of rest.entries()) {
		placed.push(IMAGE_LINE.test(line) ? line : place(index < railStart ? plainPrefix : prefix, line, w, clip));
	}

	// Trim by index over the source, which lines up one-to-one with the placed
	// lines, so a blank scan only walks the run it drops instead of every line.
	let start = 0;
	let end = rest.length;
	if (options.trimLeading) {
		while (start < end && isBlankBody(rest[start] ?? "")) start++;
	}
	if (options.trimTrailing !== false) {
		while (end > start && isBlankBody(rest[end - 1] ?? "")) end--;
	}

	const lead =
		headline === undefined ? undefined : place(" ".repeat(Math.max(0, indent - BODY_INDENT)), headline, w, "…");
	if (start === 0 && end === placed.length) {
		if (lead !== undefined) placed.unshift(lead);
		return placed;
	}
	const lines = placed.slice(start, end);
	if (lead !== undefined) lines.unshift(lead);
	return lines;
}

/**
 * Render `inner` at the width the indent leaves, so nothing is lost to the
 * prefix. An absent `inner` renders nothing, so a tool with no output adds no
 * blank block. The lines are not indented yet; a caller that has to inspect the
 * block before placing it passes them to `indentBlockLines`.
 *
 * Readonly because they are the inner component's own render result: Pi's
 * `Component` hands back an array it may cache and reuse across frames, so a
 * caller must not edit one in place.
 */
export function bodyLines(inner: Component | undefined, width: number, indent = 0): readonly string[] {
	if (!inner) return [];
	const w = Math.max(1, width);
	// The prefix is spaces here (no rail), so its width is the clamped indent.
	const prefixWidth = clampIndent(indent, w);
	return inner.render(Math.max(1, w - prefixWidth));
}
