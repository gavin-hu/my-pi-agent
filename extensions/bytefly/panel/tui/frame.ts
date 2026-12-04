/**
 * The chrome around the panel's body: the header rule with the screen's
 * attention, the section tabs with their counts and the write scope, a group
 * heading, the hint row that a transient notice replaces, and the frame all three
 * sections share.
 *
 * Every section draws its body through {@link panelFrame}, so the three cannot
 * drift on spacing, roles, width arithmetic, or height: the body is padded to one
 * target measured across all three sections, which is what keeps the dock from
 * resizing when the tabs change.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { sanitizeLine } from "../../../../lib/core/text.ts";
import {
	detailBlockRows,
	placeSections,
	screenHint,
	type ScreenHint,
	type ViewportRowsSource,
} from "../../../../lib/tui/frame.ts";
import { formatRange, type ListCursor } from "../../../../lib/tui/cursor.ts";
import { BODY_INDENT, cells, clip, padTo } from "../../../../lib/tui/fit.ts";
import { SEPARATORS } from "../../../../lib/tui/glyphs.ts";
import { emptyState } from "../../../../lib/tui/rows.ts";
import { titleRule } from "../../../../lib/tui/rules.ts";
import { paint, type TuiRole } from "../../../../lib/tui/tokens.ts";
import type { PendingWrite } from "../../picker/pending.ts";
import { pendingTransition } from "../../picker/pending.ts";
import { sectionLabel, type SummarySegment } from "../format.ts";
import type { PanelSection } from "../types.ts";
import { selectableRange, groupAt, type PanelEntry } from "./entries.ts";
import { composeRows } from "./panes.ts";

/** Body rows when the terminal height is unknown. */
export const SCREEN_DEFAULT_ROWS = 16;
/** Fixed rows around the body: header, tabs, blank, blank, hint, closing rule. */
export const FRAME_ROWS = 6;
/** Detail rows reserved for the focused row in the single-column layout. */
export const DETAIL_ROWS = 3;
/** Body rows that must survive before the bottom pane collapses to nothing. */
export const MIN_BODY_ROWS = 3;
/** Detail rows when the terminal height is unknown and the focused row is expanded. */
export const EXPANDED_DETAIL_FALLBACK = 8;
/** Fixed body offset in the frame: header, tabs, blank line. */
export const BODY_START = 3;

/** The body indent, shared by the note and any focused-row block. */
export const INDENT = " ".repeat(BODY_INDENT);

/**
 * The header rule: the screen's name first, the attention it found at the right
 * edge. The right side is dropped whole on a narrow terminal rather than clipped
 * into half a word; the tabs below carry the same facts.
 */
export function headerLine(theme: Theme, width: number, title: string, right: readonly SummarySegment[]): string {
	const w = Math.max(1, width);
	const separator = paint(theme, "faint", SEPARATORS.item);
	const text = right.map((segment) => paint(theme, segment.color, segment.text)).join(separator);
	const rightWidth = visibleWidth(text);
	if (text === "" || rightWidth + title.length + 4 > w) return titleRule(theme, w, title);
	return `${titleRule(theme, w - rightWidth - 1, title)} ${text}`;
}

/**
 * The tab row: every section with how many rows it holds, then any filter chips,
 * and, at the right edge, the scope a change is written to — printed as the state it
 * is (`scope: Project`) rather than as a verb phrase whose subject is the row. The
 * active tab takes the accent; the counts stay faint so the names read first.
 *
 * The row is laid out once, in plain columns, by {@link tabLayout}; `tabsLine` paints
 * that layout and {@link tabRanges} reports its boxes, so a click cannot land where a
 * name is not. Measuring the plain text is also what keeps a themed role out of the
 * arithmetic: a role is not a column.
 */
export function tabsLine(
	theme: Theme,
	width: number,
	active: PanelSection,
	counts: Record<PanelSection, number>,
	options: TabOptions = {},
): string {
	const layout = tabLayout(width, active, counts, options);
	const separator = paint(theme, "faint", SEPARATORS.item);
	let line = "";
	for (const [index, cell] of layout.cells.entries()) {
		if (index > 0) line += separator;
		line += paintSegments(theme, cell);
	}
	if (layout.overflow !== undefined) {
		line += `${layout.overflow.punctuated ? separator : ""}${paintSegments(theme, layout.overflow)}`;
	}
	if (layout.scope !== undefined) line = padTo(line, layout.scope.start) + paintSegments(theme, layout.scope);
	return clip(line, width);
}

/** What a cell of the tab row does when it is clicked. */
export type TabVerb = { kind: "tab"; section: PanelSection } | { kind: "scope" };

/** One run of text in one role: a tab's name and its count take two. */
export interface TabSegment {
	text: string;
	role: TuiRole;
}

/** One drawn cell of the tab row, in plain columns from the row's left edge. */
export interface TabCell {
	segments: readonly TabSegment[];
	/** The cell's first column, and the one after its last. */
	start: number;
	end: number;
	/** What a click on it does; a chip carries no verb. */
	verb?: TabVerb;
}

/** The tab row as data: the cells that fit, the mark for one that did not, and the scope. */
export interface TabLayout {
	cells: readonly TabCell[];
	/** The `…` that marks a dropped cell, and whether its separator was spent. */
	overflow?: TabCell & { punctuated: boolean };
	scope?: TabCell;
}

/** The options the row is drawn and hit-tested with. */
export interface TabOptions {
	chips?: readonly SummarySegment[];
	/** The write scope, printed as `scope: <name>` at the right edge. */
	scope?: string;
}

/** The boxes a click can land in: one per tab, and the scope chip when it was kept. */
export interface TabRanges {
	tabs: { section: PanelSection; start: number; end: number }[];
	scope?: { start: number; end: number };
}

/** The sections the row prints, in order. */
const TAB_SECTIONS = ["extensions", "skills", "settings"] as const;

/** Paint one cell's segments in their roles. */
function paintSegments(theme: Theme, cell: { segments: readonly TabSegment[] }): string {
	return cell.segments.map((segment) => paint(theme, segment.role, segment.text)).join("");
}

/**
 * Lay the tab row out in plain columns.
 *
 * One cell per section and per chip, so a narrow row drops a whole name rather than
 * clipping one in half; the scope keeps its edge while every section still fits beside
 * it, which is what makes it give way after the chips and before a section name. The
 * drop mirrors `cells(..., { align: "drop" })` exactly — the first cell always stays,
 * the mark is reserved before the prefix is fitted, and its separator is spent only
 * when it costs no cell — because this row was drawn that way and a hit box has to
 * describe what is on screen.
 */
export function tabLayout(
	width: number,
	active: PanelSection,
	counts: Record<PanelSection, number>,
	options: TabOptions = {},
): TabLayout {
	const gap = visibleWidth(SEPARATORS.item);
	const scopeText = options.scope === undefined ? undefined : `scope: ${options.scope}`;
	const run: { segments: TabSegment[]; verb?: TabVerb }[] = TAB_SECTIONS.map((section) => ({
		segments: [
			// The two-column lead is its own run, so the accent starts at the name a reader sees.
			...(section === TAB_SECTIONS[0] ? [{ text: INDENT, role: "faint" as const }] : []),
			{ text: sectionLabel(section), role: section === active ? "accent" : "faint" },
			{ text: ` ${counts[section]}`, role: "faint" },
		],
		verb: { kind: "tab", section },
	}));
	for (const chip of options.chips ?? []) run.push({ segments: [{ text: chip.text, role: chip.color }] });

	const plainWidth = (cell: { segments: readonly TabSegment[] }): number =>
		visibleWidth(cell.segments.map((s) => s.text).join(""));
	const joined = (count: number): number => {
		let total = 0;
		for (let index = 0; index < count; index += 1) total += plainWidth(run[index] ?? { segments: [] });
		return total + gap * Math.max(0, count - 1);
	};
	const bareTabs = joined(TAB_SECTIONS.length);
	const budget = Math.max(1, scopeText === undefined ? width : width - scopeText.length - 1);
	const keepScope = scopeText !== undefined && budget >= bareTabs;
	const room = keepScope ? budget : Math.max(1, width);

	// `cells`' drop mode: the prefix that fits beside the mark, then the prefix that fits
	// once the mark's separator is spent — the first cell is kept whatever happens.
	const keep = (available: number): number => {
		let count = 1;
		while (count < run.length && joined(count + 1) <= available) count += 1;
		return count;
	};
	const mark = 1;
	const tight = keep(room - mark);
	const dropped = tight < run.length;
	const spaced = dropped ? keep(room - mark - gap) : tight;
	const punctuated = dropped && spaced === tight;
	const kept = dropped ? (punctuated ? spaced : tight) : run.length;

	const cells: TabCell[] = [];
	let column = 0;
	for (let index = 0; index < kept; index += 1) {
		const cell = run[index];
		if (cell === undefined) break;
		const widthOf = plainWidth(cell);
		cells.push({
			segments: cell.segments,
			start: column,
			end: column + widthOf,
			...(cell.verb ? { verb: cell.verb } : {}),
		});
		column += widthOf + gap;
	}

	const layout: TabLayout = { cells };
	if (dropped) {
		const markStart = column - gap + (punctuated ? gap : 0);
		layout.overflow = {
			segments: [{ text: "…", role: "faint" }],
			start: markStart,
			end: markStart + mark,
			punctuated,
		};
	}
	if (keepScope && scopeText !== undefined) {
		const start = Math.max(0, width - scopeText.length);
		layout.scope = {
			segments: [{ text: scopeText, role: "meta" }],
			start,
			end: start + scopeText.length,
			verb: { kind: "scope" },
		};
	}
	return layout;
}

/** The boxes the drawn tab row puts its names in, for a hit test to read. */
export function tabRanges(width: number, counts: Record<PanelSection, number>, options: TabOptions = {}): TabRanges {
	const layout = tabLayout(width, "extensions", counts, options);
	const ranges: TabRanges = {
		tabs: layout.cells.flatMap((cell) =>
			cell.verb?.kind === "tab" ? [{ section: cell.verb.section, start: cell.start, end: cell.end }] : [],
		),
	};
	if (layout.scope !== undefined) ranges.scope = { start: layout.scope.start, end: layout.scope.end };
	return ranges;
}

/** One section's counts as whole segments, so a narrow screen drops a count and marks it. */
export function countsLine(theme: Theme, width: number, segments: readonly SummarySegment[]): string {
	const separator = paint(theme, "faint", SEPARATORS.item);
	const styled = segments.map((segment) => paint(theme, segment.color, segment.text));
	return cells(styled, Math.max(1, width - 2), { align: "drop", separator, overflow: paint(theme, "faint", "…") });
}

/** One group heading: its label, and how many rows sit under it. */
export function groupLine(theme: Theme, width: number, entry: { label: string; count: number }): string {
	const label = paint(theme, "meta", sanitizeLine(entry.label));
	const count = entry.count > 0 ? paint(theme, "faint", ` (${entry.count})`) : "";
	return clip(`  ${label}${count}`, width);
}

/**
 * The key-hint row, or a section's notice that replaces it.
 *
 * The last hint is reserved: it is the way to the block that names every key, so a
 * narrow frame drops the middles rather than the key that explains what it dropped.
 * Every other hint gives way whole, from the right, as the width runs out.
 */
export function hintLine(theme: Theme, width: number, hints: ScreenHint[]): string {
	const tail = hints.at(-1);
	if (tail === undefined) return screenHint(theme, width, hints);
	const target = Math.max(1, width);
	const tailText = screenHint(theme, target, [tail], 0);
	const separator = paint(theme, "faint", SEPARATORS.item);
	// The rest is rendered into what is left of the row after the tail and its separator,
	// so the two together cannot overrun the width they were given.
	const room = Math.max(1, target - visibleWidth(tailText) - visibleWidth(separator));
	const rest = screenHint(theme, room, hints.slice(0, -1));
	if (rest.trim() === "") return tailText;
	return `${rest}${separator}${tailText}`;
}

/** The transient notice row, clipped and painted like the hint it replaces. */
export function noticeLine(theme: Theme, width: number, notice: string): string {
	return clip(`${INDENT}${paint(theme, "meta", sanitizeLine(notice))}`, width);
}

/**
 * The focused row's pending line, shared by every focused-row block: what the write
 * changed, said as a transition, so the row on screen and the change waiting to be
 * applied are one fact.
 */
export function savedLine(theme: Theme, width: number, pending: PendingWrite | undefined): string[] {
	if (pending === undefined) return [];
	return [clip(`${INDENT}${paint(theme, "warn", pendingTransition(pending))}`, width)];
}

/** Terminal rows, or `undefined` when the height is unknown. */
export function totalRows(source: ViewportRowsSource | undefined): number | undefined {
	const rows = typeof source === "function" ? source() : source;
	return rows !== undefined && Number.isFinite(rows) && rows > 0 ? rows : undefined;
}

/**
 * The rows the bottom pane gets in the single-column layout: the fixed pane, or
 * the free height when expanded. Zero when there is no free row for a pane at all,
 * so a short terminal keeps its body.
 */
export function detailRows(expanded: boolean, viewportRows: ViewportRowsSource | undefined): number {
	const total = totalRows(viewportRows);
	if (total === undefined) return expanded ? EXPANDED_DETAIL_FALLBACK : DETAIL_ROWS;
	const available = total - FRAME_ROWS - MIN_BODY_ROWS - 1;
	if (available < 1) return 0;
	return expanded ? available : Math.min(DETAIL_ROWS, available);
}

/** What {@link panelFrame} draws: the window, the body, and the chrome around it. */
export interface PanelFrameInput {
	theme: Theme;
	viewportRows: ViewportRowsSource | undefined;
	cursor: ListCursor;
	width: number;
	header: string;
	tabs: string;
	entries: readonly PanelEntry[];
	note?: string;
	/** The focused row's block, drawn under the list below the pane breakpoint. */
	detail: string[];
	/**
	 * A full-width block that takes the list's place: drawn at the frame's own width,
	 * without a cursor window, a range row or a side pane. The key table is the case —
	 * a block that names every key has to be readable at the width it gets, and the fact
	 * pane's 42–56 columns clip every sentence it holds.
	 */
	block?: readonly string[];
	hint: string;
	/** The line a section shows in place of its body when it has no entries. */
	emptyLabel?: string;
	/**
	 * The tallest section's row count. The body is padded to it (bounded by the
	 * viewport), so every section draws the same height.
	 */
	tallest: number;
	/** The side pane's rows, in the wide layout only. */
	side?: (rows: number) => string[];
	draw: (entry: PanelEntry, index: number) => string | undefined;
}

/** The frame both sections share, and the state the caller has to remember. */
export interface PanelFrameResult {
	lines: string[];
	/** Whether the project note survived the row budget, for the click mapping. */
	noteShown: boolean;
	/** Body rows drawn, so a caller can map a click to a row. */
	bodyRows: number;
}

/**
 * The frame every section draws: the cursor window, the padded body, the range
 * row when the list scrolls, the optional rows that give way on a short terminal,
 * and the chrome around them.
 *
 * The height comes from one place. With a side pane the body is the whole free
 * height, capped by the tallest section; without one the bottom pane is paid for
 * first and the body gets what is left. Either way `target` is the same for all
 * three sections at a given terminal size. A `block` takes the whole body at the
 * frame's width, so the height arithmetic still comes from this one place.
 */
export function panelFrame(input: PanelFrameInput): PanelFrameResult {
	const { theme, viewportRows, cursor, width, entries, note, hint } = input;
	const total = totalRows(viewportRows);
	const wide = input.side !== undefined;

	// Costs that a short terminal can shed, in the order they go: the bottom pane
	// first (its facts move nowhere, but the list matters more), then the note.
	let detail = wide ? [] : input.detail;
	let noteShown = note !== undefined;
	const budgetFor = (): number => {
		if (total === undefined) return Math.max(MIN_BODY_ROWS, input.tallest);
		return total - FRAME_ROWS - detailBlockRows(wide ? 0 : detail.length) - (noteShown ? 1 : 0);
	};
	if (budgetFor() < MIN_BODY_ROWS && !wide) detail = [];
	if (budgetFor() < MIN_BODY_ROWS && noteShown) noteShown = false;

	const target = Math.max(1, Math.min(budgetFor(), Math.max(1, input.tallest)));
	const capacity = Math.max(1, target - (noteShown && note !== undefined ? 1 : 0));
	const scrolling = entries.length > capacity;
	cursor.visible = Math.max(1, capacity - (scrolling ? 1 : 0));
	cursor.sync(entries.length);
	const { start, end } = cursor.window(entries.length);

	const body: string[] = [];
	// Which body line the focus is on, for the divider accent: a note row above the list is
	// counted here rather than guessed at by the caller.
	let focusedBody: number | undefined;
	if (input.block !== undefined) {
		body.push(...input.block.slice(0, target));
	} else {
		if (note !== undefined && noteShown) body.push(note);
		if (entries.length === 0 && input.emptyLabel !== undefined) {
			body.push(...emptyState(theme, width, { label: input.emptyLabel }));
		}
		for (let index = start; index < end; index += 1) {
			const line = input.draw(entries[index], index);
			if (line !== undefined) {
				// The body line the focus landed on, so the divider beside it can join it to its facts.
				if (index === cursor.selected) focusedBody = body.length;
				body.push(line);
			}
		}
		if (scrolling) {
			// A scrolled window starts at a row, so the heading above it is off screen: the range
			// row names the group its first visible row belongs to instead.
			const group = groupAt(entries, start);
			body.push(
				formatRange(theme, width, {
					...selectableRange(entries, { start, end }),
					...(group === undefined ? {} : { label: group, separator: SEPARATORS.item }),
				}),
			);
		}
	}
	while (body.length < target) body.push("");

	const side = input.side === undefined ? undefined : input.side(target);
	const lines = placeSections({
		theme,
		width,
		header: input.header,
		summary: input.tabs,
		body: side === undefined ? body : composeRows(theme, width, body, side, focusedBody),
		detail: detail.length > 0 ? detail : undefined,
		hint,
	});
	return { lines, noteShown, bodyRows: target };
}
