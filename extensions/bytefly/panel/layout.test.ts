/**
 * The arithmetic the panel's frame is built from: the display entries per
 * section and their focus keys, one navigation key's cursor move, the chrome the
 * three sections share, and the one height they agree on.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { ListCursor } from "../../../lib/tui/cursor.ts";
import { ROLE_SGR, coloringTheme, fakeTheme, roleSgrTheme } from "../../../test/helpers/fakes.ts";
import { enabledItem, pathRow, pendingWrite } from "../../../test/helpers/fixtures/panel.ts";
import { settingsSnapshot, settingView } from "../../../test/helpers/fixtures/settings.ts";
import { attentionSegments } from "./format.ts";
import { buildPanelModel } from "./join.ts";
import { resourceKey } from "../picker/resources.ts";
import { MAX_SETTING_ROWS, settingViews } from "./settings.ts";
import { entriesOf, entryKey, isSelectable, nextRow, selectableRange, settingEntries } from "./tui/entries.ts";
import {
	BODY_START,
	FRAME_ROWS,
	detailRows,
	groupLine,
	headerLine,
	noticeLine,
	panelFrame,
	savedLine,
	tabsLine,
	totalRows,
} from "./tui/frame.ts";
import { clampSelection, firstRow, lastRow, moveRows, retainFocus } from "./tui/nav.ts";
import { projectNote, settingRow } from "./tui/settings-view.ts";
import { isWide } from "./tui/panes.ts";

describe("panel entries", () => {
	test("interleaves group headings and rows in model order", () => {
		const model = buildPanelModel({
			items: [pathRow("/agent/extensions/a.ts"), enabledItem("plan")],
			agentDir: "/agent",
		});
		const entries = entriesOf(model);

		expect(entries.map((entry) => entry.kind)).toEqual(["group", "row", "group", "row"]);
		expect(entries[1] && entryKey(entries[1])).toBe(resourceKey(enabledItem("plan")));
		expect(entries[3] && entryKey(entries[3])).toBe("auto:/agent/extensions/a.ts");
	});

	test("groups the Settings list under its five headings, in catalogue order", () => {
		const entries = settingEntries(settingViews(settingsSnapshot(), "global"));

		expect(entries.filter((entry) => entry.kind === "group").map((entry) => entry.label)).toEqual([
			"Setup",
			"Notifications",
			"Session",
			"Board",
			"Team",
		]);
		expect(entries.filter((entry) => entry.kind === "setting")).toHaveLength(MAX_SETTING_ROWS);
		expect(entryKey(entries[1])).toBe("byteflyUi");
		expect(entryKey(entries.at(-1))).toBe("team.teammates");
	});

	test("marks only rows selectable and skips headings when stepping", () => {
		const entries = entriesOf(
			buildPanelModel({
				items: [pathRow("/agent/extensions/a.ts"), enabledItem("plan")],
				agentDir: "/agent",
			}),
		);

		expect(isSelectable(entries[0])).toBe(false);
		expect(isSelectable(entries[1])).toBe(true);
		expect(nextRow(entries, 0, 1)).toBe(1);
		expect(nextRow(entries, 1, 1)).toBe(3);
		expect(nextRow(entries, 1, -1)).toBeUndefined();
		expect(nextRow(entries, 3, 1)).toBeUndefined();
	});

	test("counts a window in selectable rows, not display entries", () => {
		const entries = entriesOf(
			buildPanelModel({
				items: [pathRow("/agent/extensions/a.ts"), enabledItem("plan")],
				agentDir: "/agent",
			}),
		);

		expect(selectableRange(entries, { start: 0, end: 2 })).toEqual({ start: 0, end: 1, total: 2 });
		expect(selectableRange(entries, { start: 2, end: 4 })).toEqual({ start: 1, end: 2, total: 2 });
		expect(selectableRange(entries, { start: 0, end: 4 })).toEqual({ start: 0, end: 2, total: 2 });
	});
});

describe("panel cursor arithmetic", () => {
	const model = buildPanelModel({
		items: [enabledItem("alpha"), pathRow("/agent/extensions/a.ts"), enabledItem("zulu")],
		agentDir: "/agent",
	});
	const entries = entriesOf(model);
	const cursor = (): ListCursor => new ListCursor(() => {});

	test("finds the first and last selectable row", () => {
		expect(firstRow(entries)).toBe(1);
		expect(lastRow(entries)).toBe(entries.length - 1);
		expect(firstRow([{ kind: "group", key: "g", label: "g", count: 0 }])).toBeUndefined();
		expect(lastRow([{ kind: "group", key: "g", label: "g", count: 0 }])).toBeUndefined();
	});

	test("keeps the focus on the same key across a rebuild", () => {
		const list = cursor();
		list.selected = 0;
		const remembered = entryKey(entries[4]);
		retainFocus(entries, list, remembered);
		expect(entryKey(entries[list.selected])).toBe(remembered);

		// A row that is already focused is left alone.
		const rowKey = entryKey(entries[1]);
		list.selected = 1;
		retainFocus(entries, list, "missing");
		expect(entryKey(entries[list.selected])).toBe(rowKey);
	});

	test("clamps to the nearest row above, then below", () => {
		const list = cursor();

		list.selected = 3;
		clampSelection(entries, list);
		expect(list.selected).toBe(2);

		list.selected = 0;
		clampSelection(entries, list);
		expect(list.selected).toBe(1);

		list.selected = entries.length + 5;
		clampSelection(entries, list);
		expect(list.selected).toBe(entries.length - 1);
	});

	test("moves by rows while skipping headings and clamping at the end", () => {
		const list = cursor();
		list.selected = 1;
		moveRows(entries, list, 1);
		expect(list.selected).toBe(2);

		moveRows(entries, list, 99);
		expect(list.selected).toBe(lastRow(entries)!);

		const before = list.selected;
		moveRows(entries, list, 0);
		expect(list.selected).toBe(before);
	});
});

describe("panel frame arithmetic", () => {
	test("reads terminal rows from a number or a getter and rejects nonsense", () => {
		expect(totalRows(24)).toBe(24);
		expect(totalRows(() => 40)).toBe(40);
		for (const bad of [undefined, 0, -1, Number.NaN]) expect(totalRows(bad)).toBeUndefined();
	});

	test("sizes the bottom pane from the free height", () => {
		expect(detailRows(false, undefined)).toBe(3);
		expect(detailRows(true, undefined)).toBe(8);
		expect(detailRows(false, 24)).toBe(3);
		expect(detailRows(true, 24)).toBe(14);
		expect(detailRows(false, 10)).toBe(0);
		expect(detailRows(true, 10)).toBe(0);
		expect(detailRows(false, 11)).toBe(1);
	});

	test("matches the body offset the click mapping relies on", () => {
		expect(BODY_START).toBe(3);
		expect(FRAME_ROWS).toBe(6);
	});

	test("draws the header rule with the attention at its right edge", () => {
		const colored = headerLine(coloringTheme, 80, "Bytefly", [
			{ text: "1 missing", color: "bad" },
			{ text: "unsaved changes", color: "warn" },
		]);
		const plain = headerLine(fakeTheme, 80, "Bytefly", [
			{ text: "1 missing", color: "bad" },
			{ text: "unsaved changes", color: "warn" },
		]);

		expect(colored).toContain("[accent]Bytefly");
		expect(colored).toContain("[error]1 missing");
		expect(colored).toContain("[warning]unsaved changes");
		expect(visibleWidth(plain)).toBe(80);
		// The attention sits at the edge, after the fill rather than instead of it.
		expect(plain.endsWith("unsaved changes")).toBe(true);
		expect(plain.startsWith("Bytefly")).toBe(true);
	});

	test("drops the whole attention line rather than half a word on a narrow terminal", () => {
		const narrow = headerLine(fakeTheme, 16, "Bytefly", [{ text: "1 missing", color: "bad" }]);
		const fits = headerLine(fakeTheme, 24, "Bytefly", [{ text: "1 missing", color: "bad" }]);

		expect(narrow).toContain("Bytefly");
		expect(narrow).not.toContain("missing");
		expect(visibleWidth(narrow)).toBe(16);
		// 20 columns of rule and attention fit in 24, so the statement is kept whole.
		expect(fits).toContain("1 missing");
		expect(visibleWidth(fits)).toBeLessThanOrEqual(24);
	});

	test("draws the tab row with counts, the active tab accented, and the write scope", () => {
		// A real SGR per role, not a bracket marker: the row fits itself in plain columns, and a
		// marker made of text would be counted as width by every fit this row does.
		const line = tabsLine(
			roleSgrTheme,
			100,
			"settings",
			{ extensions: 10, skills: 2, settings: 12 },
			{
				scope: "Global",
			},
		);
		const plain = tabsLine(
			fakeTheme,
			100,
			"settings",
			{ extensions: 10, skills: 2, settings: 12 },
			{
				scope: "Global",
			},
		);

		expect(line).toContain(`${ROLE_SGR.other}Extensions`);
		expect(line).toContain(`${ROLE_SGR.accent}Settings`);
		expect(plain).toContain("Settings 12");
		expect(line).toContain(`${ROLE_SGR.other}scope: Global`);
		expect(visibleWidth(plain)).toBe(100);
		// The scope is the right-hand cell, so the tabs stay left-aligned under the title.
		expect(plain.trimEnd().endsWith("scope: Global")).toBe(true);
	});

	test("shows the filter chips between the tabs and the scope", () => {
		const plain = tabsLine(
			fakeTheme,
			120,
			"extensions",
			{ extensions: 10, skills: 2, settings: 12 },
			{
				chips: [
					{ text: "/workt", color: "meta" },
					{ text: "needs attention", color: "warn" },
				],
				scope: "Project",
			},
		);
		const warnChip = tabsLine(
			coloringTheme,
			200,
			"extensions",
			{ extensions: 10, skills: 2, settings: 12 },
			{
				chips: [{ text: "needs attention", color: "warn" }],
				scope: "Project",
			},
		);

		expect(plain).toContain("/workt");
		expect(warnChip).toContain("[warning]needs attention");
		expect(plain).toContain("scope: Project");
		// The chips sit between the tabs and the scope, not after it.
		expect(plain.indexOf("/workt")).toBeLessThan(plain.indexOf("scope: Project"));
		expect(visibleWidth(plain)).toBe(120);
	});

	test("sanitizes a group heading and clips it to the width", () => {
		const line = groupLine(fakeTheme, 40, { label: "bad\u001b[31mgroup", count: 12 });

		expect(line).toContain("group");
		expect(line).toContain("(12)");
		expect(line).not.toContain("\u001b");
		expect(visibleWidth(line)).toBeLessThanOrEqual(40);
	});

	test("clips a notice like the hint it replaces", () => {
		const line = noticeLine(fakeTheme, 24, `refused: ${"a path ".repeat(10)}`);

		expect(line).toContain("refused");
		expect(visibleWidth(line)).toBeLessThanOrEqual(24);
	});

	test("adds the saved marker only after a change", () => {
		expect(savedLine(fakeTheme, 80, undefined)).toEqual([]);
		const line = savedLine(coloringTheme, 80, pendingWrite())[0];
		expect(line).toContain("[warning]Pending off → on, saved, not applied");
		expect(visibleWidth(line ?? "")).toBeLessThanOrEqual(80);
	});

	test("says the same thing about the whole set whatever the list is narrowed to", () => {
		const model = buildPanelModel({
			items: [enabledItem("alpha")],
			agentDir: "/agent",
		});

		expect(attentionSegments({ rows: 1, off: 0 }, 0).map((one) => one.text)).toEqual(["all clear"]);
		expect(attentionSegments({ rows: 1, off: 1 }, 2).map((one) => one.text)).toEqual(["1 off", "2 pending"]);
		expect(model.rows).toHaveLength(1);
	});
});

describe("the one height the sections share", () => {
	const entries = (count: number) =>
		Array.from({ length: count }, () => ({
			kind: "setting" as const,
			setting: settingViews(settingsSnapshot(), "global")[0]!,
		}));

	const frame = (options: {
		rows: number | undefined;
		width: number;
		entries: ReturnType<typeof entries>;
		tallest: number;
		side?: boolean;
	}): string[] =>
		panelFrame({
			theme: fakeTheme,
			viewportRows: options.rows,
			cursor: new ListCursor(() => {}),
			width: options.width,
			header: "Bytefly",
			tabs: "tabs",
			entries: options.entries,
			detail: ["detail"],
			hint: "hint",
			emptyLabel: "none",
			tallest: options.tallest,
			side: options.side === true ? (rows) => Array.from({ length: rows }, () => "side") : undefined,
			draw: () => "row",
		}).lines;

	test("pads a short section to the tallest one, so the frame never resizes", () => {
		const short = frame({ rows: 24, width: 120, entries: entries(2), tallest: 16, side: true });
		const tall = frame({ rows: 24, width: 120, entries: entries(16), tallest: 16, side: true });

		expect(short).toHaveLength(tall.length);
		expect(short).toHaveLength(FRAME_ROWS + 16);
		// The padding is blank body rows, so the list's own content is unchanged.
		expect(short.filter((line) => line === "").length).toBeGreaterThan(1);
	});

	test("keeps the frame inside the terminal at every width and height", () => {
		for (const rows of [8, 12, 24, 40]) {
			for (const width of [46, 80, 120]) {
				const lines = frame({ rows, width, entries: entries(16), tallest: 16, side: isWide(width) });
				expect(lines.length).toBeLessThanOrEqual(rows);
				for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
			}
		}
	});

	test("scrolls a section longer than the shared height and says so", () => {
		const lines = frame({ rows: 24, width: 120, entries: entries(40), tallest: 16, side: true });

		expect(lines).toHaveLength(FRAME_ROWS + 16);
		expect(lines.some((line) => line.includes("showing"))).toBe(true);
	});
});

/**
 * The fit the settings page claims.
 *
 * `docs/extensions/bytefly.md` says the catalogue is capped at a row count so the screen fits a
 * terminal. That claim is arithmetic over `FRAME_ROWS`, `detailBlockRows` and `tallestBody`, so it
 * is measured here on the catalogue itself rather than on a fixture: the numbers the page quotes
 * are the numbers this case asserts, and a layout change that moves them fails here before the
 * page goes stale.
 */
describe("the terminal the settings page fits", () => {
	/** The Settings list as the screen draws it — the real catalogue, headings included. */
	const catalogue = (): PanelEntry[] => settingEntries(settingViews(settingsSnapshot(), "project"));

	/**
	 * One real Settings frame, in the worst case the screen can be in: the Project note above the
	 * list and a full focused-row block under it.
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
	 * The smallest height at which the list stops scrolling, found by drawing it: the body is the
	 * list plus the note once nothing is being hidden, so a shorter body is a scrolled list. The
	 * range row names the group it starts in rather than `showing`, so the body height is the
	 * honest test and the row's words are not.
	 */
	function fitHeight(width: number): number {
		const needed = catalogue().length + 1;
		for (let rows = 1; rows <= 60; rows += 1) {
			if (drawSettings(width, rows).bodyRows >= needed) return rows;
		}
		throw new Error(`the settings list never stops scrolling at ${width} columns`);
	}

	test("keeps the frame inside a 30-row terminal while the list scrolls", () => {
		for (const width of [120, 80]) expect(drawSettings(width, 30).lines.length).toBeLessThanOrEqual(30);
	});

	test("stops scrolling at the height the page quotes", () => {
		expect(catalogue()).toHaveLength(21);
		expect({ wide: fitHeight(120), column: fitHeight(80) }).toEqual({ wide: 29, column: 33 });
	});
});

describe("the marked settings row", () => {
	const snapshot = settingsSnapshot({ app: { quietStartup: true, theme: "bytefly-dark" } });

	test("draws an app row as read-only, tagged with the file it is written to", () => {
		const project = settingView(snapshot, "project", "byteflyUi");
		const line = settingRow(coloringTheme, 80, project, false, undefined, 14);

		expect(projectNote(fakeTheme, 80, "/agent/settings.json")).toContain(
			"Global rows are written to /agent/settings.json",
		);
		expect(project.readOnly).toBe(true);
		expect(line).toContain("On · Global");
		expect(line).toContain("[dim]");
		expect(line).not.toContain("◼");

		// At 40 columns the tag gives way, so the row still answers with its value.
		const narrow = settingRow(fakeTheme, 40, project, false, undefined, 23);
		expect(narrow).toContain("On");
		expect(narrow).not.toContain("· Global");
		expect(visibleWidth(narrow)).toBeLessThanOrEqual(40);

		// Global scope is where the row can be changed: a checkbox and no tag.
		const global = settingRow(fakeTheme, 80, settingView(snapshot, "global", "byteflyUi"), false, undefined, 14);
		expect(global).toContain("◼");
		expect(global).not.toContain("· Global");
	});
});
