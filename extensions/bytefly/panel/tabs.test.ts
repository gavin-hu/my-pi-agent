/**
 * The panel's three places: their words, their counts, the ring, and the strip.
 *
 * The strip is the screen's position on a row the frame already spends, so what is worth
 * pinning is what a reader can see at the widths a dock actually gets: all three places at
 * forty columns, the leading run and `…` below it, and the title rule's word — which is
 * what still names the place once its own cell has been dropped.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { BODY_INDENT } from "../../../lib/surface/tui/fit.ts";
import { ROLE_SGR, fakeTheme, roleSgrTheme } from "../../../test/helpers/fakes.ts";
import { enabledItem } from "../../../test/helpers/fixtures/panel.ts";
import { fakeSettingsSurface } from "../../../test/helpers/fixtures/settings.ts";
import { NO_FILTER } from "./filter.ts";
import { formatSettingsHeadline } from "./format.ts";
import { PANEL_TABS, nextTab, panelTitle, tabCounts, tabEmpty, tabLabel, tabStrip } from "./tabs.ts";
import type { ViewSource } from "./tui/section-view.ts";

/** The counts a full panel prints: ten extensions, two skills, the settings catalogue. */
const COUNTS = { extensions: 10, skills: 2, settings: 12 };

/** A source with two extensions, one skill, and no filter, so a count is not a render. */
function source(filter = NO_FILTER): ViewSource {
	return {
		scope: "global",
		items: (kind) => (kind === "extensions" ? [enabledItem("plan"), enabledItem("board")] : [enabledItem("review")]),
		settings: fakeSettingsSurface().surface,
		agentDir: "/agent",
		filter,
		pending: [],
	};
}

describe("the panel's places", () => {
	test("names the place in the title rule's words", () => {
		expect(PANEL_TABS.map(panelTitle)).toEqual(["Bytefly · Extensions", "Bytefly · Skills", "Bytefly · Settings"]);
	});

	test("spells a place one way for the screen and for the print listing", () => {
		expect(formatSettingsHeadline("project", 16)).toBe(`bytefly: ${tabLabel("settings")} · Project · 16 settings`);
	});

	test("counts what a place holds, not what the filter left", () => {
		const all = tabCounts(source());

		expect(all.extensions).toBe(2);
		expect(all.skills).toBe(1);
		expect(all.settings).toBe(fakeSettingsSurface().surface.views("global").length);
		// A query the screen is narrowed to must not shrink a tab it is not narrowing.
		expect(tabCounts(source({ query: "no-row-mentions-this" }))).toEqual(all);
	});

	test("gives an empty place the door its rows come from, and settings none", () => {
		expect(tabEmpty("extensions", false)).toEqual({
			label: "No extensions found.",
			hint: "Run pi config to add one and switch it on.",
		});
		expect(tabEmpty("skills", false).hint).toContain("SKILL.md");
		// The catalogue is sixteen keys and cannot be empty, so Settings has no door to name.
		expect(tabEmpty("settings", false)).toEqual({ label: "No settings found." });
	});

	test("names the way out of the filter on every place", () => {
		for (const tab of PANEL_TABS) {
			expect(tabEmpty(tab, true)).toEqual({ label: "Nothing matches the filter.", hint: "Esc clears it." });
		}
	});

	test("walks the ring forward and back, and a full lap is where it started", () => {
		expect(nextTab("extensions", 1)).toBe("skills");
		expect(nextTab("settings", 1)).toBe("extensions");
		expect(nextTab("extensions", -1)).toBe("settings");
		expect(nextTab("skills", PANEL_TABS.length)).toBe("skills");
	});
});

describe("the strip", () => {
	test("carries every place with its count, the one on screen accented", () => {
		const line = tabStrip(roleSgrTheme, 100, "settings", COUNTS);
		const plain = tabStrip(fakeTheme, 100, "settings", COUNTS);

		expect(line).toContain(`${ROLE_SGR.accent}Settings`);
		expect(plain).toContain("Extensions 10");
		expect(plain).toContain("Settings 12");
		// The strip hangs under the title rule at the body indent, like the rows below it.
		expect(plain.startsWith(" ".repeat(BODY_INDENT))).toBe(true);
		expect(visibleWidth(plain)).toBeLessThanOrEqual(100);
	});

	test("fits all three places at forty-one columns, and drops a whole one at forty", () => {
		const fits = tabStrip(fakeTheme, 41, "extensions", COUNTS);
		expect(fits).toContain("Settings 12");
		expect(fits).not.toContain("…");

		const dropped = tabStrip(fakeTheme, 40, "extensions", COUNTS);
		expect(dropped).toContain("Extensions 10");
		expect(dropped).toContain("…");
		expect(dropped).not.toContain("Settings");
		expect(visibleWidth(dropped)).toBeLessThanOrEqual(40);
	});
});
