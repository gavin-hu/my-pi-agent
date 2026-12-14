/**
 * The arithmetic the panel's frame is built from: the display entries per
 * section and their focus keys, one navigation key's cursor move, the chrome the
 * three sections share, and the one height they agree on.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { ListCursor } from "@gavin-hu/pi-bytefly/lib/surface/tui/cursor.ts";
import { tabRow } from "@gavin-hu/pi-bytefly/lib/surface/tui/strip.ts";
import { ROLE_SGR, coloringTheme, fakeTheme, roleSgrTheme } from "../../../../../test/helpers/fakes.ts";
import { enabledItem, pathRow, TEAM_INSTALLED } from "../../../../../test/helpers/fixtures/panel.ts";
import { settingsSnapshot, settingView } from "../../../../../test/helpers/fixtures/settings.ts";
import { resourceKey } from "../picker/resources.ts";
import { attentionSegments } from "./format.ts";
import { buildPanelModel } from "./join.ts";
import { MAX_SETTING_ROWS, settingViews } from "./settings.ts";
import { panelPlaces } from "./tabs.ts";
import { SCOPE_ENTRY, SCOPE_KEY, entriesOf, entryKey, isSelectable, nextRow, settingEntries } from "./tui/entries.ts";
import { clampSelection, firstRow, lastRow, moveRows, retainFocus } from "./tui/nav.ts";
import { groupLine } from "./tui/list-view.ts";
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
		const entries = settingEntries(settingViews(settingsSnapshot(), "global"), TEAM_INSTALLED);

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
	test("draws the tab row with counts and the active tab accented, and nothing else", () => {
		// A real SGR per role, not a bracket marker: the row fits itself in plain columns, and a
		// marker made of text would be counted as width by every fit this row does.
		const counts = { extensions: 10, skills: 2, settings: 12 };
		const line = tabRow(roleSgrTheme, 100, panelPlaces(counts), "settings") ?? "";
		const plain = tabRow(fakeTheme, 100, panelPlaces(counts), "settings") ?? "";

		expect(line).toContain(`${ROLE_SGR.other}Extensions`);
		expect(line).toContain(`${ROLE_SGR.accent}Settings`);
		expect(plain).toContain("Settings 12");
		expect(visibleWidth(plain)).toBeLessThanOrEqual(100);
		// No scope chip and no filter chip: the scope is a row of the Settings list.
		expect(plain).not.toContain("scope:");
		expect(plain).not.toContain("/");
	});

	test("drops a whole section, not half of one, on a narrow terminal", () => {
		const counts = { extensions: 10, skills: 2, settings: 12 };
		const line = tabRow(fakeTheme, 30, panelPlaces(counts), "extensions") ?? "";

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
