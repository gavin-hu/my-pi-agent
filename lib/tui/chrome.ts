/**
 * Small TUI helpers shared by extension screens (rewind, jobs, plan-mode,
 * todo).
 *
 * `FULL_SCREEN_OVERLAY` is for the one surface that must own the whole terminal:
 * the plan read/review screen. Every list screen (`/bytefly`, `/todos`, `/jobs`,
 * `/rewind`) stays in the dock's editor slot so they match each other and leave
 * the transcript visible.
 *
 * Screens are full-width, terminal-height-aware components. These helpers build
 * the top rule and the closing rule, clamp a screen's body to the terminal, and
 * render the key-hint footer, so each screen keeps its own layout but not its
 * own copy of the arithmetic or hint vocabulary.
 *
 * No runtime dependencies beyond `@earendil-works/pi-tui`: the theme is passed
 * in, and the viewport options are explicit.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { Text, truncateToWidth, visibleWidth, type EditorTheme, type OverlayOptions } from "@earendil-works/pi-tui";
import { SEPARATORS } from "./glyphs.ts";
import { BODY_INDENT } from "./fit.ts";
import { plainRule, titleRule } from "./rules.ts";
import { paint, type TuiRole } from "./tokens.ts";

/**
 * `ctx.ui.custom` options that give a screen the whole terminal.
 *
 * Without `overlay`, Pi mounts the component in the editor slot of its dock,
 * where it shares the terminal with the transcript, status line, widgets, and
 * footer. A screen sized to `terminal.rows` then overflows the slot and the
 * layout clips its bottom — losing the screen's own footer. Mounting as a
 * full-screen overlay keeps the row budget equal to the terminal's, however
 * much chrome the dock carries; keep the chrome budget small on dock-mounted
 * list screens so their footer survives the slot.
 */
export const FULL_SCREEN_OVERLAY: { overlay: true; overlayOptions: OverlayOptions } = {
	overlay: true,
	overlayOptions: { width: "100%", maxHeight: "100%", anchor: "top-left", margin: 0 },
};

/** A row count, or a live getter so a screen re-sizes with the terminal. */
export type ViewportRowsSource = number | (() => number | undefined);

interface ViewportRowsOptions {
	/** Header, summary, detail, footer, and blank rows the screen spends around the body. */
	chrome: number;
	/** Body rows when the terminal height is unknown. */
	fallback: number;
}

/**
 * How many body rows fit in the terminal. When the height is known the screen
 * fills it (`rows - chrome`), shrinking on short terminals rather than
 * overflowing; `fallback` is used only when the height is unknown. A getter is
 * resolved per call so a resized terminal is picked up on the next render.
 */
export function viewportRows(source: ViewportRowsSource | undefined, options: ViewportRowsOptions): number {
	const rows = typeof source === "function" ? source() : source;
	if (rows === undefined || !Number.isFinite(rows) || rows <= 0) return Math.max(1, options.fallback);
	return Math.max(1, rows - options.chrome);
}

/**
 * One key-hint entry: plain faint text, or text in a chosen role so a primary
 * action (approve, submit) stands out from the scroll hints.
 */
export type ScreenHint = string | { text: string; color?: TuiRole };

/**
 * A key-hint footer indented by `indent` columns (default `BODY_INDENT`, which
 * hangs it under a screen's title rule), joined with ` · `. Plain hints are
 * `faint`; an object hint names a role (`faint` when omitted). Hints are added while they
 * fit, so a narrow terminal drops whole keys instead of truncating one in half.
 * The first hint is always kept; the result is clipped to `width`. Order the array
 * by what a reader cannot discover otherwise — the mode's exit before an extra —
 * because the tail is what a narrow terminal loses.
 */
export function screenHint(theme: Theme, width: number, hints: ScreenHint[], indent = BODY_INDENT): string {
	const target = Math.max(1, width);
	// Keep a column for the hint itself, however deep the caller indents.
	const lead = " ".repeat(Math.max(0, Math.min(Math.floor(indent), target - 1)));
	const render = (hint: ScreenHint): string =>
		typeof hint === "string" ? paint(theme, "faint", hint) : paint(theme, hint.color ?? "faint", hint.text);
	const separator = paint(theme, "faint", SEPARATORS.item);
	const kept: ScreenHint[] = [];
	for (const hint of hints) {
		const candidate = [...kept, hint].map(render).join(separator);
		if (kept.length > 0 && visibleWidth(`${lead}${candidate}`) > target) break;
		kept.push(hint);
	}
	return truncateToWidth(`${lead}${kept.map(render).join(separator)}`, target);
}

/**
 * The bottom of a screen: a blank row, its key-hint row, and the closing rule.
 *
 * {@link dockListFrame} ends a docked list screen with this, and a screen that
 * lays out its own rows — `/context`, the WeChat login and control screens —
 * closes its block with it too, so no screen spells the three rows out alone. A
 * screen whose row above the hint varies (a scroll gauge or a blank) places its
 * own rule with `plainRule` instead.
 */
export function screenFooter(theme: Theme, width: number, hint: string): string[] {
	return ["", hint, plainRule(theme, width)];
}

/**
 * The sections of a docked list screen, assembled by {@link dockListFrame}.
 * `body`, `range`, and `detail` lines are built (and truncated) by the caller;
 * the frame only places them.
 */
export interface DockListFrame {
	/** The active theme, used for the closing rule. */
	theme: Theme;
	/** The screen width in columns, used for the closing rule. */
	width: number;
	/** The pre-rendered header line, usually `titleRule(theme, width, title)`. */
	header: string;
	/** A summary line under the header; a blank line follows it. */
	summary?: string;
	/** The list rows, or the screen's single empty-state line. */
	body: string[];
	/** A scroll-range row printed after the body. */
	range?: string;
	/**
	 * Focused-row footnotes printed after a blank line, so they do not read as one
	 * more row. Empty means no block and no blank line.
	 */
	detail?: string[];
	/**
	 * Draw the blank line above the detail block. Defaults to true. A caller that
	 * has already shed every optional row on a short terminal passes false so the
	 * block itself survives without its separator.
	 */
	detailBlank?: boolean;
	/** The key-hint row. */
	hint: string;
}

/**
 * The rows a detail block costs: its lines plus the blank line above it.
 *
 * Callers feed this to `fitRows` so the block cannot push the hint row off a
 * short terminal. It is the companion to {@link dockListFrame}, which places the
 * block; the two have to agree on when the block exists.
 */
export function detailBlockRows(detail: readonly string[] | undefined, blank = true): number {
	if (detail === undefined || detail.length === 0) return 0;
	return detail.length + (blank ? 1 : 0);
}

/**
 * Assemble a docked list screen: the caller's header rule, an optional summary
 * and its blank line, the body, an optional range row, optional detail rows after
 * their own blank line, the key-hint row, and the closing rule.
 *
 * This is the convention every docked list screen shares — the bytefly panel,
 * `/jobs`, `/watchers`, `/todos`, `/memory`, and `/rewind`. The header line is built
 * by the caller (usually `titleRule`), so the frame never picks the *opening*
 * rule style; the closing rule is always the muted fill, matching the closing
 * rule Pi's built-in selectors draw and the bottom border of the editor slot the
 * screen replaces.
 */
export function dockListFrame(frame: DockListFrame): string[] {
	return placeSections({
		theme: frame.theme,
		width: frame.width,
		header: frame.header,
		summary: frame.summary,
		body: frame.body,
		range: frame.range,
		detail: frame.detail,
		detailBlank: frame.detailBlank,
		hint: frame.hint,
	});
}

/** The rows a frame spends besides its body, as the sections a screen will place. */
export interface FrameSections {
	/** Draw a summary line under the title, and the blank after it. Two rows. */
	summary?: boolean;
	/**
	 * Rows the screen places itself between the title rule and the body — a gauge, a budget
	 * line, the blank under them. The frame cannot see them, so the screen counts them.
	 */
	lead?: number;
	/** The detail block's lines. Its separating blank is counted beside them. */
	detail?: number;
	/** Draw the blank above the detail block. Default true. */
	detailBlank?: boolean;
}

/** The rows every frame spends at the top: the title rule. */
export const FRAME_TITLE_ROWS = 1;

/** The rows every frame spends at the bottom: a blank, the hint row, and the closing rule. */
export const FRAME_FOOTER_ROWS = 3;

/**
 * The rows a frame spends around its body.
 *
 * This is the number every list screen used to keep for itself — six constants in six files,
 * holding 5, 6 or 7 for the same frame — and the reason they drifted is that the count lived
 * where the rows were placed by hand rather than beside the placement. It counts only what the
 * frame itself draws plus the `lead` a screen declares; the range row is not here, because it
 * appears only when the list scrolls, and {@link frameRows} adds it for exactly that case.
 */
export function frameCost(sections: FrameSections = {}): number {
	const summary = sections.summary === true ? 2 : 0;
	const lead = Math.max(0, Math.floor(sections.lead ?? 0));
	const lines = Math.max(0, Math.floor(sections.detail ?? 0));
	const detail = lines === 0 ? 0 : lines + (sections.detailBlank === false ? 0 : 1);
	return FRAME_TITLE_ROWS + summary + lead + detail + FRAME_FOOTER_ROWS;
}

/**
 * The body rows a frame leaves: the viewport minus the frame's cost, one fewer when the list is
 * longer than the body (the range row the screen prints then has a row of its own).
 *
 * `fallback` is the body a screen shows when the terminal height is unknown, and it stays the
 * screen's decision: a panel that lists jobs and one that lists a plan's sections disagree about
 * how tall they are by default, and neither is the kit's to guess.
 */
export function frameRows(
	sections: FrameSections,
	source: ViewportRowsSource | undefined,
	itemCount: number,
	fallback: number,
): number {
	const cost = frameCost(sections);
	let visible = viewportRows(source, { chrome: cost, fallback });
	if (itemCount > visible) visible = viewportRows(source, { chrome: cost + 1, fallback });
	return visible;
}

/** What {@link screenFrame} draws: the sections a docked screen has, and the height it may fill. */
export interface ScreenFrame {
	theme: Theme;
	width: number;
	/** The terminal rows the screen may fill; absent means the body is placed as it is given. */
	height?: number;
	/** The screen's name, drawn as the opening rule's title. */
	title: string;
	summary?: string;
	/** Rows the screen places itself under the title rule, before the body. */
	lead?: readonly string[];
	body: string[];
	range?: string;
	detail?: string[];
	detailBlank?: boolean;
	hint: string;
}

/** A placed frame, and the body rows it left for the caller's own cursor. */
export interface FrameResult {
	lines: string[];
	bodyRows: number;
}

/**
 * One docked screen, drawn in the order every docked screen draws: the title rule, an optional summary
 * and its blank, whatever the screen places itself, the body, an optional range row, an optional
 * detail block after its own blank, and the footer. Spacing has one author, so a screen cannot
 * disagree with the frame about how many rows it has left.
 */
export function screenFrame(input: ScreenFrame): FrameResult {
	const cost = frameCost({
		summary: input.summary !== undefined,
		lead: input.lead?.length ?? 0,
		detail: input.detail?.length ?? 0,
		detailBlank: input.detailBlank,
	});
	const bodyRows = input.height === undefined ? input.body.length : Math.max(1, input.height - cost);
	const body = input.height === undefined ? input.body : input.body.slice(0, bodyRows);
	const lines = placeSections({
		theme: input.theme,
		width: input.width,
		header: titleRule(input.theme, input.width, input.title),
		summary: input.summary,
		lead: input.lead,
		body,
		range: input.range,
		detail: input.detail,
		detailBlank: input.detailBlank,
		hint: input.hint,
	});
	return { lines, bodyRows };
}

/** The rows a frame places, in the order every docked screen draws them. */
interface FrameRows {
	theme: Theme;
	width: number;
	header: string;
	summary?: string;
	lead?: readonly string[];
	body: readonly string[];
	range?: string;
	detail?: readonly string[];
	detailBlank?: boolean;
	hint: string;
}

/**
 * One placement body behind both the frame and the older `dockListFrame` entry point: the blank
 * after a summary, the blank above a detail block, and the closing footer live here once, so the
 * two cannot disagree about the spacing while the call sites migrate.
 */
function placeSections(input: FrameRows): string[] {
	const lines: string[] = [input.header];
	if (input.summary !== undefined) lines.push(input.summary, "");
	lines.push(...(input.lead ?? []), ...input.body);
	if (input.range !== undefined) lines.push(input.range);
	if (input.detail !== undefined && input.detail.length > 0) {
		if (input.detailBlank !== false) lines.push("");
		lines.push(...input.detail);
	}
	lines.push(...screenFooter(input.theme, input.width, input.hint));
	return lines;
}

/**
 * Reuse the previous render's `Text` component when it is one, so a tool
 * renderer updates in place instead of allocating on every render. Every
 * extension's `renderCall`/`renderResult` uses this idiom.
 */
export function reuseText(last: unknown, initial = ""): Text {
	return last instanceof Text ? last : new Text(initial, 0, 0);
}

/**
 * A tool result's own `details`, or `undefined` when it is Pi's rejection
 * result.
 *
 * Pi validates a call before `execute`; a validation failure or a permission
 * block returns `{ content, details: {}, isError: true }` with the reason only
 * in `content`. A tool's own details always carries at least one field, so an
 * empty object marks that rejection. Renderers use this to fall back to the
 * message instead of reading an empty object as state.
 */
export function toolDetails<T extends object>(details: unknown): T | undefined {
	if (typeof details !== "object" || details === null) return undefined;
	return Object.keys(details).length > 0 ? (details as T) : undefined;
}

/** Minimal editor theme for an extension-owned inline editor, on semantic roles. */
export function editorTheme(theme: Theme): EditorTheme {
	return {
		borderColor: (text) => paint(theme, "rule", text),
		selectList: {
			selectedPrefix: (text) => paint(theme, "accent", text),
			selectedText: (text) => paint(theme, "accent", text),
			description: (text) => paint(theme, "meta", text),
			scrollInfo: (text) => paint(theme, "faint", text),
			noMatch: (text) => paint(theme, "warn", text),
		},
	};
}
