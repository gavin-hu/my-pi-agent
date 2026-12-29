/**
 * The kit's entry: a screen a surface describes, and the one walk that prices and draws it.
 *
 * Pi's TUI owns the tree, the frame loop, input routing and the width a component is rendered at.
 * What it does not supply is how many rows a screen's body gets, and this module is that answer:
 * `placeScreen` prices a body by the lines it declares and draws the chrome around it in the order
 * every docked screen draws it, so a surface hands over data and never a width, an ink or a count.
 * `screenComponent` is the Pi `Component` a surface mounts, a thin adapter over the same walk.
 *
 * A `Screen` is a value: no theme, no width, no escape code, rebuilt per frame from live state. That
 * is what makes a width-dependent fact free — nothing is built once at open, so nothing has to be
 * re-wrapped when the terminal changes. The walk is O(the window drawn), not O(the list held), so a
 * screen needs no memo until it has one that misses.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import {
	frameCost,
	headerLine,
	placeSections,
	type ScreenHint,
	screenHint,
	summaryRow,
	type ViewportRowsSource,
	viewportRows,
} from "./frame.ts";
import { asLines } from "./fit.ts";
import { emptyState, type EmptyState } from "./rows.ts";
import { type TabPlace, tabRow } from "./strip.ts";

/** The body rows a screen shows when the terminal height is unknown, unless it says otherwise. */
export const DEFAULT_BODY_ROWS = 14;

/** The fewest body rows a screen keeps before the frame sheds anything of its own. */
const MIN_BODY_ROWS = 3;

/**
 * Rows a surface draws itself, priced by the kit.
 *
 * The surface keeps its own vocabulary — a job's status glyph, a promise's mark, a pane's own
 * indent — and the kit keeps the height: `line` answers with one line or several, so a row that
 * declares more than one is paid for rather than clipped, and no row is drawn twice to measure it.
 * A pane is this same shape over its lines: the row is a line, and `line` is what indents it.
 */
export interface DrawnRows<Row> {
	readonly rows: readonly Row[];
	line: (row: Row, width: number, selected: boolean) => string | readonly string[];
}

/** A screen's body: the rows it shows, and the words for the case where it has none. */
export interface DrawnBody<Row> extends DrawnRows<Row> {
	/** The entry drawn as selected, as an index into `rows`. */
	selected?: number;
	/** The first entry the screen wants shown; the walk clamps it into the window. */
	from?: number;
	/** What the body says when it holds nothing: a label, the door its rows come from, or `false` for nothing. */
	empty: string | EmptyState | false;
	/**
	 * Rows the body keeps even when it holds fewer, so a place's frame does not resize on `Tab`.
	 *
	 * The panel is the screen that needs this: its three places are one list at three heights, and a
	 * dock that shrinks under the reader when they switch is a screen that looks like it is moving.
	 * The walk pads to the number it can afford — a terminal too short for it wins, and the frame sheds
	 * its detail block first.
	 */
	minRows?: number;
}

/** The key-hint row: the hints to fit, or a line the screen already built (a field, a prompt). */
export type ScreenFooter = readonly ScreenHint[] | string;

/** What a surface describes: no width, no theme, no escape code. */
export interface Screen<Row, Lead = Row> {
	/** The opening rule's title. */
	title: string;
	/** A judgement about the whole store, at the title rule's right edge, dropped whole when narrow. */
	attention?: readonly ScreenHint[];
	/** The places the screen offers, drawn as the strip under the title rule. */
	strip?: { places: readonly TabPlace<string>[]; active: string };
	/** A summary of the screen's own cells, drawn when it offers no strip. */
	summary?: readonly string[];
	/** A prebuilt summary line, for a surface whose summary is already a string; replaces `summary`. */
	summaryLine?: string;
	/** Draw the blank under the summary. Default true; the ladder sheds it before the summary. */
	summaryBlank?: boolean;
	/** Rows the screen places itself under the chrome: a gauge, a budget line, a fact block. */
	lead?: DrawnRows<Lead>;
	/** The body. */
	body: DrawnBody<Row>;
	/**
	 * The range row under the body, when the screen wants to say what it is hiding. A function is
	 * asked after the body is priced, so it can speak about the window the reader actually got.
	 */
	range?: string | ((from: number, shown: number) => string | undefined);
	/** The detail block under the body: already-written lines, one per block row. */
	detail?: readonly string[];
	/** Draw the blank above the detail block. Default true. */
	detailBlank?: boolean;
	/** The key-hint row. */
	hint: ScreenFooter;
	/** The body rows a screen shows when the terminal height is unknown. Default 14. */
	fallback?: number;
}

/** A placed screen: its lines, what the body showed, and the index it showed from. */
export interface PlacedScreen {
	lines: string[];
	/** Rows drawn from the body. */
	shown: number;
	/** The rows the body had room for: what a following window may fill. */
	room: number;
	/** The index the body was drawn from. */
	from: number;
}

interface BodyWindow {
	lines: string[];
	shown: number;
	from: number;
	/** The budget the window was priced against. */
	room: number;
}

/**
 * The window a body shows: entries from `from`, taken whole, until the budget runs out.
 *
 * A row is drawn whole or not at all — a half-drawn entry reads as two entries — so the walk stops
 * one row before the budget rather than clipping it.
 */
function windowBody<Row>(
	body: DrawnRows<Row> & { readonly selected?: number },
	width: number,
	from: number,
	budget: number,
): BodyWindow {
	const lines: string[] = [];
	let drawn = 0;
	for (let at = from; at < body.rows.length; at++) {
		const row = body.rows[at];
		if (row === undefined) break;
		const written = asLines(body.line(row, width, at === body.selected));
		if (lines.length + written.length > budget) break;
		lines.push(...written);
		drawn++;
	}
	return { lines, shown: drawn, from, room: budget };
}

/** The body's window from the first entry the screen asked for, clamped into what it holds. */
function placeBody<Row>(body: DrawnBody<Row>, width: number, budget: number): BodyWindow {
	const from = Math.min(Math.max(0, Math.floor(body.from ?? 0)), body.rows.length);
	if (from >= body.rows.length) return { lines: [], shown: 0, from, room: budget };
	return windowBody(body, width, from, budget);
}

/**
 * One screen, priced and drawn.
 *
 * The sections are the ones every docked screen has, in the order the frame owns: the title rule with
 * the screen's attention run, its strip or summary, the lead rows it places, the body, the range line,
 * the detail block after its own blank, and the footer. Nothing here counts a row it did not draw: the
 * body's budget comes from the frame's cost, and its height comes from the rows themselves.
 */
export function placeScreen<Row, Lead = Row>(
	screen: Screen<Row, Lead>,
	at: { theme: Theme; width: number; height?: ViewportRowsSource },
): PlacedScreen {
	const w = Math.max(1, at.width);
	const fallback = screen.fallback ?? DEFAULT_BODY_ROWS;
	const strip = screen.strip ? tabRow(at.theme, w, screen.strip.places, screen.strip.active) : undefined;
	const summary = strip ?? screen.summaryLine ?? (screen.summary ? summaryRow(at.theme, screen.summary, w) : undefined);
	const lead = screen.lead ? windowBody(screen.lead, w, 0, Number.POSITIVE_INFINITY).lines : [];
	const price = (detail: readonly string[], summaryBlank: boolean): number =>
		frameCost({
			summary: summary !== undefined,
			summaryBlank,
			lead: lead.length,
			detail: detail.length,
			detailBlank: screen.detailBlank,
		});
	// The ladder, in one order for every screen: the detail block goes first, then the summary's blank,
	// then the range row. The hint row and the closing rule are never shed — they are the dock's bottom
	// edge, and a screen that loses them is a screen whose keys a reader cannot find.
	const measured =
		at.height === undefined ? Number.POSITIVE_INFINITY : (viewportRows(at.height, { chrome: 0, fallback }) ?? 0);
	// The range row is reserved in both checks, because it is what a scrolled list owes a reader and
	// the ladder sheds it only when the body would starve without it.
	const reserve = screen.range === undefined ? 0 : 1;
	let detail = screen.detail ?? [];
	let summaryBlank = screen.summaryBlank ?? true;
	if (measured - price(detail, summaryBlank) - reserve < MIN_BODY_ROWS) {
		detail = [];
		if (measured - price(detail, summaryBlank) - reserve < MIN_BODY_ROWS) summaryBlank = false;
	}
	const cost = price(detail, summaryBlank);

	// Reserve the range row once, price the body against that budget, and ask the callback once on
	// the window it got. Its answer is stable for that window; if it answers nothing, hand the reserved
	// row back to the body rather than leaving a hole where the range would have been.
	const rangeWanted = screen.range !== undefined && measured - cost - 1 >= MIN_BODY_ROWS;
	let rangeCost = rangeWanted ? 1 : 0;
	let body = placeBody(screen.body, w, viewportRows(at.height, { chrome: cost + rangeCost, fallback }));
	let range = rangeWanted
		? typeof screen.range === "function"
			? screen.range(body.from, body.shown)
			: screen.range
		: undefined;
	if (range === undefined && rangeCost === 1) {
		rangeCost = 0;
		body = placeBody(screen.body, w, viewportRows(at.height, { chrome: cost, fallback }));
	}

	const bodyLines =
		screen.body.rows.length === 0
			? screen.body.empty === false
				? []
				: emptyState(
						at.theme,
						w,
						typeof screen.body.empty === "string" ? { label: screen.body.empty } : screen.body.empty,
					)
			: body.lines;
	// A body that keeps a height of its own is padded, never shrunk: the budget has already won.
	const floor = Math.min(screen.body.minRows ?? 0, body.room);
	const padded =
		bodyLines.length < floor
			? [...bodyLines, ...Array.from({ length: floor - bodyLines.length }, () => "")]
			: bodyLines;
	const lines = placeSections({
		theme: at.theme,
		width: w,
		header: headerLine(at.theme, w, screen.title, screen.attention ?? []),
		summary,
		summaryBlank,
		lead,
		body: padded,
		range,
		detail: detail.length > 0 ? detail : undefined,
		detailBlank: screen.detailBlank,
		hint: typeof screen.hint === "string" ? screen.hint : screenHint(at.theme, w, screen.hint),
	});
	return { lines, shown: body.shown, room: body.room, from: body.from };
}

/** A mountable screen: the component a surface hands Pi, and what the last render showed. */
export interface MountedScreen extends Component {
	/** The placement of the last render, so a screen can move its cursor to what was drawn. */
	readonly placed: PlacedScreen | undefined;
}

/**
 * A `Screen` mounted as a Pi component.
 *
 * The screen is a getter, not a value: Pi renders the whole tree every frame, so the component asks
 * for the screen at the moment it draws, and the surface rebuilds it from live state. A mount that
 * outlives a theme change is a new mount — the theme is fixed here, as it is for every component in
 * the kit that holds a painted line.
 */
export function screenComponent<Row>(
	screen: () => Screen<Row>,
	at: { theme: Theme; height?: ViewportRowsSource },
): MountedScreen {
	let placed: PlacedScreen | undefined;
	return {
		render(width: number): string[] {
			placed = placeScreen(screen(), { theme: at.theme, width, height: at.height });
			return placed.lines;
		},
		invalidate(): void {
			placed = undefined;
		},
		get placed(): PlacedScreen | undefined {
			return placed;
		},
	};
}
