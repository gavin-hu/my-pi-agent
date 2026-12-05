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
	type TabPlace,
	tabRow,
	type ViewportRowsSource,
	viewportRows,
} from "./frame.ts";
import { emptyState } from "./rows.ts";

/** The body rows a screen shows when the terminal height is unknown, unless it says otherwise. */
export const DEFAULT_BODY_ROWS = 14;

/**
 * Rows a surface draws itself, priced by the kit.
 *
 * The surface keeps its own vocabulary — a job's status glyph, a plan's promise mark — and the kit
 * keeps the height: `line` answers with one line or several, so a row that declares more than one
 * line is paid for rather than clipped, and a row is never drawn twice to measure it.
 */
export interface DrawnRows<Row> {
	readonly rows: readonly Row[];
	line: (row: Row, width: number, selected: boolean) => string | readonly string[];
}

/**
 * A screen's body: rows the surface draws, or lines somebody else already folded.
 *
 * A list is drawn rows — the surface decides what one entry says, the kit prices it. A pane is lines
 * — a log or a tail holds text it did not build, so its height is its line count.
 */
export type ScreenBody<Row> =
	| ({
			kind: "drawn";
			/** The row drawn as selected, as an index into `rows`. */
			selected?: number;
			/** The first row the screen wants shown; the walk clamps it into the window. */
			from?: number;
			/** What the body says when it holds no row. */
			empty: string;
	  } & DrawnRows<Row>)
	| {
			kind: "lines";
			readonly lines: readonly string[];
			/** The first line the screen wants shown; the walk clamps it into the window. */
			from?: number;
			/** What the body says when it holds no line. */
			empty: string;
	  };

/** What a surface describes: no width, no theme, no escape code. */
export interface Screen<Row> {
	/** The opening rule's title. */
	title: string;
	/** A judgement about the whole store, at the title rule's right edge, dropped whole when narrow. */
	attention?: readonly ScreenHint[];
	/** The places the screen offers, drawn as the strip under the title rule. */
	strip?: { places: readonly TabPlace<string>[]; active: string };
	/** A summary of the screen's own cells, drawn when it offers no strip. */
	summary?: readonly string[];
	/** Rows the screen places itself under the chrome: a gauge, a budget line, a fact block. */
	lead?: DrawnRows<Row>;
	/** The body. */
	body: ScreenBody<Row>;
	/** The range line under the body when it scrolls — the screen's own words about its window. */
	range?: string;
	/** The detail block under the body: already-written lines, one per block row. */
	detail?: readonly string[];
	/** Draw the blank above the detail block. Default true. */
	detailBlank?: boolean;
	/** The key-hint row. */
	hint: readonly ScreenHint[];
	/** The body rows a screen shows when the terminal height is unknown. Default 14. */
	fallback?: number;
}

/** A placed screen: its lines, what the body showed, and the index it showed from. */
export interface PlacedScreen {
	lines: string[];
	/** Rows drawn from a `drawn` body, or lines drawn from a `lines` body. */
	shown: number;
	/** The index the body was drawn from. */
	from: number;
}

interface BodyWindow {
	lines: string[];
	shown: number;
	from: number;
}

/** A row renderer's answer, as lines: one for a row that clips, several for one that folds. */
function linesOf(drawn: string | readonly string[]): readonly string[] {
	return typeof drawn === "string" ? [drawn] : drawn;
}

/**
 * The window a drawn body shows: entries from `from`, taken whole, until the budget runs out.
 *
 * A row is drawn whole or not at all — a half-drawn entry reads as two entries — so the walk stops
 * one row before the budget rather than clipping it.
 */
function fitDrawn<Row>(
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
		const written = linesOf(body.line(row, width, at === body.selected));
		if (lines.length + written.length > budget) break;
		lines.push(...written);
		drawn++;
	}
	return { lines, shown: drawn, from };
}

/** The body's window: as many rows or lines as the frame leaves, from the first one asked for. */
function windowBody<Row>(screen: Screen<Row>, at: { width: number; body: number }): BodyWindow {
	const body = screen.body;
	const from = Math.max(0, Math.floor(body.from ?? 0));
	if (body.kind === "lines") {
		const lines = body.lines.slice(from, from + at.body);
		return { lines, shown: lines.length, from };
	}
	if (body.rows.length === 0 || from >= body.rows.length) return { lines: [], shown: 0, from };
	return fitDrawn(body, at.width, from, at.body);
}

/**
 * One screen, priced and drawn.
 *
 * The sections are the ones every docked screen has, in the order the frame owns: the title rule with
 * the screen's attention run, its strip or summary, the lead rows it places, the body, the range line,
 * the detail block after its own blank, and the footer. Nothing here counts a row it did not draw: the
 * body's budget comes from the frame's cost, and its height comes from the rows themselves.
 */
export function placeScreen<Row>(
	screen: Screen<Row>,
	at: { theme: Theme; width: number; height?: ViewportRowsSource },
): PlacedScreen {
	const w = Math.max(1, at.width);
	const fallback = screen.fallback ?? DEFAULT_BODY_ROWS;
	const strip = screen.strip ? tabRow(at.theme, w, screen.strip.places, screen.strip.active) : undefined;
	const summary = strip ?? (screen.summary ? summaryRow(at.theme, screen.summary, w) : undefined);
	const lead = screen.lead ? fitDrawn(screen.lead, w, 0, Number.POSITIVE_INFINITY).lines : [];
	const detail = screen.detail ?? [];
	const cost = frameCost({
		summary: summary !== undefined,
		lead: lead.length,
		detail: detail.length,
		detailBlank: screen.detailBlank,
	});

	// Two passes: the first asks what the body gets with no range row, the second pays for it once the
	// walk says the body did not fit. A range row is only ever spent when the screen asked to say one —
	// `frameRows` cannot do this, because it would be asked to price a count it cannot check, which is
	// the defect this walk replaces.
	let body = windowBody(screen, {
		width: w,
		body: viewportRows(at.height, { chrome: cost, fallback }),
	});
	const total = screen.body.kind === "drawn" ? screen.body.rows.length : screen.body.lines.length;
	if (screen.range !== undefined && body.from + body.shown < total) {
		const paid = viewportRows(at.height, { chrome: cost + 1, fallback });
		body = windowBody(screen, { width: w, body: paid });
	}

	const bodyLines = total === 0 ? emptyState(at.theme, w, { label: screen.body.empty }) : body.lines;
	const lines = placeSections({
		theme: at.theme,
		width: w,
		header: headerLine(at.theme, w, screen.title, screen.attention ?? []),
		summary,
		lead,
		body: bodyLines,
		range: screen.range,
		detail: detail.length > 0 ? detail : undefined,
		detailBlank: screen.detailBlank,
		hint: screenHint(at.theme, w, screen.hint),
	});
	return { lines, shown: body.shown, from: body.from };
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
