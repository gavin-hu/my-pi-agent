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
import { type Component, truncateToWidth, visibleWidth, type OverlayOptions } from "@earendil-works/pi-tui";
import { GLYPHS, SEPARATORS } from "./glyphs.ts";
import { BODY_INDENT, bodyIndent, cells, clip } from "./fit.ts";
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
export function screenHint(theme: Theme, width: number, hints: readonly ScreenHint[], indent = BODY_INDENT): string {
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
 * A screen's summary row: its cells as one line, the last cells dropping whole when the width runs
 * out, or nothing at all when the screen declares none.
 *
 * A place strip is drawn even when every count is zero — the strip is the screen's map of the
 * places `Tab` reaches, and a fresh store has the same places as a full one, so hiding it would
 * advertise nothing while the key still worked. What answers with nothing is a summary the screen
 * *derives* from its rows: a count of records that do not exist yet is not a fact worth a row, and
 * an empty array is how a screen says so.
 *
 * A cell that does not fit is dropped rather than clipped in half, and the loss is marked, so a
 * narrow terminal reads as a summary that lost a fact rather than as the whole one.
 */
export function summaryRow(
	theme: Theme,
	parts: readonly string[],
	width: number,
	indent = BODY_INDENT,
): string | undefined {
	if (parts.length === 0) return undefined;
	const target = Math.max(1, width);
	const lead = " ".repeat(Math.max(0, Math.min(Math.floor(indent), target - 1)));
	const separator = paint(theme, "meta", SEPARATORS.item);
	const dropped = paint(theme, "meta", GLYPHS.overflow);
	return clip(
		`${lead}${cells(parts, Math.max(1, target - visibleWidth(lead)), { align: "drop", separator, overflow: dropped })}`,
		target,
	);
}

/**
 * The title rule, with a screen's attention at its right edge.
 *
 * A judgement a screen makes about its whole store — a bus nobody can be told on, a plan file nobody
 * recorded, a project this session may not read — belongs on the rule that names the screen, not
 * inside a strip cell. Two reasons, both of them the strip's: a cell is a position and carries one
 * ink, and the fit drops whole cells from the tail, so a fact riding a strip is read as a place and
 * is the first thing a narrow terminal loses. The rule is measured as a whole instead, and the run
 * is dropped entire when the two cannot share the row, so a narrow terminal reads a short title
 * rather than half a word.
 */
export function headerLine(theme: Theme, width: number, title: string, right: readonly ScreenHint[] = []): string {
	const w = Math.max(1, width);
	if (right.length === 0) return titleRule(theme, w, title);
	const separator = paint(theme, "faint", SEPARATORS.item);
	const render = (segment: ScreenHint): string =>
		typeof segment === "string" ? paint(theme, "faint", segment) : paint(theme, segment.color ?? "faint", segment.text);
	const text = right.map(render).join(separator);
	const rightWidth = visibleWidth(text);
	if (text === "" || rightWidth + visibleWidth(title) + 4 > w) return titleRule(theme, w, title);
	return `${titleRule(theme, w - rightWidth - 1, title)} ${text}`;
}

/**
 * The bottom of a screen: a blank row, its key-hint row, and the closing rule.
 *
 * A docked list screen ends with this, through {@link screenFrame}, and a screen that
 * lays out its own rows — `/context`, the WeChat login and control screens —
 * closes its block with it too, so no screen spells the three rows out alone. A
 * screen whose row above the hint varies (a scroll gauge or a blank) places its
 * own rule with `plainRule` instead.
 */
export function screenFooter(theme: Theme, width: number, hint: string): string[] {
	return ["", hint, plainRule(theme, width)];
}

/** The rows a frame spends besides its body, as the sections a screen will place. */
export interface FrameSections {
	/** Draw a summary line under the title, and the blank after it. Two rows. */
	summary?: boolean;
	/** Draw the blank under the summary. Default true; the ladder sheds it before the strip itself. */
	summaryBlank?: boolean;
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
 * The rows a detail block costs: its lines, plus the blank above them unless the caller drops that
 * separator, and nothing at all for an empty block.
 *
 * Its own export rather than a corner of {@link frameCost}, because a screen with its own frame —
 * bytefly's panel, which sheds rows on a short terminal — counts the block beside its own chrome.
 */
export function detailBlockRows(lines: number, blank = true): number {
	if (lines <= 0) return 0;
	return lines + (blank ? 1 : 0);
}

/**
 * The rows a frame spends around its body.
 *
 * This is the number every list screen used to keep for itself — six constants in six files,
 * holding 5, 6 or 7 for the same frame — and the reason they drifted is that the count lived
 * where the rows were placed by hand rather than beside the placement. It counts only what the
 * frame itself draws plus the `lead` a screen declares; the range row is not here, because it
 * appears only when the list scrolls, and `placeScreen` prices it in a second pass.
 */
export function frameCost(sections: FrameSections = {}): number {
	const summary = sections.summary !== true ? 0 : sections.summaryBlank === false ? 1 : 2;
	const lead = Math.max(0, Math.floor(sections.lead ?? 0));
	const lines = Math.max(0, Math.floor(sections.detail ?? 0));
	const detail = detailBlockRows(lines, sections.detailBlank !== false);
	return FRAME_TITLE_ROWS + summary + lead + detail + FRAME_FOOTER_ROWS;
}

/** What {@link screenFrame} draws: the sections a docked screen has, and the height it may fill. */
export interface ScreenFrame {
	theme: Theme;
	width: number;
	/** The terminal rows the screen may fill; absent means the body is placed as it is given. */
	height?: number;
	/** The screen's name, drawn as the opening rule's title. */
	title: string;
	/**
	 * A judgement about the whole store, drawn at the rule's right edge: the run `headerLine` fits and
	 * drops whole. Absent is a bare title rule.
	 */
	attention?: readonly ScreenHint[];
	summary?: string;
	/** Draw the blank under the summary. Default true. */
	summaryBlank?: boolean;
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
		header: headerLine(input.theme, input.width, input.title, input.attention ?? []),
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

/** A frame's sections, every line already built, in the order every docked screen draws them. */
export interface PlacedSections {
	theme: Theme;
	width: number;
	/** The opening line: a title rule from `screenFrame`, or a line the surface built itself. */
	header: string;
	summary?: string;
	/** Draw the blank under the summary. Default true. */
	summaryBlank?: boolean;
	lead?: readonly string[];
	body: readonly string[];
	range?: string;
	detail?: readonly string[];
	detailBlank?: boolean;
	hint: string;
}

/**
 * The order every docked screen draws its sections in, with the spacing it owns: the blank after a
 * summary, the blank above a detail block, and the closing footer.
 *
 * This is the seam for a surface whose opening row is its own rather than a title rule — bytefly's
 * panel composes its header from tabs and a scope — and which therefore counts its own height. A
 * surface that has a title and a terminal height wants {@link screenFrame}, which is this plus the
 * title rule and the body budget; either way the order and the blanks come from here.
 */
export function placeSections(input: PlacedSections): string[] {
	const lines: string[] = [input.header];
	if (input.summary !== undefined)
		lines.push(...(input.summaryBlank === false ? [input.summary] : [input.summary, ""]));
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
	const prefixWidth = bodyIndent(indent, w);
	return inner.render(Math.max(1, w - prefixWidth));
}

/**
 * The slot: what draws **below** the editor slot, and the rows a docked screen may fill.
 *
 * Pi mounts a `ctx.ui.custom` screen in the dock's editor slot and draws whatever the pack put under
 * it — bytefly's two-line bar — so a screen's share is `terminal − that chrome`, not the terminal. A
 * screen priced from the terminal claims the bar's rows, and the rows it loses are its own bottom: the
 * hint row and the closing rule.
 *
 * The height is published, never assumed: the surface that draws below the slot registers it, so `pi
 * config` turning that chrome off means nothing is registered and the slot is the whole terminal — a
 * constant cannot say that, and the kit may not import one from an extension.
 *
 * **The entries live on the process, not in this module.** Pi loads each extension with its own module
 * cache, so a module variable would be one copy per entry: bytefly would register into its own copy
 * and `/jobs`' mount would read an empty one. One keyed slot on `globalThis` is the only place a value
 * shared across those caches can live, and it is why nothing here holds module-level state
 * (`test/boundaries.test.ts` states the rule).
 */

const REGISTRY = Symbol.for("pi.pack.dock.chromeBelow");

/** A registration's identity: one named slot per surface, so re-registering replaces rather than adds. */
const chromeKey = (owner: string): symbol => Symbol.for(`pi.pack.dock.chromeBelow:${owner}`);

/** The process's registry: a named height per surface that draws below the editor slot. */
interface Registry {
	readonly entries: Map<symbol, number>;
}

/** The registry, created on first use. One per process, whichever module cache asked. */
function registry(): Registry {
	const host = globalThis as unknown as Record<symbol, Registry | undefined>;
	const existing = host[REGISTRY];
	if (existing !== undefined) return existing;
	const created: Registry = { entries: new Map() };
	host[REGISTRY] = created;
	return created;
}

/**
 * Register the rows a surface draws below the editor slot, and get its deregistration back.
 *
 * `owner` names the registration, so a second start or a reload **replaces** its own entry instead
 * of stacking a second one. `rows` is floored at zero: chrome cannot give rows back.
 */
export function registerChromeBelow(owner: string, rows: number): () => void {
	const key = chromeKey(owner);
	registry().entries.set(key, Math.max(0, Math.floor(rows)));
	return () => {
		registry().entries.delete(key);
	};
}

/** The rows drawn below the editor slot right now; `0` when nothing is registered. */
export function chromeBelow(): number {
	let total = 0;
	for (const rows of registry().entries.values()) total += rows;
	return total;
}

/**
 * The rows a docked screen may fill: the terminal, less what draws under the slot.
 *
 * `undefined` in, `undefined` out — a terminal nobody has measured is the screen's own fallback, not
 * this module's guess.
 */
export function dockSlot(terminalRows: number | undefined): number | undefined {
	if (terminalRows === undefined || !Number.isFinite(terminalRows)) return undefined;
	return Math.max(1, Math.floor(terminalRows) - chromeBelow());
}
