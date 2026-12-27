/**
 * The panel's pure model: the filter over both layers, the settings listing, the
 * cell semantics, and the entries and key table the screen dispatches through.
 */

import { describe, expect, test } from "bun:test";
import { settingViews, type SettingsSnapshot } from "../settings/catalogue.ts";
import { NO_FILTER, isFiltering, settingMatches } from "./filter.ts";
import { formatSettingsListing } from "./format.ts";
import {
	entryKey,
	globalCell,
	originWords,
	projectCell,
	settingEntries,
	settingPairs,
	type SettingPair,
} from "./tui/entries.ts";
import { hintsFor, keyFor, PANEL_KEYS } from "./tui/keys.ts";

const SNAPSHOT: SettingsSnapshot = {
	app: {},
	global: {},
	project: {},
	themes: ["bytefly-dark"],
};

function pairsOf(snapshot: SettingsSnapshot = SNAPSHOT): SettingPair[] {
	return settingPairs(settingViews(snapshot, "global"), settingViews(snapshot, "project"));
}

function pairOf(id: string, snapshot: SettingsSnapshot = SNAPSHOT): SettingPair {
	const found = pairsOf(snapshot).find((pair) => pair.global.id === id);
	if (found === undefined) throw new Error(`no row ${id}`);
	return found;
}

describe("the filter", () => {
	test("narrows only a non-blank query", () => {
		expect(isFiltering(NO_FILTER)).toBe(false);
		expect(isFiltering({ query: "  " })).toBe(false);
		expect(isFiltering({ query: "x" })).toBe(true);
	});

	test("matches a setting on its label, id, description, values or layer words", () => {
		const currency = pairOf("price.currency.code");
		expect(settingMatches(currency, { query: "currency" })).toBe(true);
		expect(settingMatches(currency, { query: "price.currency.code" })).toBe(true);
		expect(settingMatches(currency, { query: "default" })).toBe(true);
		expect(settingMatches(currency, { query: "global only" })).toBe(true);
		expect(settingMatches(currency, { query: "not trusted" }, false)).toBe(true);
		expect(settingMatches(currency, { query: "nope" })).toBe(false);
	});
});

describe("the cells and their words", () => {
	test("Global states its own value, and Project shows only an override", () => {
		const snapshot: SettingsSnapshot = {
			...SNAPSHOT,
			global: { notify: { enabled: true } },
			project: { notify: { turnFinished: false } },
		};
		const enabled = pairOf("notify.enabled", snapshot);
		expect(globalCell(enabled)).toEqual({ text: "On", state: "global" });
		expect(projectCell(enabled, true)).toEqual({ text: "—", state: "unset" });
		expect(originWords(enabled, true)).toEqual({ global: "global", project: "inherited" });

		const turnFinished = pairOf("notify.turnFinished", snapshot);
		expect(globalCell(turnFinished)).toEqual({ text: "On", state: "default" });
		expect(projectCell(turnFinished, true)).toEqual({ text: "Off", state: "project" });
		expect(originWords(turnFinished, true)).toEqual({ global: "default", project: "project" });
	});

	test("global-only and untrusted rows say so in the Project cell", () => {
		const currency = pairOf("price.currency.code");
		expect(projectCell(currency, true)).toEqual({ text: "global only", state: "global-only" });
		expect(projectCell(currency, false)).toEqual({ text: "—", state: "untrusted" });
		expect(originWords(currency, true).project).toBe("global only");
		expect(originWords(currency, false).project).toBe("not trusted");
	});
});

describe("the listings", () => {
	test("the settings listing names the scope and prints each row's value", () => {
		const views = settingViews(SNAPSHOT, "global");
		const text = formatSettingsListing("global", views);
		expect(text.split("\n")[0]).toBe(`bytefly: Settings · Global · ${views.length} settings`);
		expect(text).toContain("  Startup screen: Off");
		expect(text).toContain("  Currency: USD ($)");
	});
});

describe("the entries and the key table", () => {
	test("settings entries group by heading, General first, and name each selectable row by id", () => {
		const entries = settingEntries(pairsOf());
		expect(entries[0]?.kind).toBe("group");
		expect(entries[0]?.kind === "group" && entries[0].label).toBe("General");
		expect(entryKey(entries[0])).toBeUndefined();
		expect(entries[1]?.kind === "setting" && entryKey(entries[1])).toBe("byteflyUi");
		expect(
			entries
				.filter((entry): entry is Extract<typeof entry, { kind: "group" }> => entry.kind === "group")
				.map((entry) => entry.label),
		).toEqual(["General", "Notifications", "Session"]);
		expect(entries.some((entry) => entry.kind === "group" && entry.label === "Team")).toBe(false);
	});

	test("binds six actions, including Enter's detail pane, and reads each key", () => {
		expect(PANEL_KEYS.map((key) => key.id)).toEqual(["close", "act", "scope", "reset", "details", "filter"]);
		expect(keyFor(" ")).toBe("act");
		expect(keyFor("s")).toBe("scope");
		expect(keyFor("u")).toBe("reset");
		expect(keyFor("\r")).toBe("details");
		expect(keyFor("/")).toBe("filter");
		expect(keyFor("\t")).toBeUndefined();
		expect(keyFor("x")).toBeUndefined();
	});

	test("the hint row leads with the way out while filtering and names the actions otherwise", () => {
		const texts = (filtering: boolean, scope: "global" | "project"): string[] =>
			hintsFor({ filtering, scope }).map((hint) => (typeof hint === "string" ? hint : hint.text));
		expect(texts(true, "project")[0]).toBe("Esc clear");
		expect(texts(true, "project")).toEqual(["Esc clear", "/ edit"]);
		const project = texts(false, "project");
		expect(project).toEqual(["Esc close", "Space change", "s layer", "u reset", "Enter details", "/ filter"]);
	});
});
