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
import { stripTerminalSequences } from "@earendil-works/pi-tui";
import { buildPanel, enabledItem, TEAM_INSTALLED } from "../../../../../test/helpers/fixtures/panel.ts";
import { settingsSnapshot } from "../../../../../test/helpers/fixtures/settings.ts";
import { settingViews } from "./settings.ts";
import { SCOPE_ENTRY, settingEntries } from "./tui/entries.ts";
import { FOOTER_ROWS } from "../footer/render/lines.ts";

/**
 * The page's arithmetic, not the mount's: `docs/extensions/bytefly.md` quotes a *terminal* height, so
 * the two rows bytefly's bar takes come off here. What the mount does with the registry is
 * `dock.test.ts`'s and the live sweep's subject, not this file's.
 */
/** The Settings list as the screen draws it — the scope row, then the real catalogue. */
function entries() {
	return [SCOPE_ENTRY, ...settingEntries(settingViews(settingsSnapshot(), "project"), TEAM_INSTALLED)];
}

/** One real Settings frame at the width and terminal height it is asked for. */
function drawSettings(width: number, terminalRows: number): string[] {
	const { component } = buildPanel({ items: [], section: "settings", rows: Math.max(1, terminalRows - FOOTER_ROWS) });
	return component.render(width);
}

/**
 * The smallest terminal height at which the list stops scrolling, found by drawing it: the
 * screen has one layout at every width, so the answer is the same one at every width, which is
 * itself worth asserting. The range row names the group it starts in rather than `showing`, so
 * the body height is the honest test and the row's words are not.
 */
function fitHeight(width: number): number {
	const catalogue = settingViews(settingsSnapshot(), "project");
	const last = catalogue[catalogue.length - 1]?.label ?? "";
	for (let rows = 1; rows <= 60; rows += 1) {
		// The list fits when its last row is drawn: the range row is not the test, because the ladder
		// sheds it on a terminal too short to hold both it and three body rows.
		if (stripTerminalSequences(drawSettings(width, rows).join("\n")).includes(last)) return rows;
	}
	throw new Error(`the settings list never stops scrolling at ${width} columns, over ${catalogue.length} rows`);
}

describe("the terminal the settings page fits", () => {
	test("keeps the frame inside the rows a 30-row terminal leaves it", () => {
		for (const width of [120, 80, 60])
			expect(drawSettings(width, 30).length).toBeLessThanOrEqual(Math.max(1, 30 - FOOTER_ROWS));
	});

	test("stops scrolling at the height the page quotes", () => {
		expect(entries()).toHaveLength(22);
		// The page quotes the terminal, not the frame: the frame's nine chrome rows, the list's
		// twenty-two, and the two rows the footer under it keeps.
		expect({ wide: fitHeight(120), column: fitHeight(80) }).toEqual({ wide: 33, column: 33 });
	});
});
