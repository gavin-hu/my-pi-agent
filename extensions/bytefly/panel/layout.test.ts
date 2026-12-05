/**
 * The arithmetic the panel's frame is built from: the display entries per
 * section and their focus keys, one navigation key's cursor move, the chrome the
 * three sections share, and the one height they agree on.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { ListCursor } from "../../../lib/surface/tui/cursor.ts";
import { ROLE_SGR, coloringTheme, fakeTheme, roleSgrTheme } from "../../../test/helpers/fakes.ts";
import { enabledItem, pathRow } from "../../../test/helpers/fixtures/panel.ts";
import { settingsSnapshot, settingView } from "../../../test/helpers/fixtures/settings.ts";
import { resourceKey } from "../picker/resources.ts";
import { FOOTER_ROWS } from "../footer/render/lines.ts";
import { attentionSegments } from "./format.ts";
import { buildPanelModel } from "./join.ts";
import { MAX_SETTING_ROWS, settingViews } from "./settings.ts";
import { panelTitle, tabEmpty, tabStrip } from "./tabs.ts";
import {
	SCOPE_ENTRY,
	SCOPE_KEY,
	entriesOf,
	entryKey,
	isSelectable,
	nextRow,
	selectableRange,
	settingEntries,
} from "./tui/entries.ts";
import { groupLine, headerLine, noticeLine, panelFrame, panelRows } from "./tui/frame.ts";
import { clampSelection, firstRow, lastRow, moveRows, retainFocus } from "./tui/nav.ts";
import { settingRow } from "./tui/settings-view.ts";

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

	test("marks the scope row as a selectable entry above the catalogue", () => {
		// It is screen state, not a preference: no heading, no file, and its own key.
		expect(SCOPE_ENTRY.kind).toBe("scope");
		expect(isSelectable(SCOPE_ENTRY)).toBe(true);
		expect(entryKey(SCOPE_ENTRY)).toBe(SCOPE_KEY);
		expect(SCOPE_KEY).not.toBe("byteflyUi");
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

describe("panel chrome", () => {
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

	test("names the place in the title rule and keeps the attention beside it until 41 columns", () => {
		const attention = [{ text: "2 off · 1 pending", color: "warn" as const }];
		const roomy = headerLine(fakeTheme, 80, panelTitle("extensions"), attention);
		const tight = headerLine(fakeTheme, 41, panelTitle("extensions"), attention);
		const narrow = headerLine(fakeTheme, 40, panelTitle("extensions"), attention);

		expect(roomy).toContain("Bytefly · Extensions");
		expect(roomy).toContain("1 pending");
		expect(tight).toContain("1 pending");
		// Below 41 the two sides cannot share the row, so the attention goes whole and the
		// place stays named: the title is the one mark that survives the strip's own drop.
		expect(narrow).toContain("Bytefly · Extensions");
		expect(narrow).not.toContain("pending");
		expect(visibleWidth(narrow)).toBe(40);
	});

	test("draws the tab row with counts and the active tab accented, and nothing else", () => {
		// A real SGR per role, not a bracket marker: the row fits itself in plain columns, and a
		// marker made of text would be counted as width by every fit this row does.
		const line = tabStrip(roleSgrTheme, 100, "settings", { extensions: 10, skills: 2, settings: 12 });
		const plain = tabStrip(fakeTheme, 100, "settings", { extensions: 10, skills: 2, settings: 12 });

		expect(line).toContain(`${ROLE_SGR.other}Extensions`);
		expect(line).toContain(`${ROLE_SGR.accent}Settings`);
		expect(plain).toContain("Settings 12");
		expect(visibleWidth(plain)).toBeLessThanOrEqual(100);
		// No scope chip and no filter chip: the scope is a row of the Settings list.
		expect(plain).not.toContain("scope:");
		expect(plain).not.toContain("/");
	});

	test("drops a whole section, not half of one, on a narrow terminal", () => {
		const line = tabStrip(fakeTheme, 30, "extensions", { extensions: 10, skills: 2, settings: 12 });

		expect(line).toContain("Extensions 10");
		expect(line).toContain("Skills 2");
		expect(line).toContain("…");
		expect(line).not.toContain("Settings");
		expect(visibleWidth(line)).toBeLessThanOrEqual(30);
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
	}) =>
		panelFrame({
			theme: fakeTheme,
			// `rows` is a terminal height, so the frame is drawn in the slot the dock leaves it.
			viewportRows: options.rows === undefined ? undefined : panelRows(options.rows),
			cursor: new ListCursor(() => {}),
			width: options.width,
			header: "Bytefly",
			tabs: "tabs",
			entries: options.entries,
			facts: ["fact", "fact"],
			hint: "hint",
			empty: { label: "none" },
			tallest: options.tallest,
			draw: () => "row",
		}).lines;

	test("pads a short section to the tallest one, so the frame never resizes", () => {
		const short = frame({ rows: 24, width: 120, entries: entries(2), tallest: 16 });
		const tall = frame({ rows: 24, width: 120, entries: entries(16), tallest: 16 });

		expect(short).toHaveLength(tall.length);
		// Nine rows of chrome — the title, the tabs, the fact block and the footer — and no more:
		// the panel stops two rows short of the terminal, where the dock's footer begins.
		expect(short).toHaveLength(panelRows(24)!);
		// The padding is blank body rows, so the list's own content is unchanged.
		expect(short.filter((line) => line === "").length).toBeGreaterThan(1);
	});

	test("holds the fact block open on an empty place, so the frame is one height", () => {
		const populated = frame({ rows: 24, width: 80, entries: entries(2), tallest: 16 });
		const empty = panelFrame({
			theme: fakeTheme,
			viewportRows: panelRows(24),
			cursor: new ListCursor(() => {}),
			width: 80,
			header: panelTitle("skills"),
			tabs: "tabs",
			entries: [],
			facts: [],
			hint: "hint",
			empty: tabEmpty("skills", false),
			tallest: 16,
			draw: () => "row",
		}).lines;

		// Nothing is focused on an empty place, so without the reserved block the dock would
		// shrink by three rows the moment a reader tabs onto one.
		expect(empty).toHaveLength(populated.length);
		expect(empty.some((line) => line.includes("No skills found."))).toBe(true);
		expect(empty.some((line) => line.includes("SKILL.md"))).toBe(true);
	});

	test("keeps the frame inside the terminal at every width and height", () => {
		for (const rows of [8, 12, 24, 40]) {
			for (const width of [46, 80, 120]) {
				const lines = frame({ rows, width, entries: entries(16), tallest: 16 });
				expect({ rows, width, fits: lines.length <= rows }).toEqual({ rows, width, fits: true });
				// A terminal with room for the chrome leaves the footer its own rows: under 12 the
				// frame's nine rows cannot all be promised, and `viewportRows` floors the body at one.
				if (rows >= 12) expect(lines.length).toBeLessThanOrEqual(panelRows(rows)!);
				for (const line of lines) expect(visibleWidth(line)).toBeLessThanOrEqual(width);
			}
		}
	});

	test("fills its slot exactly, and closes on the rule above the footer", () => {
		const rows = 24;
		const lines = frame({ rows, width: 80, entries: entries(40), tallest: 40 });

		// The line this screen used to lose is its last one: the closing rule, on the row just
		// above the footer, with the hint row above it.
		expect(lines).toHaveLength(panelRows(rows)!);
		expect(lines.at(-1)).toContain("─");
		expect(lines.at(-2)).toContain("hint");
	});

	test("passes an unmeasured terminal through, and never asks for no rows", () => {
		expect(panelRows(undefined)).toBeUndefined();
		expect(panelRows(Number.NaN)).toBeUndefined();
		expect(panelRows(25)).toBe(25 - FOOTER_ROWS);
		// A terminal shorter than the bar still leaves the frame its one row.
		expect(panelRows(3)).toBe(1);
	});

	test("sheds the fact block before the body goes under three rows", () => {
		const cramped = frame({ rows: 10, width: 80, entries: entries(16), tallest: 16 });

		expect(cramped.some((line) => line.includes("fact"))).toBe(false);
	});

	test("scrolls a section longer than the shared height and says so", () => {
		const lines = frame({ rows: 24, width: 120, entries: entries(40), tallest: 16 });

		expect(lines).toHaveLength(panelRows(24)!);
		expect(lines.some((line) => /\d+–\d+ of 40/.test(line))).toBe(true);
	});
});

describe("the marked settings row", () => {
	const snapshot = settingsSnapshot({ app: { quietStartup: true, theme: "bytefly-dark" } });

	test("draws an app row as read-only, tagged with the file it is written to", () => {
		const project = settingView(snapshot, "project", "byteflyUi");
		const line = settingRow(coloringTheme, 80, project, false, undefined, 14);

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
