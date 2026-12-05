/**
 * The chrome around the panel's body: the header rule with the screen's
 * attention, the section tabs with their counts, a group heading, the hint row
 * that a transient notice replaces, and the frame all three sections share.
 *
 * Every section draws its body through {@link panelFrame}, so the three cannot
 * drift on spacing, roles, width arithmetic, or height: the body is padded to one
 * target measured across all three sections, which is what keeps the dock from
 * resizing when the tabs change.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { sanitizeLine } from "../../../../lib/kernel/core/text.ts";
import { frameCost, placeSections, type ViewportRowsSource, viewportRows } from "../../../../lib/surface/tui/frame.ts";
import { formatRange, type ListCursor } from "../../../../lib/surface/tui/cursor.ts";
import { BODY_INDENT, cells, clip } from "../../../../lib/surface/tui/fit.ts";
import { SEPARATORS } from "../../../../lib/surface/tui/glyphs.ts";
import { emptyState } from "../../../../lib/surface/tui/rows.ts";
import { titleRule } from "../../../../lib/surface/tui/rules.ts";
import { paint } from "../../../../lib/surface/tui/tokens.ts";
import { sectionLabel, type SummarySegment } from "../format.ts";
import type { PanelSection } from "../types.ts";
import { selectableRange, groupAt, type PanelEntry } from "./entries.ts";

/** The focused row's block: two lines, at every width. */
export const FACT_ROWS = 2;
/** Body rows that must survive before the fact block gives way. */
export const MIN_BODY_ROWS = 3;

/** The body indent, shared by the tabs and any row the frame draws itself. */
const INDENT = " ".repeat(BODY_INDENT);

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

/** The sections the row prints, in order. */
const TAB_SECTIONS = ["extensions", "skills", "settings"] as const;

/**
 * The tab row: every section with how many rows it holds, the active one accented
 * and the counts faint so the names read first.
 *
 * The row is one run of cells fitted by the kit's drop mode, so a narrow terminal
 * loses a whole section to `…` instead of clipping one in half — and there is no
 * second layout to keep in step with it, because nothing on this row is a click
 * target.
 */
export function tabsLine(
	theme: Theme,
	width: number,
	active: PanelSection,
	counts: Record<PanelSection, number>,
): string {
	const separator = paint(theme, "faint", SEPARATORS.item);
	const parts = TAB_SECTIONS.map((section, index) => {
		const name = paint(theme, section === active ? "accent" : "faint", sectionLabel(section));
		const count = paint(theme, "faint", ` ${counts[section]}`);
		return `${index === 0 ? INDENT : ""}${name}${count}`;
	});
	return cells(parts, Math.max(1, width), { align: "drop", separator, overflow: paint(theme, "faint", "…") });
}

/** One group heading: its label, and how many rows sit under it. */
export function groupLine(theme: Theme, width: number, entry: { label: string; count: number }): string {
	const label = paint(theme, "meta", sanitizeLine(entry.label));
	const count = entry.count > 0 ? paint(theme, "faint", ` (${entry.count})`) : "";
	return clip(`${INDENT}${label}${count}`, width);
}

/** The transient notice row: the last refusal or failure, until the next key. */
export function noticeLine(theme: Theme, width: number, notice: string): string {
	return clip(`${INDENT}${paint(theme, "meta", sanitizeLine(notice))}`, width);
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
	/** The focused row's two lines. */
	facts: readonly string[];
	hint: string;
	/** The line a section shows in place of its body when it has no entries. */
	emptyLabel?: string;
	/**
	 * The tallest section's row count. The body is padded to it (bounded by the
	 * viewport), so every section draws the same height.
	 */
	tallest: number;
	draw: (entry: PanelEntry, index: number) => string | undefined;
}

/** The frame every section draws, and the body rows it left. */
export interface PanelFrameResult {
	lines: string[];
	/** Body rows drawn, so a caller can map a click to a row. */
	bodyRows: number;
}

/**
 * The frame every section draws: the cursor window, the padded body, the range row
 * when the list scrolls, the focused row's two facts, and the chrome around them.
 *
 * The height comes from one place, the kit's `frameCost`, and so does the row order,
 * `placeSections`. On a terminal too short to keep three body rows the fact block is
 * the first thing to give way, because the list is what the screen is for.
 */
export function panelFrame(input: PanelFrameInput): PanelFrameResult {
	const { theme, viewportRows: source, cursor, width, entries } = input;
	const fallback = Math.max(MIN_BODY_ROWS, input.tallest);
	const budgetFor = (facts: number): number =>
		viewportRows(source, { chrome: frameCost({ summary: true, detail: facts }), fallback });

	let facts = input.facts.slice(0, FACT_ROWS);
	if (facts.length > 0 && budgetFor(facts.length) < MIN_BODY_ROWS) facts = [];

	const target = Math.max(1, Math.min(budgetFor(facts.length), Math.max(1, input.tallest)));
	const scrolling = entries.length > target;
	cursor.visible = Math.max(1, target - (scrolling ? 1 : 0));
	cursor.sync(entries.length);
	const { start, end } = cursor.window(entries.length);

	const body: string[] = [];
	if (entries.length === 0 && input.emptyLabel !== undefined) {
		body.push(...emptyState(theme, width, { label: input.emptyLabel }));
	}
	for (let index = start; index < end; index += 1) {
		const line = input.draw(entries[index], index);
		if (line !== undefined) body.push(line);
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
	while (body.length < target) body.push("");

	const lines = placeSections({
		theme,
		width,
		header: input.header,
		summary: input.tabs,
		body,
		detail: facts,
		hint: input.hint,
	});
	return { lines, bodyRows: target };
}
