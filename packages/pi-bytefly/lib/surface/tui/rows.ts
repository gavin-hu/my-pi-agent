/**
 * The row grammar: a list row, a checkbox, a status chip, a key/value row, and
 * an empty state.
 *
 * A row is one line unless it declares `fold: "wrap"`, when it hangs its continuation lines under
 * the label column. Rows are built from the shared token roles and the shared selection marker, and
 * clipped or wrapped with `fit.ts` so they fit the width they were given. The point is that a list
 * row looks the same whether it is the extension screen, the job list, or the rewind timeline:
 *
 *   ❯ ◼ extensions  7 enabled
 *
 * Value-only: pure functions, theme passed in.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { selectionMarker } from "./cursor.ts";
import { BODY_INDENT, cells, clip, padTo, ROW_HOLD } from "./fit.ts";
import { GLYPHS, SEPARATORS } from "./glyphs.ts";
import { paint, type TuiRole } from "./tokens.ts";

/** One part of a row's trailing cell: its text, and the role that text is painted in. */
export interface CellPart {
	text: string;
	role: TuiRole;
}

/**
 * A row's trailing cell: one string painted in the cell's role, or parts that each keep
 * their own.
 *
 * Parts are how one cell states two things that are judged differently — a job's exit code
 * and the word saying nobody was told — without the second inheriting the first's ink. The
 * row paints them, so no part carries an escape sequence in or out.
 */
export type Cell = string | readonly CellPart[];

/**
 * How a row spends more than one line: `clip` keeps it to one with `…` (the default), and `wrap`
 * folds its label under the row's own label column rather than losing the tail of it.
 */
export type Fold = "clip" | "wrap";

/** One selectable list row. */

export interface ListRow {
	/** Draw the `❯` marker in the accent role. A blank marker column is reserved either way. */
	selected?: boolean;
	/**
	 * Reserve the `❯ ` marker column. Default true, so a column of rows stays
	 * aligned; a non-interactive row (a transcript result) sets false to drop the
	 * columns it can never use.
	 */
	marker?: boolean;
	/**
	 * A pre-themed cell between the marker and the glyph, e.g. a `checkbox`.
	 * Reserved by the caller (pass a blank when the row has none) so a column of
	 * rows stays aligned.
	 */
	leading?: string;
	/** A leading status or type glyph, painted in `glyphRole`. */
	glyph?: string;
	glyphRole?: TuiRole;
	/** The row's text. */
	label: string;
	labelRole?: TuiRole;
	/** Meta that closes the row: right-aligned, or beside the label when `align` is `inline`. */
	trailing?: Cell;
	/** The role a whole-string `trailing` is painted in; ignored for parts, which name their own. */
	trailingRole?: TuiRole;
	/**
	 * The columns this row's label keeps when the line cannot hold both cells. Default
	 * `ROW_HOLD`; `0` spends the label first, which is what a `pair` row asks by asking for
	 * `pair`, so nothing has to pass it there.
	 */
	hold?: number;
	/**
	 * Where the trailing cell sits. `end` (the default) pushes it to the right
	 * edge, which suits a column of counts. `inline` keeps it beside the label
	 * with a two-column gap, so a label and its value read as one pair on a wide
	 * terminal instead of sitting at opposite ends of the line.
	 */
	align?: "end" | "inline";
	/** Extra columns before the marker, for a nested row. */
	indent?: number;
	/**
	 * How the row spends the width it is given. Default `clip`: one line, the tail marked with `…`.
	 * `wrap` folds the label under its own label column, so a long label is read rather than lost —
	 * the height it costs is the row's own to declare, not the screen's to guess.
	 */
	fold?: Fold;
}

/**
 * The separator between two parts of one line: ` · `, in the rule's ink rather than the text's.
 *
 * A separator is structure, not words. Painted `faint` it competed with the facts it divides — the
 * footer's seven dots read as loudly as the costs and counts between them, and `faint` could not
 * mean "quiet text" while it was also punctuation. The rule ink is the correct weight for it: a
 * `--border`-weight mark measures 3.06:1 on the dark canvas and 3.04:1 on the light one, exactly
 * the floor a non-text mark owes, so nothing is drawn that a reader cannot see.
 *
 * One function rather than eleven call sites painting the same string: the ink is a decision, and a
 * decision stated once is the one a theme change cannot leave behind.
 */
export function separatorInk(theme: Theme): string {
	return paint(theme, "rule", SEPARATORS.item);
}

/**
 * Paint a trailing cell.
 *
 * A whole string takes `role`; parts each take theirs and are joined with the faint
 * punctuation role, so the dot between two verdicts is neither of them. An empty part is
 * dropped rather than painted, and an empty cell paints nothing — a role wrapped around no
 * text is an escape sequence a terminal would keep.
 */
export function paintCell(theme: Theme, cell: Cell | undefined, role: TuiRole = "meta"): string {
	if (cell === undefined) return "";
	if (typeof cell === "string") return cell === "" ? "" : paint(theme, role, cell);
	return cell
		.filter((part) => part.text !== "")
		.map((part) => paint(theme, part.role, part.text))
		.join(separatorInk(theme));
}

/**
 * One list row's painted parts, before they are placed on a line: the indent, marker, leading cell
 * and glyph as one prefix, the label, the trailing cell, and which alignment `cells` should use.
 *
 * Built once so the clipped form and the folded form cannot disagree about a column, a role, or
 * which edge the trailing meta takes — and the prefix is also the width a folded line hangs under.
 */
interface RowParts {
	/** The indent, marker, leading cell and glyph: the columns a folded line hangs under. */
	prefix: string;
	label: string;
	trailing: string;
	align: "pair" | "edges";
}

/** A row's painted parts, once, so the clipped form and the folded form cannot disagree. */
function rowParts(theme: Theme, row: ListRow): RowParts {
	const indent = " ".repeat(Math.max(0, Math.floor(row.indent ?? 0)));
	const marker = row.marker === false ? "" : selectionMarker(theme, row.selected === true);
	const leading = row.leading ? `${row.leading} ` : "";
	const glyph = row.glyph ? `${paint(theme, row.glyphRole ?? "info", row.glyph)} ` : "";
	return {
		prefix: `${indent}${marker}${leading}${glyph}`,
		label: paint(theme, row.labelRole ?? "label", row.label),
		trailing: paintCell(theme, row.trailing, row.trailingRole ?? "meta"),
		align: row.align === "inline" ? "pair" : "edges",
	};
}

/**
 * A row's lines, at a width: one for `clip`, several for `wrap`.
 *
 * A wrapped row blanks the marker, leading cell and glyph on its continuation lines rather than
 * repeating them, so a folded row reads as one entry and a column of rows stays aligned. Every line
 * is placed by `cells`, so the trailing cell keeps the one drop-and-clip policy instead of a second
 * one being written here.
 */
function writeRow(theme: Theme, width: number, row: ListRow, fold: Fold): string[] {
	const parts = rowParts(theme, row);
	const { prefix, label, align } = parts;
	const trailing = pricedTrailing(theme, row, parts, width);
	if (fold !== "wrap") return [cells([`${prefix}${label}`, trailing], width, { align })];
	const blank = " ".repeat(visibleWidth(prefix));
	const room = Math.max(1, width - visibleWidth(prefix));
	return wrapTextWithAnsi(label, room).map((text, at) =>
		at === 0 ? cells([`${prefix}${text}`, trailing], width, { align }) : cells([`${blank}${text}`], width, { align }),
	);
}

/**
 * The trailing cell, priced so the label keeps its floor when the line cannot hold both.
 *
 * `cells` gives the anchor its columns first, which is right for a value and wrong for a row: at 40
 * columns a job's verdict took half the line and left `bun run che…` where the command was. So the
 * row decides, and the answer is one law rather than a floor per call site — board kept the first
 * of those private, and `extensions/git/worktree/tools.ts` answered with `pair` — because a row is the
 * only place a label exists: the label keeps `hold` columns, never more than it has (so a short
 * label costs nothing), and the anchor yields as whole parts, its last one first, since a cut
 * between two facts reads as fewer facts while a cut inside one reads as damage. One part is never
 * spent: a row too narrow to divide keeps the first thing its cell says, because a floor that
 * emptied the anchor at 20 columns would trade one silence for another.
 *
 * A whole-string cell keeps `cells`' rule and is not priced here. A string is one fact, so there is
 * nothing to rank and nothing to drop, and the pack has already promised that a value at the end of
 * a line survives (`fit.test.ts`); a caller that wants its row's label to win past that offers
 * parts, which is also where it says which of them matter.
 *
 * A `pair` row is left alone: it spends the gap and then the label on purpose, so its caller has
 * already said which cell is the answer (`extensions/git/worktree/tools.ts`).
 */
function pricedTrailing(theme: Theme, row: ListRow, parts: RowParts, width: number): string {
	const cell = row.trailing;
	if (parts.align === "pair" || cell === undefined || typeof cell === "string") return parts.trailing;
	const role = row.trailingRole ?? "meta";
	const gap = 1;
	const prefixWidth = visibleWidth(parts.prefix);
	const labelWidth = visibleWidth(parts.label);
	const head = prefixWidth + labelWidth;
	if (head + gap + visibleWidth(parts.trailing) <= width) return parts.trailing;
	// The floor belongs to the label alone: the prefix is structural columns the label
	// can never spend, so counting them here shrank every indented row's floor.
	const room = Math.max(1, width - gap - prefixWidth - Math.min(labelWidth, row.hold ?? ROW_HOLD));
	const kept = [...cell];
	const budget = Math.max(room, visibleWidth(paintCell(theme, kept.slice(0, 1), role)));
	while (kept.length > 1 && visibleWidth(paintCell(theme, kept, role)) > budget) kept.pop();
	return paintCell(theme, kept, role);
}

/**
 * One list row: an optional indent, the selection marker, an optional glyph,
 * the label, and the trailing meta.
 *
 * The marker column is reserved by default, so selected and unselected rows
 * align; `marker: false` drops it for a non-interactive row. The trailing meta
 * is the anchor when the terminal is narrow (see `cells`),
 * so a value at the end of the row survives either way; `align` decides whether
 * it sits at the right edge or right after the label.
 *
 * This is the one-line form: a row that declares `fold: "wrap"` is read through {@link listRowLines},
 * which hands back the lines it takes and lets the screen pay for them.
 */
export function listRow(theme: Theme, width: number, row: ListRow): string {
	return writeRow(theme, width, row, "clip")[0] ?? "";
}

/**
 * A row's lines, honouring the row's own `fold`.
 *
 * This is what a screen that prices its body calls: a row that wraps costs the height it declares,
 * and one that clips costs one, so the frame's arithmetic never has to guess at a string's height.
 */
export function listRowLines(theme: Theme, width: number, row: ListRow): string[] {
	return writeRow(theme, width, row, row.fold ?? "clip");
}

/** A status row (a job): the marker, a status glyph, a label, and right-aligned meta. */
export interface StatusRow {
	selected?: boolean;
	/** Reserve the marker column. Default true. */
	marker?: boolean;
	glyph: string;
	glyphRole: TuiRole;
	label: string;
	/** Role for the label. Default `label`; a list accents its focused row. */
	labelRole?: TuiRole;
	trailing: Cell;
	/** Role for a whole-string trailing cell. Default `faint`; parts name their own. */
	trailingRole?: TuiRole;
	/** How the row spends its width. Default `clip`; a live list whose label may be long asks for `wrap`. */
	fold?: Fold;
}

/** One row of a live status list, as the kit's row grammar rather than a line yet. */
function statusRowOf(row: StatusRow): ListRow {
	return {
		selected: row.selected === true,
		marker: row.marker !== false,
		glyph: row.glyph,
		glyphRole: row.glyphRole,
		label: row.label,
		labelRole: row.labelRole,
		trailing: row.trailing,
		trailingRole: row.trailingRole ?? "faint",
		fold: row.fold,
	};
}

/** One row of a live status list, on the shared `listRow` grammar. */
export function statusRow(theme: Theme, width: number, row: StatusRow): string {
	return listRow(theme, width, statusRowOf(row));
}

/** One row of a live status list, honouring the row's own `fold`. */
export function statusRowLines(theme: Theme, width: number, row: StatusRow): string[] {
	return listRowLines(theme, width, statusRowOf(row));
}

/** The on/off checkbox glyph, in one role per state. */
export function checkbox(theme: Theme, on: boolean, roles: { on?: TuiRole; off?: TuiRole } = {}): string {
	return on ? paint(theme, roles.on ?? "ok", GLYPHS.boxOn) : paint(theme, roles.off ?? "faint", GLYPHS.boxOff);
}

/** A glyph and a short label in one color: the vocabulary of a status chip. */
export function chip(theme: Theme, glyph: string, label: string, role: TuiRole = "meta"): string {
	const head = paint(theme, role, glyph);
	return label ? `${head} ${paint(theme, role, label)}` : head;
}

/** A fixed-width label column followed by its value. */
export interface KeyValueRow {
	label: string;
	value: string;
	/** Columns the label column occupies. Default 12. */
	labelWidth?: number;
	labelRole?: TuiRole;
	valueRole?: TuiRole;
}

/**
 * One body-indented `label   value` row, the label padded to a fixed column.
 * The `BODY_INDENT` prefix matches `emptyState`, so a screen's body rows and its
 * empty state share one indent.
 */
export function keyValueRow(theme: Theme, width: number, row: KeyValueRow): string {
	const labelWidth = Math.max(1, Math.floor(row.labelWidth ?? 12));
	const label = paint(theme, row.labelRole ?? "meta", padTo(row.label, labelWidth));
	const value = paint(theme, row.valueRole ?? "label", row.value);
	// The value is the trailing cell: `cells` gives it its columns first, so a narrow
	// terminal loses the label column rather than the fact. The padded label carries its
	// own gap, so no extra space is spent between the columns.
	return cells([`${" ".repeat(BODY_INDENT)}${label}`, value], width, { align: "pair", gap: 0 });
}

/** A screen's empty state: what is missing, and the next action. */
export interface EmptyState {
	/** One line naming what is absent, e.g. `No notes yet.`. */
	label: string;
	/** An optional line naming the next action. */
	hint?: string;
}

/** The empty-state lines: a body-indented label, then its hint. */
export function emptyState(theme: Theme, width: number, state: EmptyState): string[] {
	const indent = " ".repeat(BODY_INDENT);
	const lines = [clip(`${indent}${paint(theme, "faint", state.label)}`, width)];
	if (state.hint) lines.push(clip(`${indent}${paint(theme, "faint", state.hint)}`, width));
	return lines;
}

/** A row a live list can order: it has a start time. */
export interface LiveRow {
	startedAt: number;
}

/**
 * Order a live list the way every screen in this package does: the active rows
 * first, then the most recently started.
 *
 * The two accessors keep each caller's vocabulary local — a job is active when
 * its status is `running` — while the ordering rule lives
 * once, so the screen and the transcript cannot drift apart.
 */
export function byRunningFirst<T extends LiveRow>(isRunning: (row: T) => boolean): (a: T, b: T) => number {
	const rank = (row: T): number => (isRunning(row) ? 0 : 1);
	return (a, b) => rank(a) - rank(b) || b.startedAt - a.startedAt;
}
