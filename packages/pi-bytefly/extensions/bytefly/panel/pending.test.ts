/**
 * What the screen says about a write that is waiting: the row's verdict, the column
 * that measures it, the header's pair, and the focused row's pane line.
 *
 * `picker/pending.test.ts` holds the sentences and the close; this holds the drawing,
 * because a row that cannot fit the suffix whole must drop it rather than let the line
 * clip it to `· pend…`.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { fakeTheme } from "../../../../../test/helpers/fakes.ts";
import { buildPanel } from "../../../../../test/helpers/fixtures/panel.ts";
import { fakeSettingsSurface, settingsSnapshot } from "../../../../../test/helpers/fixtures/settings.ts";
import { attentionSegments, verdictText } from "./format.ts";
import { settingViews } from "./settings.ts";
import { resourceRow, verdictColumn } from "./tui/list-view.ts";
import { settingRow } from "./tui/settings-view.ts";
import type { PanelRow } from "./types.ts";

/** A row over the plan extension, off in the fixture, with the pending mark on or off. */
const row = (pending: boolean): PanelRow => ({
	key: "auto:/agent/extensions/plan/index.ts",
	item: { path: "/agent/extensions/plan/index.ts", enabled: false } as PanelRow["item"],
	label: "plan",
	group: "auto",
	pending,
});

describe("the row's verdict", () => {
	test("says a changed row is one of the writes waiting", () => {
		const drawn = resourceRow(fakeTheme, 80, row(true), false, verdictColumn([row(true)]));

		expect(drawn).toContain("off · pending");
	});

	test("leaves a saved row saying only what it is", () => {
		const drawn = resourceRow(fakeTheme, 80, row(false), false, verdictColumn([row(false)]));

		expect(drawn).toContain("off");
		expect(drawn).not.toContain("pending");
	});

	test("measures the suffix, so a column of verdicts still lines up", () => {
		expect(verdictColumn([row(false)])).toBe("off".length);
		expect(verdictColumn([row(true)])).toBe(verdictText(row(true)).length);
		expect(verdictColumn([row(true)])).toBeGreaterThan(verdictColumn([row(false)]));
	});

	test("drops the suffix rather than clipping it when the row cannot hold it", () => {
		const wide = resourceRow(fakeTheme, 80, row(true), false, verdictColumn([row(true)]));
		const narrow = resourceRow(fakeTheme, 28, row(true), false, verdictColumn([row(true)]));

		expect(wide).toContain("· pending");
		// A whole word or nothing: a narrow frame never shows half of it.
		expect(narrow).not.toContain("pend…");
		expect(visibleWidth(narrow)).toBeLessThanOrEqual(28);
	});
});

describe("the header's pair", () => {
	test("reads one fact per side, and never names zero", () => {
		expect(attentionSegments({ rows: 3, off: 1 }, 2).map((one) => one.text)).toEqual(["1 off", "2 pending"]);
		expect(attentionSegments({ rows: 3, off: 0 }, 2).map((one) => one.text)).toEqual(["all clear", "2 pending"]);
		expect(attentionSegments({ rows: 3, off: 0 }, 0).map((one) => one.text)).toEqual(["all clear"]);
	});
});

describe("the settings row", () => {
	const snapshot = settingsSnapshot({ global: { theme: "bytefly-dark" } });

	test("marks a value whose write is waiting, and leaves a saved one alone", () => {
		const view = settingViews(snapshot, "global").find((entry) => entry.id === "theme");
		if (view === undefined) throw new Error("the fixture has a theme row");

		expect(settingRow(fakeTheme, 80, view, false, undefined, 24, true)).toContain("· pending");
		expect(settingRow(fakeTheme, 80, view, false, undefined, 24)).not.toContain("pending");
	});
});

describe("the panel with a write waiting", () => {
	test("marks the row and counts it in the header, together", () => {
		const surface = fakeSettingsSurface({
			global: { theme: "bytefly-dark" },
			pending: [
				{
					key: "theme",
					section: "settings",
					label: "Theme",
					scope: "global",
					file: "~/.pi/bytefly.json",
					from: "bytefly-light",
					to: "bytefly-dark",
				},
			],
		});
		const { component } = buildPanel({ items: [], section: "settings", scope: "global", settings: surface.surface });

		const screen = component.render(120).join("\n");
		expect(screen).toContain("1 pending");
		expect(screen).toContain("· pending");
		expect(screen).not.toContain("0 pending");
	});
});
