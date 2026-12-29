/**
 * The `edit` block's body: Pi's display diff read back into rows and laid out as
 * a grid the pack owns.
 *
 * `details.diff` is `mark + number + space + content` per line — `"-2   return
 * \`Hello, ${name}\`;"` — with a host elision drawn as ` ...` when it hides
 * context, so the mark and the number are present *before* the host lays the row
 * out. Framing the host's own drawing instead cannot recover them: a row that
 * overflows wraps outside both fields, and the continuation arrives with no mark,
 * no number, and its left edge five columns short of the code above it. That is
 * the lie this module exists to end (#1388).
 *
 * Four columns, one per row, in this order: the number (right-aligned to the
 * widest the diff carries), a space, the mark, a space, then the code. A row that
 * does not fit ends in `\` and continues at the same content column under a blank
 * number and a blank mark, so no code line is ever cut and a continuation still
 * reads as the same side of the diff. `\` is `faint`: it is the drawing speaking,
 * not the file.
 *
 * Value-only except the component: `readDiff`, `hunkRows`, `diffBody` and
 * `diffSummary` are pure over their arguments, and `EditBlock` holds one memo.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { type Component, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { formatDuration } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { cells, clip } from "@gavin-hu/pi-bytefly/lib/surface/tui/fit.ts";
import { expandHint, GLYPHS, SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { RenderCache } from "@gavin-hu/pi-bytefly/lib/surface/tui/render-cache.ts";
import { paint, type TuiRole } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { errorLine } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";

/** The mark a diff row carries, as the host writes it. */
export type DiffMark = "+" | "-" | " ";

/** One run of a row's text, strong where the word itself changed. */
export interface DiffPiece {
	text: string;
	strong: boolean;
}

/** One line of the file, as the diff wrote it. */
export interface DiffLineRow {
	kind: "line";
	mark: DiffMark;
	number: string;
	pieces: readonly DiffPiece[];
}

/** A hunk header: the line ranges the rows under it cover. */
export interface DiffHeaderRow {
	kind: "header";
	old: readonly [number, number];
	fresh: readonly [number, number];
}

/** Context the host chose not to draw, and never counted. */
export interface DiffGapRow {
	kind: "gap";
}

/** A row as the block walks it: a file line, an elision, or a hunk's header. */
export type DiffRow = DiffLineRow | DiffHeaderRow | DiffGapRow;

/** What one `details.diff` reads as. */
export interface DiffDoc {
	rows: readonly (DiffLineRow | DiffGapRow)[];
	/** Columns the number field spends: the widest number the diff carries. */
	numberWidth: number;
	added: number;
	removed: number;
}

/** Rows the collapsed body is allowed, before the counted fold. */
export const BODY_ROWS = 11;

/** The host's grammar: a mark, an optionally padded number, a space, the text. */
const DIFF_LINE = /^([+-\s])(\s*\d*)\s(.*)$/;

/** A row with no number whose text is a bare ellipsis is the host's elision. */
const ELISION = /^\.\.\.$/;

/** The roles a row's ink spends, by mark. */
const ROW_ROLES: Record<DiffMark, TuiRole> = { "+": "ok", "-": "bad", " ": "label" };

/**
 * Read a `details.diff` into rows, sizing the number field and counting what
 * changed.
 *
 * A line the host's grammar does not match is kept whole as context text rather
 * than dropped: a future grammar should degrade to what it said, not to silence.
 */
export function readDiff(diff: string): DiffDoc {
	const rows: (DiffLineRow | DiffGapRow)[] = [];
	let numberWidth = 0;
	let added = 0;
	let removed = 0;
	for (const line of diff.split("\n")) {
		const match = DIFF_LINE.exec(line);
		if (!match) {
			if (line !== "") rows.push({ kind: "line", mark: " ", number: "", pieces: [{ text: line, strong: false }] });
			continue;
		}
		const mark = match[1] as DiffMark;
		const number = (match[2] ?? "").trim();
		const text = match[3] ?? "";
		if (mark === " " && number === "" && ELISION.test(text.trim())) {
			rows.push({ kind: "gap" });
			continue;
		}
		if (mark === "+") added++;
		if (mark === "-") removed++;
		numberWidth = Math.max(numberWidth, number.length);
		rows.push({ kind: "line", mark, number, pieces: [{ text, strong: false }] });
	}
	return { rows: markIntraline(rows), numberWidth, added, removed };
}

/** `+44 −2`, or `""` when the diff changes nothing. */
export function diffSummary(doc: DiffDoc): string {
	if (doc.added === 0 && doc.removed === 0) return "";
	const parts: string[] = [];
	if (doc.added > 0) parts.push(`+${doc.added}`);
	if (doc.removed > 0) parts.push(`\u2212${doc.removed}`);
	return parts.join(" ");
}

/**
 * Emphasize the words that changed, on a removed row and the added row under it.
 *
 * Only a one-for-one pair is paired: a block of removals beside a block of
 * additions is a rewrite, and emphasizing all of it says nothing the mark does
 * not. The common head and tail are found by token, so a re-indent or a renamed
 * neighbour leaves the middle — the token that actually moved — strong.
 */
function markIntraline(rows: readonly (DiffLineRow | DiffGapRow)[]): (DiffLineRow | DiffGapRow)[] {
	const out = rows.map((row) => row);
	for (let index = 0; index < out.length - 1; index++) {
		const removed = out[index];
		const added = out[index + 1];
		if (removed?.kind !== "line" || added?.kind !== "line") continue;
		if (removed.mark !== "-" || added.mark !== "+") continue;
		const [left, right] = emphasize(plain(removed.pieces), plain(added.pieces));
		out[index] = { ...removed, pieces: left };
		out[index + 1] = { ...added, pieces: right };
	}
	return out;
}

/** A row's pieces as one string. */
function plain(pieces: readonly DiffPiece[]): string {
	return pieces.map((piece) => piece.text).join("");
}

/** Tokens of text: a run of whitespace, or a run of everything else. */
function tokens(text: string): string[] {
	return text.split(/(\s+)/).filter((token) => token !== "");
}

/** Both strings as pieces, strong over the tokens they do not share. */
function emphasize(left: string, right: string): [DiffPiece[], DiffPiece[]] {
	const leftTokens = tokens(left);
	const rightTokens = tokens(right);
	let head = 0;
	while (head < leftTokens.length && head < rightTokens.length && leftTokens[head] === rightTokens[head]) head++;
	let tail = 0;
	while (
		tail < leftTokens.length - head &&
		tail < rightTokens.length - head &&
		leftTokens[leftTokens.length - 1 - tail] === rightTokens[rightTokens.length - 1 - tail]
	) {
		tail++;
	}
	return [piecesOf(leftTokens, head, leftTokens.length - tail), piecesOf(rightTokens, head, rightTokens.length - tail)];
}

/** `list` as pieces, strong over `[from, to)`. */
function piecesOf(list: readonly string[], from: number, to: number): DiffPiece[] {
	return list.map((text, index) => ({ text, strong: index >= from && index < to }));
}

/**
 * The rows a block draws: the diff's lines, each run of them under a header.
 *
 * A host elision ends the run it sits in — that is what it means, and the header
 * after it is how the block says where the reader is now. Headers are spent only
 * when they are earned: a single hunk that opens at line 1 needs no map, so a
 * four-line edit costs no row to say so.
 */
export function hunkRows(doc: DiffDoc): DiffRow[] {
	const groups: DiffLineRow[][] = [];
	let current: DiffLineRow[] = [];
	for (const row of doc.rows) {
		if (row.kind === "gap") {
			if (current.length > 0) groups.push(current);
			current = [];
			continue;
		}
		current.push(row);
	}
	if (current.length > 0) groups.push(current);
	const ranges = groups.map(rangeOf);
	const head = ranges[0];
	const mapped = groups.length > 1 || (head !== undefined && head.old[0] !== 1);
	const out: DiffRow[] = [];
	for (const [index, rows] of groups.entries()) {
		const range = ranges[index];
		if (mapped && range) out.push({ kind: "header", old: range.old, fresh: range.fresh });
		out.push(...rows);
	}
	return out;
}

/** The line ranges one run of rows covers, on each side of the diff. */
function rangeOf(rows: readonly DiffLineRow[]): { old: readonly [number, number]; fresh: readonly [number, number] } {
	let oldStart: number | null = null;
	let oldEnd: number | null = null;
	let freshStart: number | null = null;
	let freshEnd: number | null = null;
	for (const row of rows) {
		if (row.number === "") continue;
		const number = Number(row.number);
		if (!Number.isFinite(number)) continue;
		if (row.mark !== "+") {
			oldStart = oldStart ?? number;
			oldEnd = number;
		}
		if (row.mark !== "-") {
			freshStart = freshStart ?? number;
			freshEnd = number;
		}
	}
	const old = oldStart ?? freshStart ?? 1;
	const fresh = freshStart ?? oldStart ?? 1;
	return {
		old: [old, Math.max(old, oldEnd ?? old) || old],
		fresh: [fresh, Math.max(fresh, freshEnd ?? fresh) || fresh],
	};
}

/** One grapheme on a diff row, with its display width and weight. */
interface DiffCell {
	text: string;
	width: number;
	strong: boolean;
}

/** Split a line into terminal cells without splitting combining clusters. */
const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The block's body: rows at `width`, folded to `budget` unless expanded. */
export function diffBody(
	doc: DiffDoc,
	width: number,
	theme: Theme,
	options: { expanded?: boolean; budget?: number } = {},
): string[] {
	// Keep at least three columns for code where the width allows, shrinking the number
	// field first; the final clip guarantees the contract even at pathologically narrow widths.
	const numberWidth = Math.min(doc.numberWidth, Math.max(0, width - 6));
	const gutter = numberWidth + 3;
	const content = Math.max(1, width - gutter);
	const budget = options.expanded === true ? Number.POSITIVE_INFINITY : (options.budget ?? BODY_ROWS);
	const rows = hunkRows(doc);
	const lines: string[] = [];
	let hidden = 0;
	for (const [index, row] of rows.entries()) {
		const drawn = drawRow(row, numberWidth, content, theme).map((line) =>
			visibleWidth(line) <= width ? line : clip(line, width),
		);
		const rest = index < rows.length - 1 ? 1 : 0;
		if (lines.length + drawn.length > budget - rest) {
			hidden = rows.slice(index).filter((item) => item.kind !== "header").length;
			break;
		}
		lines.push(...drawn);
	}
	if (hidden > 0) {
		const counted = `${" ".repeat(gutter)}${paint(theme, "faint", `\u2026 ${hidden} more lines`)}`;
		const hinted = `${counted} ${expandHint(theme)}`;
		lines.push(visibleWidth(hinted) <= width ? hinted : clip(counted, width));
	}
	return lines;
}

/** One row as the lines it fits on. */
function drawRow(row: DiffRow, numberWidth: number, content: number, theme: Theme): string[] {
	if (row.kind === "header") {
		const range = (side: readonly [number, number]): string => `${side[0]}-${side[1]}`;
		return [`${" ".repeat(numberWidth + 3)}${paint(theme, "faint", `@@ ${range(row.old)} ${range(row.fresh)}`)}`];
	}
	if (row.kind === "gap") return [`${" ".repeat(numberWidth + 3)}${paint(theme, "faint", "\u2026")}`];
	const role = ROW_ROLES[row.mark];
	const head = gutterOf(row.number, row.mark, numberWidth, theme, role);
	const cont = " ".repeat(numberWidth + 3);
	const wrapped = wrapPieces(row.pieces, content);
	const marks = content > 2;
	return wrapped.map((pieces, index) => {
		const text = pieces.map((piece) => (piece.strong ? theme.inverse(piece.text) : piece.text)).join("");
		const mark = index === wrapped.length - 1 || !marks ? "" : paint(theme, "faint", ` ${GLYPHS.continuation}`);
		return `${index === 0 ? head : cont}${paint(theme, role, text)}${mark}`;
	});
}

/** The numbers right-aligned to the widest the diff carries, then the mark. */
function gutterOf(number: string, mark: DiffMark, numberWidth: number, theme: Theme, role: TuiRole): string {
	const shown = numberWidth > 0 ? number.slice(-numberWidth).padStart(numberWidth) : "";
	return `${paint(theme, "faint", shown)} ${paint(theme, role, mark)} `;
}

/** Split a piece run into graphemes with display widths. */
function cellsOf(pieces: readonly DiffPiece[]): DiffCell[] {
	const cells: DiffCell[] = [];
	for (const piece of pieces) {
		for (const { segment } of GRAPHEMES.segment(piece.text)) {
			const width = visibleWidth(segment);
			const last = cells[cells.length - 1];
			if (width === 0 && last !== undefined) last.text += segment;
			else cells.push({ text: segment, width, strong: piece.strong });
		}
	}
	return cells;
}

/**
 * A row's pieces laid onto lines no wider than `content` columns.
 *
 * One line that fits keeps the whole column; a row that must break reserves two
 * columns for ` \` on every line but its last, so the mark always sits in the same
 * place and the code never runs into it. Wrapping counts terminal columns, not code
 * units, and prefers a whitespace boundary.
 */
export function wrapPieces(pieces: readonly DiffPiece[], content: number): DiffPiece[][] {
	const cells = cellsOf(pieces);
	const total = cells.reduce((sum, cell) => sum + cell.width, 0);
	if (total <= content) return [pieces.slice()];
	const limit = content > 2 ? content - 2 : Math.max(1, content);
	const lines: DiffPiece[][] = [];
	let start = 0;
	while (start < cells.length) {
		let end = start;
		let width = 0;
		let whitespaceEnd = -1;
		while (end < cells.length) {
			const cell = cells[end];
			if (cell === undefined || width + cell.width > limit) break;
			width += cell.width;
			end++;
			if (/\s/.test(cell.text)) whitespaceEnd = end;
		}
		if (end === start) end = start + 1;
		if (end < cells.length && whitespaceEnd > start) end = whitespaceEnd;
		lines.push(merge(cells.slice(start, end)));
		start = end;
	}
	return lines;
}

/** Adjacent cells of one weight, as pieces. */
function merge(cells: ReadonlyArray<DiffCell>): DiffPiece[] {
	const out: DiffPiece[] = [];
	for (const cell of cells) {
		const last = out[out.length - 1];
		if (last && last.strong === cell.strong) last.text += cell.text;
		else out.push({ text: cell.text, strong: cell.strong });
	}
	return out;
}

/** The host `edit` renderer's live preview, while the call runs before its result. */
export interface EditPreview {
	/** The display diff computed from the args against the file on disk. */
	diff?: string;
	/** Why the preview could not be computed, when the args did not apply. */
	error?: string;
}

/** What the block draws: `edit <path>` with its size at the right margin. */
export interface EditBlockSource {
	/** The settled diff the result carries, or `undefined` while there is none. */
	diff(): string | undefined;
	/** The host renderer's live preview while the call runs, before the result settles. */
	preview(): EditPreview | undefined;
	/** The settled failure message, when the call failed. */
	error(): string | undefined;
	/** The file the call named. */
	path(): string;
	/** Whether the expand key has asked for every row. */
	expanded(): boolean;
	/** The recorded duration of the settled call in milliseconds, when there is one. */
	durationMs(): number | undefined;
}

/** The shortest duration worth a call-line column; matches the kit's `elapsedSuffix` floor. */
const PERCEPTIBLE_DURATION_MS = 1000;

/**
 * The `edit` block's own component: the call line, then the grid.
 *
 * The blank row after the headline is not decoration. The frame lifts the first
 * non-blank line as the block's headline and repaints the run that follows it as
 * the call's wrapped tail; a blank row ends that run, which is what keeps the
 * diff's inks its own (the same row the host's `Box` spends its `Spacer` on).
 *
 * While the call runs before its result, the host renderer's preview supplies the
 * diff (or its folded failure); once the result settles, its diff or folded
 * error wins and the preview is dropped.
 */
export class EditBlock implements Component {
	private readonly cache = new RenderCache();

	constructor(
		private readonly theme: Theme,
		private readonly source: EditBlockSource,
	) {}

	invalidate(): void {
		this.cache.invalidate();
	}

	render(width: number): string[] {
		const w = Math.max(1, Math.floor(width));
		const settledDiff = this.source.diff();
		const settledError = this.source.error();
		const preview = this.source.preview();
		const expanded = this.source.expanded();
		const durationMs = this.source.durationMs();
		return this.cache.keyed(
			[
				w,
				this.theme,
				settledDiff,
				settledError,
				preview?.diff,
				preview?.error,
				this.source.path(),
				expanded,
				durationMs,
			],
			() => {
				const previewDiff = settledDiff === undefined && settledError === undefined ? preview?.diff : undefined;
				const diff = settledDiff ?? previewDiff;
				const doc = diff === undefined ? undefined : readDiff(diff);
				const error = settledError ?? (doc === undefined && settledDiff === undefined ? preview?.error : undefined);
				const headline = headlineLine(this.theme, this.source.path(), doc, durationMs, w);
				if (error !== undefined) {
					const body = foldErrorLines(this.theme, error, expanded, w);
					return body.length === 0 ? [headline] : [headline, "", ...body];
				}
				if (doc === undefined) return [headline];
				const body = diffBody(doc, w, this.theme, { expanded });
				return body.length === 0 ? [headline] : [headline, "", ...body];
			},
		);
	}
}

/** A failure message folded to `bad` ink and wrapped to the block's width. */
function foldErrorLines(theme: Theme, message: string, expanded: boolean, width: number): string[] {
	const painted = errorLine(theme, message, expanded);
	return painted.split("\n").flatMap((line) => wrapTextWithAnsi(line, width));
}

/** `edit path` and, at the right margin, the diff size and any perceptible duration. */
function headlineLine(
	theme: Theme,
	path: string,
	doc: DiffDoc | undefined,
	durationMs: number | undefined,
	width: number,
): string {
	const name = paint(theme, "toolTitle", theme.bold("edit"));
	const subject = path === "" ? name : `${name} ${paint(theme, "meta", path)}`;
	const summary = doc === undefined ? "" : diffSummary(doc);
	const duration =
		durationMs !== undefined && Number.isFinite(durationMs) && durationMs >= PERCEPTIBLE_DURATION_MS
			? formatDuration(durationMs)
			: "";
	const right = [summary, duration].filter((part) => part !== "").join(SEPARATORS.item);
	return right === "" ? cells([subject], width) : cells([subject, paint(theme, "faint", right)], width);
}
