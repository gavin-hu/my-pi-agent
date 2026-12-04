/**
 * The terminal the Settings page claims to fit.
 *
 * `docs/extensions/bytefly.md` says the catalogue is capped at a row count so the screen fits a
 * terminal. That claim is arithmetic — `FRAME_ROWS` plus the detail block plus the Project note,
 * against `tallestBody` — so it is measured here on the catalogue itself rather than on a
 * fixture: the numbers the page quotes are the numbers this suite asserts, and a layout or
 * catalogue change that moves them fails here before the page goes stale.
 *
 * Its own suite rather than a case in `layout.test.ts`, because it is not the entries' arithmetic
 * or the cursor's: it is the one contract between the page's prose and the frame.
 */

import { describe, expect, test } from "bun:test";
import { ListCursor } from "../../../lib/tui/cursor.ts";
import { fakeTheme } from "../../../test/helpers/fakes.ts";
import { settingsSnapshot } from "../../../test/helpers/fixtures/settings.ts";
import { settingViews } from "./settings.ts";
import { settingEntries } from "./tui/entries.ts";
import { panelFrame } from "./tui/frame.ts";
import { isWide } from "./tui/panes.ts";
import { projectNote } from "./tui/settings-view.ts";

/** The Settings list as the screen draws it — the real catalogue, headings included. */
function catalogue() {
	return settingEntries(settingViews(settingsSnapshot(), "project"));
}

/**
 * One real Settings frame, in the worst case the screen can be in: the Project note above the
 * list and a full focused-row block under it. The frame itself drops the block in the wide
 * layout, where it lives in the side pane, so this mirrors the component rather than guessing.
 */
function drawSettings(width: number, viewportRows: number) {
	const entries = catalogue();
	return panelFrame({
		theme: fakeTheme,
		viewportRows,
		cursor: new ListCursor(() => {}),
		width,
		header: "Bytefly",
		tabs: "tabs",
		entries,
		note: projectNote(fakeTheme, width, "/agent/settings.json"),
		detail: ["detail", "detail", "detail"],
		hint: "hint",
		emptyLabel: "none",
		tallest: entries.length + 1,
		side: isWide(width) ? (count: number) => Array.from({ length: count }, () => "side") : undefined,
		draw: () => "row",
	});
}

/**
 * The smallest terminal height at which the list stops scrolling, found by drawing it: once
 * nothing is hidden the body is the list plus the note, so a shorter body is a scrolled list.
 * The range row names the group it starts in rather than `showing`, so the body height is the
 * honest test and the row's words are not.
 */
function fitHeight(width: number): number {
	const needed = catalogue().length + 1;
	for (let rows = 1; rows <= 60; rows += 1) {
		if (drawSettings(width, rows).bodyRows >= needed) return rows;
	}
	throw new Error(`the settings list never stops scrolling at ${width} columns`);
}

describe("the terminal the settings page fits", () => {
	test("keeps the frame inside a 30-row terminal while the list scrolls", () => {
		for (const width of [120, 80]) expect(drawSettings(width, 30).lines.length).toBeLessThanOrEqual(30);
	});

	test("stops scrolling at the height the page quotes", () => {
		expect(catalogue()).toHaveLength(21);
		expect({ wide: fitHeight(120), column: fitHeight(80) }).toEqual({ wide: 29, column: 33 });
	});
});
