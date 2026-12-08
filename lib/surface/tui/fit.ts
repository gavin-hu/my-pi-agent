/**
 * Fitting text to the columns a frame gives it: width arithmetic and indent.
 *
 * Every function works in terminal columns via `visibleWidth` / `truncateToWidth`,
 * never string length, and every result fits the width it was given: a width, a
 * clip, a wrap, and an indent are one job, because a line is fitted the same way
 * whether it is a row, a label, or the body of a block.
 *
 * Named `fit.ts`, not `text.ts`, because `lib/kernel/core/text.ts` already owns the
 * sanitizers this module chooses between for a kind of text; the name says what
 * this module does to a line, not what a line is made of.
 *
 * Value-only: pure functions and constants over their arguments, no theme.
 */

import { sliceByColumn, stripTerminalSequences, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { sanitizeLine, sanitizeUntrustedLine } from "../../kernel/core/text.ts";

/** The columns a label gets before it stops reading as a label. */
export const LABEL_WIDTH = 48;

/**
 * The columns a row's label keeps before the row's trailing cell is priced down.
 *
 * A row is two cells and one line, and `cells` gives the last cell its columns first — right for a
 * value at the end of a line, wrong for a label, which is what the row exists to say. So the row
 * keeps this floor for its label and spends the anchor instead. It lives here, beside
 * `LABEL_WIDTH`, because both are a floor for text rather than a row's own taste: the kit reads it
 * (`rows.ts`), and so does the board's fold (`extensions/board/rows.ts`), so the two cannot disagree.
 */
export const ROW_HOLD = 24;

/**
 * A usable drawing width in columns: terminal arithmetic starts from one column,
 * never zero, so a narrow or unknown width never produces an empty frame.
 */
export function usableWidth(width: number): number {
	return Math.max(1, Math.floor(width));
}

/**
 * Clip a possibly-themed string to `width` columns, marking a cut with `ellipsis`.
 *
 * A plain input gives plain text back: the terminal library closes the style it thinks is open
 * around the mark, which for text that carried no style is two resets a reader never asked for
 * and a later sanitizer then turns into printable junk (`[0m`). Only an input that already holds
 * an escape keeps what the library wrote, because there the resets are doing their job.
 */
export function clip(text: string, width: number, ellipsis = "…"): string {
	const clipped = truncateToWidth(text, usableWidth(width), ellipsis);
	return clipped === text || text.includes("\u001b") ? clipped : stripTerminalSequences(clipped);
}

/**
 * Clip from the middle, keeping both ends: `example.com/…/retry-policy`.
 *
 * The tail carries the identity (a path's basename, a URL's path) and the head the context
 * (a host, a directory), which is why {@link clipLine} offers this as a mode; prose uses the
 * end instead, because its opening words matter more than its tail. A themed string keeps
 * its colours on both the head and the tail.
 */
function clipMiddle(text: string, width: number, ellipsis = "…"): string {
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
/**
 * A row renderer's answer, as lines: one for a row that clips, several for one that folds.
 *
 * The kit's one normalizer, because a row builder returns `string | readonly string[]` in two places
 * — a tool result's `TailRowLine` and a screen body's `line` — and a second copy of this is a second
 * answer to what "one row" means.
 */
export function asLines(drawn: string | readonly string[]): readonly string[] {
	return typeof drawn === "string" ? [drawn] : drawn;
}

export function clipLine(text: string, width: number, mode: LineClip = "end"): string {
	return mode === "middle" ? clipMiddle(text, width) : clip(text, width);
}

/**
 * What kind of text a leaf holds, which is what decides how it may reach a terminal.
 *
 * `prose` is text a person or a model wrote — a card's note, a question, a plan — and a
 * control character in it becomes a space, because it is one line. `program` is a program's
 * own output — a log line, a child's stdout, a tailed file — whose escape sequences are
 * removed whole: {@link sanitizeLine} would leave `[31m` behind, having turned the ESC into
 * a space. `typed` is text this package itself built (a glyph record, a counted number, a
 * painted fragment) and needs nothing; a kind rather than a bare `identity` because a caller
 * that reaches for it has to say which of the three it means.
 */
export type Kind = "prose" | "program" | "typed";

/** The sanitizer a kind of text gets, as one table so no call site chooses one. */
export const TEXT_POLICY: Readonly<Record<Kind, (text: string) => string>> = {
	prose: sanitizeLine,
	program: sanitizeUntrustedLine,
	typed: (text) => text,
};

/** One kind's sanitizer, for a caller that has text and a provenance but no label to draw. */
export function sanitizeFor(kind: Kind, text: string): string {
	return TEXT_POLICY[kind](text);
}

/**
 * A single-line label, sanitized by its provenance and clipped to `width` columns.
 *
 * The sanitizer runs first, then the clip: cutting the raw text first would put a cut
 * inside an escape sequence a sanitizer can no longer recognize, and a newline would be
 * left to break the row in two. The sanitizer is named by {@link Kind}, never passed in,
 * so a caller with log- or file-authored text cannot reach for the wrong one — which is
 * what the two functions this replaces asked it to do, `labelLine` with a function argument
 * and `clipLabel` with a different default the name did not say.
 */
export function label(text: string, options: { kind?: Kind; width?: number } = {}): string {
	const { kind = "prose", width = LABEL_WIDTH } = options;
	return clip(sanitizeFor(kind, text), width);
}

/** Pad `text` on the right to exactly `width` columns. Never truncates. */
export function padTo(text: string, width: number): string {
	const missing = usableWidth(width) - visibleWidth(text);
	return missing > 0 ? text + " ".repeat(missing) : text;
}

/**
 * Where a row's cells land on one line, and what separates them.
 */
export interface CellsOptions {
	/**
	 * Columns that must separate two cells. Default 1 for `edges`, 2 for `pair`; `drop`
	 * spends `separator` instead.
	 */
	gap?: number;
	/**
	 * `edges` — the first run at the margin, the last cell at the edge: a label on the left
	 * and a value on the right.
	 * `pair` — the cells read as one pair on the left, the line ending after the last.
	 * `drop` — as many whole cells as fit, the rest dropped and the loss marked.
	 * Default `edges`.
	 */
	align?: "edges" | "pair" | "drop";
	/** What joins a `drop` row's cells, and the middle run of either other mode. Default a space. */
	separator?: string;
	/** The mark a `drop` row leaves when a cell was dropped. Default `…`. */
	overflow?: string;
}

/**
 * One row of cells on one line, in the mode its caller chose.
 *
 * The three modes were three functions (`splitRow`, `inlineRow`, `fitCells`) whose bodies
 * were one operation with one policy changed: build the run, give the last cell its columns,
 * and let the rest have what is left. Naming the policy at the call rather than in the
 * function name is what lets a reader see that a summary row and a label/value row are the
 * same arithmetic — and it is where a fourth mode would arrive, instead of a fourth copy.
 *
 * `edges` anchors the last cell at the margin edge — it is clipped only after the run before
 * it has been clipped away, so a value at the end of a line (a model name, a metric) survives
 * a tight terminal instead of vanishing; an empty last cell means no trailing padding.
 * `pair` keeps the cells together on the left, so a tight line still keeps the value and the
 * gap shrinks in whole columns before the value loses anything. `drop` keeps whole cells
 * only, marking what it dropped with `overflow` and reserving that mark's columns first.
 *
 * A run of more than two cells joins the middle ones with `separator` in the first two modes,
 * which is the same rule `drop` applies to all of them.
 */
export function cells(items: readonly string[], width: number, options: CellsOptions = {}): string {
	const { align = "edges", separator = " ", overflow = "…" } = options;
	if (align === "drop") return dropCells(items, width, separator, overflow);
	if (items.length <= 1) return clip(items[0] ?? "", width);

	const run = items.slice(0, -1).join(separator);
	const last = items[items.length - 1] ?? "";
	const w = usableWidth(width);
	if (!last) return clip(run, w);

	const gap = Math.max(0, Math.floor(options.gap ?? (align === "pair" ? 2 : 1)));
	const lastCell = clip(last, w);
	const lastWidth = visibleWidth(lastCell);
	const runBudget = w - lastWidth - gap;
	if (runBudget <= 0) return lastCell;

	const runCell = clip(run, runBudget);
	if (align === "pair") {
		const between = " ".repeat(Math.max(0, Math.min(gap, w - visibleWidth(runCell) - lastWidth)));
		return `${runCell}${between}${lastCell}`;
	}
	return padTo(runCell, w - lastWidth) + lastCell;
}

/**
 * Join as many whole cells as fit, dropping trailing cells rather than clipping one in half.
 * The first cell is always kept, so an over-wide line degrades to a clipped first cell instead
 * of an empty one.
 *
 * A dropped cell is marked: the line ends with `overflow`, reserved before the prefix is
 * fitted, so a narrow line reads as a summary that lost a cell rather than as the whole one.
 * The separator before the mark is spent only when it costs no cell — a three-column ` · `
 * would otherwise drop a cell to say it dropped one, so the mark then sits against the last
 * cell that fits. Pass a themed `overflow` to keep the mark in the same role as the separator.
 */
function dropCells(items: readonly string[], width: number, separator: string, overflow: string): string {
	const w = usableWidth(width);
	const markWidth = visibleWidth(overflow);
	const tight = fitPrefix(items, w - markWidth, separator);
	if (tight.length === items.length) return clip(tight.join(separator), w);
	const spent = w - markWidth - visibleWidth(separator);
	const spaced = fitPrefix(items, spent, separator);
	const punctuate = spaced.length === tight.length && visibleWidth(spaced[0]) <= spent;
	const head = (punctuate ? spaced : tight).join(separator);
	// The first cell keeps its place even when the mark cannot sit beside it: its own
	// clip already says the line was cut.
	if (visibleWidth(head) + markWidth > w) return clip(head, w);
	return clip(`${head}${punctuate ? separator : ""}${overflow}`, w);
}

/** The longest leading run of whole cells that fits `width`, the first always kept. */
function fitPrefix(items: readonly string[], width: number, separator: string): string[] {
	const kept: string[] = [];
	for (const cell of items) {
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
 * tokens (tabs, tags) where `cells`' single-line drop would lose one; unlike
 * {@link cells} it may return several lines, and always returns one.
 */
export function flowCells(items: readonly string[], width: number): string[] {
	const w = usableWidth(width);
	const lines: string[] = [];
	let current = "";
	let currentWidth = 0;
	for (const cell of items) {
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

/** The columns an indent costs, clamped so the prefix always leaves at least one column. */
export function bodyIndent(indent: number, width: number): number {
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
	const indent = bodyIndent(options.indent ?? 0, w);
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
