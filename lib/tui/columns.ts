/**
 * Width arithmetic for the terminal: justify, fit, pad, and clip lines.
 *
 * Every function works in terminal columns via `visibleWidth` /
 * `truncateToWidth`, never string length, and every result fits the width it
 * was given. Themed strings pass through unchanged except where a cell has to
 * be clipped, so a color survives every cell that fits.
 *
 * Value-only: pure functions over their arguments.
 */

import { sliceByColumn, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { sanitizeLine, sanitizeUntrustedLine } from "../core/format.ts";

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
