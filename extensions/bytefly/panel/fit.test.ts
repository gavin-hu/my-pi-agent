/**
 * The terminal the Settings page claims to fit.
 *
 * `docs/extensions/bytefly.md` says the catalogue is capped at a row count so the screen fits a
 * terminal. That claim is arithmetic — the frame's nine rows of chrome against `tallestBody` —
 * so it is measured here on the catalogue itself rather than on a fixture: the numbers the page
 * quotes are the numbers this suite asserts, and a layout or catalogue change that moves them
 * fails here before the page goes stale.
 *
 * Its own suite rather than a case in `layout.test.ts`, because it is not the entries' arithmetic
 * or the cursor's: it is the one contract between the page's prose and the frame.
 */

import { describe, expect, test } from "bun:test";
import { ListCursor } from "../../../lib/surface/tui/cursor.ts";
import { fakeTheme } from "../../../test/helpers/fakes.ts";
import { settingsSnapshot } from "../../../test/helpers/fixtures/settings.ts";
import { settingViews } from "./settings.ts";
import { SCOPE_ENTRY, settingEntries } from "./tui/entries.ts";
import { panelFrame, panelRows } from "./tui/frame.ts";

/** The Settings list as the screen draws it — the scope row, then the real catalogue. */
function entries() {
	return [SCOPE_ENTRY, ...settingEntries(settingViews(settingsSnapshot(), "project"))];
}

/** One real Settings frame, at the width and terminal height it is asked for. */
function drawSettings(width: number, terminalRows: number) {
	const list = entries();
	return panelFrame({
		theme: fakeTheme,
		viewportRows: panelRows(terminalRows),
		cursor: new ListCursor(() => {}),
		width,
		header: "Bytefly",
		tabs: "tabs",
		entries: list,
		facts: ["fact", "fact"],
		hint: "hint",
		empty: { label: "none" },
		tallest: list.length,
		draw: () => "row",
	});
}

/**
 * The smallest terminal height at which the list stops scrolling, found by drawing it: the
 * screen has one layout at every width, so the answer is the same one at every width, which is
 * itself worth asserting. The range row names the group it starts in rather than `showing`, so
 * the body height is the honest test and the row's words are not.
 */
function fitHeight(width: number): number {
	const needed = entries().length;
	for (let rows = 1; rows <= 60; rows += 1) {
		if (drawSettings(width, rows).bodyRows >= needed) return rows;
	}
	throw new Error(`the settings list never stops scrolling at ${width} columns`);
}

describe("the terminal the settings page fits", () => {
	test("keeps the frame inside the rows a 30-row terminal leaves it", () => {
		for (const width of [120, 80, 60])
			expect(drawSettings(width, 30).lines.length).toBeLessThanOrEqual(panelRows(30)!);
	});

	test("stops scrolling at the height the page quotes", () => {
		expect(entries()).toHaveLength(22);
		// The page quotes the terminal, not the frame: the frame's nine chrome rows, the list's
		// twenty-two, and the two rows the footer under it keeps.
		expect({ wide: fitHeight(120), column: fitHeight(80) }).toEqual({ wide: 33, column: 33 });
	});
});
