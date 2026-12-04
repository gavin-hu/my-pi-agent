/**
 * Where a click lands on `/bytefly`, as one answer for the whole frame.
 *
 * The component used to do this by hand — `event.y - (BODY_START + (noteShown ? 1 : 0))`
 * for a row, and nothing at all for the tab row, the scope chip or a checkbox cell, so
 * those three clicks fell through as "select whatever row sits at that height". One pure
 * function answers all of them: a hit is data, and the component maps each kind onto a
 * verb it already has, so the pointer cannot invent behaviour the keyboard lacks.
 *
 * The tab boxes come from `tabRanges`, which reads the same layout `tabsLine` paints, so
 * a box cannot drift from what is on screen. The body's first row and the tab row's own
 * height come from `frame.ts` rather than being restated here.
 *
 * Pure: numbers in, a hit or `undefined` out.
 */

import type { PanelSection } from "../types.ts";
import { BODY_START, type TabRanges } from "./frame.ts";

/** The frame row the tab row is drawn on: the header leads it, a blank line follows it. */
export const TAB_ROW = 1;

/**
 * The column a row's enable box occupies.
 *
 * `listRow` draws `<2-column marker><leading + space><glyph + space><label>`, and the
 * panel passes `checkbox(...)` — or a blank, for a row with no enable pattern — as that
 * leading cell, so the box is the first column after the marker on every row. A case in
 * `hit.test.ts` asserts the rendered box sits here, so a grammar change fails there
 * rather than silently missing every click.
 */
export const BOX_COLUMN = 2;

/** What a click landed on. */
export type PanelHit =
	| {
			kind: "row";
			/** The entry's index in the list the frame drew. */
			index: number;
			/** Whether the click was on the enable box rather than somewhere else in the row. */
			checkbox: boolean;
	  }
	| { kind: "tab"; section: PanelSection }
	| { kind: "scope" };

/** The frame as the last render drew it, and the click in it. */
export interface HitInput {
	x: number;
	y: number;
	/** The width the frame was drawn at. */
	width: number;
	/** Whether the project note took a body row, so the list starts one row lower. */
	noteShown: boolean;
	/** The visible window of entries: `start` is the first drawn entry, `end` the one past the last. */
	window: { start: number; end: number };
	/** The tab row's boxes, from `tabRanges` at the same width and options. */
	tabs: TabRanges;
}

/** What a click at `{x, y}` hit, or `undefined` for the frame's own rows. */
export function hitTest(input: HitInput): PanelHit | undefined {
	const { x, y } = input;
	if (x < 0 || y < 0 || x >= input.width) return undefined;

	if (y === TAB_ROW) {
		for (const tab of input.tabs.tabs) {
			if (x >= tab.start && x < tab.end) return { kind: "tab", section: tab.section };
		}
		const scope = input.tabs.scope;
		if (scope !== undefined && x >= scope.start && x < scope.end) return { kind: "scope" };
		return undefined;
	}

	const rows = Math.max(0, input.window.end - input.window.start);
	const line = y - (BODY_START + (input.noteShown ? 1 : 0));
	if (line < 0 || line >= rows) return undefined;
	return { kind: "row", index: input.window.start + line, checkbox: x === BOX_COLUMN };
}
