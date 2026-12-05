/**
 * The strip: the places a tabbed screen offers, and the one row that names them.
 *
 * A place is a scope, a lane, a state — whatever a screen shows one of at a time — and a strip is the
 * place's name and its count, drawn on the summary row the frame already spends. This module owns
 * that row and nothing else: the cells, the ring `Tab` turns, and the word the hint row prints. The
 * frame's arithmetic is [`frame.ts`](./frame.ts)'s, and the rule the cells keep — a place and not a
 * verdict, one ink per cell, the rule above it naming the place — is
 * [`docs/design-system.md`](../../../docs/design-system.md#a-tab-strip-is-the-summary-row).
 *
 * Value-only: every function takes the table it reads, so a screen owns its places and nothing here
 * remembers one.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { BODY_INDENT } from "./fit.ts";
import { summaryRow } from "./frame.ts";
import { paint, type TuiRole } from "./tokens.ts";

/**
 * One place a tabbed screen offers: the key that names it, the word on its tab, and how many rows
 * it lists.
 *
 * The key is the screen's own — a scope, a lane, a state — so the table a screen already keeps for
 * its labels and its empty lines is the table its strip is built from, and the ring `Tab` turns is
 * the same list read in another way. A count is what the place lists, never what a filter left: a
 * place a reader is not on still answers with its own size.
 */
export interface TabPlace<K extends string> {
	readonly key: K;
	readonly label: string;
	readonly count: number;
}

/** The word the hint row gives the key that moves between places. One key, one word, every screen. */
export const TAB_HINT = "Tab section";

/**
 * The strip's cells: one per place, wearing one ink.
 *
 * A tab is a position and not a verdict, so a cell's name and its count are the same role —
 * `accent` on the place on screen, `faint` on the rest — and nothing else is decided inside a cell.
 * A count that needs acting on is the screen's judgement and belongs on the title rule's attention
 * run, never inside a cell: a `warn` count here would read as a second, quieter selection, and
 * because the fit drops whole cells from the tail it would be the first thing a narrow row lost.
 * The reference is `/sessions`' `Here 3` — the only cell of its strip whose name and count already
 * agreed — which is why the rule is one ink rather than one tone per half.
 */
export function tabCells<K extends string>(theme: Theme, places: readonly TabPlace<K>[], active: K): string[] {
	return places.map((place) => {
		const role: TuiRole = place.key === active ? "accent" : "faint";
		return `${paint(theme, role, place.label)} ${paint(theme, role, String(place.count))}`;
	});
}

/**
 * The place `delta` away from `tab`, the ring wrapping at both ends.
 *
 * The ring is a non-empty tuple, so the wrap needs no fallback place: a screen with nothing to
 * switch between has no strip to draw, which is a table the caller cannot spell rather than a key
 * that lands nowhere.
 */
export function nextTab<K extends string>(ring: readonly [K, ...K[]], tab: K, delta: number): K {
	const at = ring.indexOf(tab);
	return ring[(((at + delta) % ring.length) + ring.length) % ring.length] ?? ring[0];
}

/**
 * A place strip as one fitted line — the row a screen hands its frame's `summary`.
 *
 * `undefined` when there is no place to name: a screen with nothing to switch between spends no row
 * on a strip, which is the one case `summaryRow` answers with nothing.
 */
export function tabRow<K extends string>(
	theme: Theme,
	width: number,
	places: readonly TabPlace<K>[],
	active: K,
	indent = BODY_INDENT,
): string | undefined {
	return summaryRow(theme, tabCells(theme, places, active), width, indent);
}

/**
 * A screen's places: the ring `Tab` turns, and the two words every place needs.
 *
 * This is the value five boards used to keep privately — the keys, a `Record` of labels, a `Record`
 * of empty lines, and five functions each to read them. The words stay the board's (they are the
 * board's subject); the shape and the four readers are here, so a fifth board is one table rather
 * than four more edits, and the count selector stays out because it is the only part that differs.
 *
 * `keys` is the ring, in the order a reader asks for the places, and a non-empty tuple: a screen
 * with nothing to switch between has no places and no strip.
 */
export interface PlaceTable<K extends string> {
	readonly keys: readonly [K, ...K[]];
	readonly label: Readonly<Record<K, string>>;
	readonly empty: Readonly<Record<K, string>>;
}

/** The place's word, for the tab, the title rule beside it, and the print listing.
 *
 * One word per place, taken from the table: the strip, the rule above it and the empty line cannot
 * spell the same place two ways, which is what five private `label()` copies allowed.
 */
export function placeLabel<K extends string>(table: PlaceTable<K>, key: K): string {
	return table.label[key];
}

/** What the place says when it holds no row: one line, because the strip already counted it zero. */
export function placeEmpty<K extends string>(table: PlaceTable<K>, key: K): string {
	return table.empty[key];
}

/** The place `delta` away from `key`, the ring wrapping at both ends. */
export function stepPlace<K extends string>(table: PlaceTable<K>, key: K, delta: number): K {
	return nextTab(table.keys, key, delta);
}

/**
 * The strip's places: every place with what it lists, in the order the table gives them.
 *
 * The count is handed in rather than read, because it is the one thing that differs between boards
 * — a lane partition, two stores summed, a settings catalogue — and reading it here would mean this
 * module knowing what a row is.
 */
export function tabPlaces<K extends string>(table: PlaceTable<K>, count: (key: K) => number): TabPlace<K>[] {
	return table.keys.map((key) => ({ key, label: placeLabel(table, key), count: count(key) }));
}
