/**
 * Scrollable-list behavior shared by the interactive screens that re-implement
 * it (`/rewind`, `/todos`, `/jobs`).
 *
 * Each screen keeps its own layout, rows, and selection model — rewind uses an
 * index and jobs use a stable id, todos have no cursor at all — but
 * they all need the same arithmetic: how many rows fit, how to keep the focus
 * in view, which keys navigate, and how to render the "showing X–Y of N" row.
 * That shared part lives here so a fix or a rebinding happens once.
 *
 * `ListCursor` tracks an index, which is right for a list whose shape is the
 * screen's own. `IdCursor` tracks a stable id, which is right for a list that
 * is re-sorted from live state on every render.
 *
 * No runtime dependencies beyond `lib/surface/tui/frame.ts` and `@earendil-works/pi-tui`; the
 * theme is passed in and there is no cross-extension state.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { Key, matchesKey, truncateToWidth, type TuiMouseEvent, type TuiMouseEventResult } from "@earendil-works/pi-tui";
import { GLYPHS } from "./glyphs.ts";
import { paint } from "./tokens.ts";

/** Scroll offset that keeps `selected` inside `[scrollTop, scrollTop + visible)`. */
export function keepVisible(scrollTop: number, selected: number, visible: number): number {
	if (selected < scrollTop) return selected;
	if (selected >= scrollTop + visible) return selected - visible + 1;
	return scrollTop;
}

/** Clamp a scroll offset into `[0, max(0, count - visible)]`. */
export function clampScroll(next: number, count: number, visible: number): number {
	return Math.min(Math.max(0, next), Math.max(0, count - visible));
}

/** Direction a navigation key asks for; `undefined` means "not a navigation key". */
type NavIntent = "up" | "down" | "pageUp" | "pageDown" | "home" | "end";

/**
 * Map a raw key chunk to a navigation intent, or `undefined` for any other key.
 *
 * Screens handle their own Escape/Enter/action keys first and then look here,
 * so a screen-specific letter (`d`, `u`, `l`, …) is never swallowed.
 *
 * `home` and `end` name the ends of an index range, which is why `g`/`G` belong
 * here: they are the vim spelling of `Home`/`End`, not a screen's verb. A screen
 * whose first row is not index 0 — a list with headings among its rows — handles
 * the pair itself before asking, because its end is the first *selectable* row.
 */
export function navIntent(data: string): NavIntent | undefined {
	if (matchesKey(data, Key.up) || data === "k") return "up";
	if (matchesKey(data, Key.down) || data === "j") return "down";
	if (matchesKey(data, Key.pageUp)) return "pageUp";
	if (matchesKey(data, Key.pageDown)) return "pageDown";
	if (matchesKey(data, Key.home) || data === "g") return "home";
	if (matchesKey(data, Key.end) || data === "G") return "end";
	return undefined;
}

/** Wheel delta from a mouse event, or `undefined` when it is not a wheel scroll. */
export function wheelDelta(event: TuiMouseEvent): number | undefined {
	return event.type === "wheel" && event.wheelDelta ? event.wheelDelta : undefined;
}

/** The `❯ ` selection marker (accent) or a same-width blank. */
export function selectionMarker(theme: Theme, selected: boolean): string {
	return selected ? paint(theme, "accent", `${GLYPHS.prompt} `) : "  ";
}

/**
 * One faint, two-space-indented range row: `showing A–B of N` by default, `line A–B of N`
 * for a log pane, or whatever label a screen passes — the panel passes the group the
 * window starts in and separates it with ` · `. Clipped to `width`.
 */
export function formatRange(
	theme: Theme,
	width: number,
	range: { start: number; end: number; total: number; label?: string; separator?: string },
): string {
	const label = range.label ?? "showing";
	const joiner = range.separator ?? " ";
	const text = `  ${label}${joiner}${range.start + 1}–${range.end} of ${range.total}`;
	return truncateToWidth(paint(theme, "faint", text), Math.max(1, width));
}

/**
 * Cursor and window state for a selectable list. The screen owns rendering and
 * assigns `visible` from the room `placeScreen` left; the cursor only tracks
 * `selected`/`scrollTop` and asks for a repaint when the focus moves.
 */
export class ListCursor {
	/** Focused row index. */
	selected = 0;
	/** First visible row. */
	scrollTop = 0;
	/** Rows shown at once; the screen sets this before use. */
	visible = 1;

	constructor(private readonly requestRender: () => void) {}

	/** Clamp to `count` and keep the focus visible; never repaints. */
	sync(count: number): void {
		if (count <= 0) {
			this.selected = 0;
			this.scrollTop = 0;
			return;
		}
		this.selected = Math.min(Math.max(0, this.selected), count - 1);
		this.scrollTop = Math.max(0, keepVisible(this.scrollTop, this.selected, this.visible));
		this.scrollTop = Math.min(this.scrollTop, Math.max(0, count - this.visible));
	}

	/** Focus `next` (clamped); repaints only when it actually moves. */
	set(next: number, count: number): void {
		if (count <= 0) return;
		const clamped = Math.min(Math.max(0, next), count - 1);
		if (clamped === this.selected) return;
		this.selected = clamped;
		this.scrollTop = Math.max(0, keepVisible(this.scrollTop, this.selected, this.visible));
		this.requestRender();
	}

	/** Move the focus by `delta` rows. */
	by(delta: number, count: number): void {
		this.set(this.selected + delta, count);
	}

	/** Move the focus by one page in `direction` (`-1` back, `1` forward). */
	page(direction: -1 | 1, count: number): void {
		this.set(this.selected + direction * Math.max(1, this.visible), count);
	}

	/** The half-open visible range `[start, end)`. */
	window(count: number): { start: number; end: number } {
		const start = this.scrollTop;
		return { start, end: Math.min(count, start + this.visible) };
	}

	/** Whether the window omits rows, so a range row is warranted. */
	clipped(count: number): boolean {
		return this.scrollTop > 0 || this.window(count).end < count;
	}
}

/**
 * Cursor and scroll for a list whose order changes under it.
 *
 * A live list (jobs) is re-read and re-sorted on every render, so an
 * index would silently point at a different row. This cursor remembers the id
 * of the focused row and re-derives its index against the current items, falling
 * back to the first row when that id is gone. It is pure state: the screen owns
 * `requestRender`, and assigns `visible` from the room `placeScreen` left, each render.
 */
export class IdCursor {
	/** Id of the focused row, or `undefined` before the first paint. */
	id: string | undefined;
	/** First visible row. */
	scroll = 0;
	/** Rows shown at once; the screen sets this before use. */
	visible = 1;

	/** Index of the focused row, or `0` when its id is gone or the list is empty. */
	indexOf<T>(items: readonly T[], key: (item: T) => string): number {
		if (items.length === 0) return 0;
		const index = this.id === undefined ? -1 : items.findIndex((item) => key(item) === this.id);
		return index >= 0 ? index : 0;
	}

	/** Re-anchor the id against the current items; never repaints. */
	clamp<T>(items: readonly T[], key: (item: T) => string): void {
		if (items.length === 0) {
			this.id = undefined;
			this.scroll = 0;
			return;
		}
		this.id = key(items[this.indexOf(items, key)]);
		this.scroll = clampScroll(this.scroll, items.length, this.visible);
	}

	/** Focus the row at `index` (clamped) and scroll it into view. */
	select<T>(items: readonly T[], key: (item: T) => string, index: number): void {
		if (items.length === 0) return;
		const clamped = Math.min(Math.max(0, index), items.length - 1);
		this.id = key(items[clamped]);
		this.ensureVisible(clamped);
	}

	/** Scroll `index` into view without moving the focus. */
	ensureVisible(index: number): void {
		this.scroll = Math.max(0, keepVisible(this.scroll, index, this.visible));
	}
}

/**
 * Where a cursor may sit, for a list that draws rows it will not let the cursor hold.
 *
 * A section heading is a row a reader scans and a key never acts on, so the cursor steps over it —
 * arithmetic over `IdCursor`, not a screen's business. A screen supplies the one answer that is its
 * own (`selectable`) through {@link CursorScope}, and the id is how a live re-sort keeps its place.
 */

/** What a list's cursor arithmetic needs: the rows it draws, how one is named, and where it may sit. */
export interface CursorScope<T> {
	readonly rows: readonly T[];
	readonly key: (row: T) => string;
	/** Whether a row can hold the cursor: a heading is drawn to be read, and is stepped over. */
	readonly holds: (row: T) => boolean;
}

/** The indices a cursor may hold, in drawn order. */
export function heldIndices<T>(scope: CursorScope<T>): number[] {
	return scope.rows.flatMap((row, index) => (scope.holds(row) ? [index] : []));
}

/** The focused row's ordinal among the rows the cursor may hold; 0 when it holds none. */
export function heldOrdinal<T>(scope: CursorScope<T>, cursor: IdCursor): number {
	const at = heldIndices(scope).indexOf(cursor.indexOf(scope.rows, scope.key));
	return at < 0 ? 0 : at;
}

/**
 * Keep the anchor on a row the cursor may hold.
 *
 * A live re-sort can leave the anchor on a heading — a list whose first row is one anchors there
 * before the first move — so the marker steps forward to the next row it may hold rather than
 * drawing itself beside a word no key acts on.
 */
export function anchorHeld<T>(scope: CursorScope<T>, cursor: IdCursor): void {
	cursor.clamp(scope.rows, scope.key);
	const held = heldIndices(scope);
	if (held.length === 0) return;
	const index = cursor.indexOf(scope.rows, scope.key);
	if (held.includes(index)) return;
	const target = scope.rows[held.find((candidate) => candidate > index) ?? held[held.length - 1] ?? -1];
	if (target !== undefined) cursor.id = scope.key(target);
}

/**
 * One drawn window as ordinals over the rows the cursor may hold.
 *
 * A heading is drawn and never held, so a list that prints `showing 1-2 of 22` over a window of two
 * rows and three headings is counting rows a key can never land on. The total is the held rows, and
 * the range is where the window sits among them.
 */
export function heldWindow<T>(
	scope: CursorScope<T>,
	window: { start: number; end: number },
): { start: number; end: number; total: number } {
	const held = heldIndices(scope);
	const start = held.filter((at) => at < window.start).length;
	const drawn = held.filter((at) => at >= window.start && at < window.end).length;
	return { start, end: start + drawn, total: held.length };
}

/** Focus the row at `ordinal`, counted among the rows the cursor may hold. */
export function focusHeld<T>(scope: CursorScope<T>, cursor: IdCursor, ordinal: number): void {
	const held = heldIndices(scope);
	const target = held[Math.min(Math.max(0, ordinal), held.length - 1)];
	if (target !== undefined) cursor.select(scope.rows, scope.key, target);
}

/**
 * Apply a standard navigation key to `cursor`, reporting whether it handled it.
 *
 * Screens handle their own Escape/Enter/action keys first and then hand every
 * other key here, so the binding for arrows, `j`/`k`, PgUp/PgDn, and Home/End is
 * defined once and stays consistent across screens. A key that is not a
 * navigation key returns `false`, leaving it for the screen.
 */
export function navigateList(data: string, cursor: ListCursor, count: number): boolean {
	switch (navIntent(data)) {
		case "up":
			cursor.by(-1, count);
			return true;
		case "down":
			cursor.by(1, count);
			return true;
		case "pageUp":
			cursor.page(-1, count);
			return true;
		case "pageDown":
			cursor.page(1, count);
			return true;
		case "home":
			cursor.set(0, count);
			return true;
		case "end":
			cursor.set(count - 1, count);
			return true;
		default:
			return false;
	}
}

/** Move `cursor` by a mouse-wheel delta; `undefined` when the event is not a wheel. */
export function scrollList(event: TuiMouseEvent, cursor: ListCursor, count: number): TuiMouseEventResult | undefined {
	const delta = wheelDelta(event);
	if (delta === undefined) return undefined;
	cursor.by(delta, count);
	return { handled: true };
}

/**
 * Whether `data` is the screen-close key: Escape or Ctrl+C.
 *
 * Both keys close a screen whose whole state is on it. A surface that ends
 * something longer-lived than the screen — a turn — tells the two apart by
 * testing {@link isInterruptKey} first, so Ctrl+C can interrupt while Escape
 * backs out one layer.
 */
export function isCloseKey(data: string): boolean {
	return matchesKey(data, Key.escape) || matchesKey(data, Key.ctrl("c"));
}

/**
 * Whether `data` dismisses the screen: Escape, Ctrl+C, or `q`.
 *
 * `q` is the dock family's own close key — `/memory`, `/worktree` and the boards name it on their
 * pages — so a screen that binds it closes the way its siblings do. Only for a screen whose whole
 * state is on it: a detail layer closes a pane, and a surface that ends something longer-lived than
 * the screen keeps {@link isCloseKey}, or tests {@link isInterruptKey} first.
 */
export function isDismissKey(data: string): boolean {
	return isCloseKey(data) || data === "q";
}

/** Whether `data` is the key that opens the focused row (`Enter` or `l`). */
export function isOpenKey(data: string): boolean {
	return matchesKey(data, Key.enter) || data === "l";
}

/** Whether `data` is the interrupt key, Ctrl+C, which stops the turn itself. */
export function isInterruptKey(data: string): boolean {
	return matchesKey(data, Key.ctrl("c"));
}

/** Shift+Tab arrives as this sequence on terminals without the Kitty protocol. */
const SHIFT_TAB = "\u001b[Z";

/**
 * Whether `data` is Shift+Tab, in either encoding.
 *
 * `matchesKey` decodes the Kitty and modifyOtherKeys forms but not the legacy
 * `\u001b[Z` one, so every screen or editor that binds Shift+Tab needs both tests;
 * this is that one test.
 */
export function isShiftTab(data: string): boolean {
	return data === SHIFT_TAB || matchesKey(data, Key.shift("tab"));
}

/**
 * The next scroll offset for a standard navigation key, or `undefined` when
 * `data` is not a navigation key.
 *
 * For a screen that scrolls a window instead of moving a cursor (`/jobs`'s log
 * pane, `/todos`), this is the scroll-position counterpart of
 * {@link navigateList}. `count` is the number of rows and `visible` the rows on
 * screen; the result is clamped into `[0, max(0, count - visible)]`.
 */
export function navigateScroll(data: string, scrollTop: number, count: number, visible: number): number | undefined {
	switch (navIntent(data)) {
		case "up":
			return clampScroll(scrollTop - 1, count, visible);
		case "down":
			return clampScroll(scrollTop + 1, count, visible);
		case "pageUp":
			return clampScroll(scrollTop - Math.max(1, visible), count, visible);
		case "pageDown":
			return clampScroll(scrollTop + Math.max(1, visible), count, visible);
		case "home":
			return 0;
		case "end":
			return Math.max(0, count - visible);
		default:
			return undefined;
	}
}
