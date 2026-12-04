/**
 * Where a click lands, and the column a row's enable box occupies.
 *
 * The tab boxes are read from `tabRanges`, which is the same layout `tabsLine` paints,
 * so these cases are also the guard against a hit box drifting from what is drawn: the
 * expected columns are the ones the rendered row puts the names on.
 */

import { describe, expect, test } from "bun:test";
import { GLYPHS } from "../../../lib/tui/glyphs.ts";
import { fakeTheme } from "../../../test/helpers/fakes.ts";
import { enabledItem } from "../../../test/helpers/fixtures/panel.ts";
import { buildPanelModel } from "./join.ts";
import { entriesOf } from "./tui/entries.ts";
import { BOX_COLUMN, hitTest, TAB_ROW } from "./tui/hit.ts";
import { resourceRow } from "./tui/list-view.ts";
import { tabRanges, tabsLine } from "./tui/frame.ts";

const counts = { extensions: 8, skills: 3, settings: 4 };
const tabs = (width: number) => tabRanges(width, counts, { scope: "Project" });

/** One click, at the frame the component would have drawn. */
const click = (x: number, y: number, width: number, noteShown = false, entries = 4) =>
	hitTest({ x, y, width, noteShown, window: { start: 2, end: 2 + entries }, tabs: tabs(width) });

describe("the tab row's hit boxes", () => {
	test("land on the names the row drew, not on a second guess", () => {
		const line = tabsLine(fakeTheme, 120, "extensions", counts, { scope: "Project" });
		const ranges = tabs(120);

		for (const tab of ranges.tabs) {
			const label = tab.section === "extensions" ? "Extensions" : tab.section === "skills" ? "Skills" : "Settings";
			// The name starts inside the box and the box ends where the row's text stops.
			expect(line.slice(tab.start, tab.end)).toContain(label);
			expect(click(tab.start, TAB_ROW, 120)).toEqual({ kind: "tab", section: tab.section });
		}
		// The separator between two names belongs to neither.
		expect(click(ranges.tabs[0]!.end, TAB_ROW, 120)).toBeUndefined();
	});

	test("put the scope chip at the right edge, and only while it was drawn", () => {
		const wide = tabs(120);
		expect(wide.scope).toBeDefined();
		expect(click(wide.scope!.start, TAB_ROW, 120)).toEqual({ kind: "scope" });
		expect(click(wide.scope!.end - 1, TAB_ROW, 120)).toEqual({ kind: "scope" });
		expect(click(wide.scope!.end, TAB_ROW, 120)).toBeUndefined();

		// At 28 columns the scope is dropped and a section gave way, so neither the edge the
		// chip would have had nor the `…` that replaced the section is a target.
		const narrow = tabs(28);
		expect(narrow.scope).toBeUndefined();
		expect(click(25, TAB_ROW, 28)).toBeUndefined();
		expect(click(27, TAB_ROW, 28)).toBeUndefined();
	});
});

describe("a click in the body", () => {
	test("reads the row's index from the window, not from the screen", () => {
		expect(click(10, 3, 120)).toEqual({ kind: "row", index: 2, checkbox: false });
		expect(click(10, 4, 120)).toEqual({ kind: "row", index: 3, checkbox: false });
		// Below the last drawn row, and above the first.
		expect(click(10, 3 + 4, 120)).toBeUndefined();
		expect(click(10, 2, 120)).toBeUndefined();
	});

	test("lets the project note push the list down a row", () => {
		expect(click(10, 3, 120, true)).toBeUndefined();
		expect(click(10, 4, 120, true)).toEqual({ kind: "row", index: 2, checkbox: false });
	});

	test("reads the enable box in the column listRow draws it", () => {
		const rows = entriesOf(buildPanelModel({ items: [enabledItem("plan")], agentDir: "/agent" })).filter(
			(entry) => entry.kind === "row",
		);
		const row = rows[0];
		if (row?.kind !== "row") throw new Error("expected a resource row");

		const drawn = resourceRow(fakeTheme, 60, row.row, true, 0);
		expect(drawn.indexOf(GLYPHS.boxOn)).toBe(BOX_COLUMN);
		expect(click(BOX_COLUMN, 3, 120)).toMatchObject({ kind: "row", checkbox: true });
		expect(click(BOX_COLUMN + 1, 3, 120)).toMatchObject({ kind: "row", checkbox: false });
	});

	test("selects nothing on the frame's own rows", () => {
		expect(click(10, 0, 120)).toBeUndefined();
		expect(click(-1, 3, 120)).toBeUndefined();
		expect(click(120, 3, 120)).toBeUndefined();
	});
});
