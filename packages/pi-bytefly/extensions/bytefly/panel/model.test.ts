/**
 * The panel's pure model: the filter over both layers, the settings listing, the
 * prices report, the cell semantics, and the entries and key table the screen
 * dispatches through.
 */

import { describe, expect, test } from "bun:test";
import { settingViews, type SettingsSnapshot } from "../settings/catalogue.ts";
import { NO_FILTER, isFiltering, settingMatches } from "./filter.ts";
import { formatSettingsListing } from "./format.ts";
import { pricesReport, REPORTED_MODELS } from "./prices.ts";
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
		expect(text).toContain("  Currency: CNY (¥)");
	});
});

describe("the prices report", () => {
	const CURRENCY = { code: "CNY" as const, decimals: 2 };
	const PRICED = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0.5, unpriced: 0, unpricedModels: [] };

	test("answers one sentence when every record was priced", () => {
		expect(pricesReport(PRICED, CURRENCY)).toEqual([
			"bytefly: every record in this session has a rate — nothing to add.",
		]);
	});

	test("names the unpriced keys, counts the records, and collapses the tail", () => {
		const report = pricesReport(
			{
				...PRICED,
				unpriced: 3,
				unpricedModels: [
					{ key: "anthropic/claude-fable-5", records: 2 },
					{ key: "x/y\u001b", records: 1 },
				],
			},
			CURRENCY,
		);
		expect(report[0]).toBe("bytefly: ¥0.50 priced · 3 records in 2 models have no rate");
		expect(report[1]).toContain("anthropic/claude-fable-5 · 2 records");
		expect(report[2]).not.toContain("\u001b");
		expect(report.at(-1)).toContain("price.rates");

		const many = pricesReport(
			{
				...PRICED,
				unpriced: REPORTED_MODELS + 1,
				unpricedModels: Array.from({ length: REPORTED_MODELS + 1 }, (_, index) => ({
					key: `m${index}/x`,
					records: 1,
				})),
			},
			CURRENCY,
		);
		expect(many.join("\n")).toContain("+1 more");
	});
});

describe("the entries and the key table", () => {
	test("settings entries group by heading, General first, and name each selectable row by id", () => {
		const entries = settingEntries(pairsOf());
		expect(entries[0]?.kind).toBe("group");
		expect(entries[0]?.kind === "group" && entries[0].label).toBe("General");
		expect(entryKey(entries[0])).toBeUndefined();
		expect(entries[1]?.kind === "setting" && entryKey(entries[1])).toBe("byteflyUi");
		const team = entries.find((entry) => entry.kind === "group" && entry.label === "Team");
		expect(team?.kind === "group" && team.count).toBe(5);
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
