/**
 * The panel's pure model: the filter, the settings listing, the prices report,
 * and the entries and key table the screen dispatches through.
 */

import { describe, expect, test } from "bun:test";
import { settingViews, type SettingsSnapshot } from "../settings/catalogue.ts";
import { NO_FILTER, isFiltering, settingMatches } from "./filter.ts";
import { formatSettingsListing } from "./format.ts";
import { pricesReport, REPORTED_MODELS } from "./prices.ts";
import { entryKey, SCOPE_ENTRY, settingEntries } from "./tui/entries.ts";
import { hintsFor, keyFor, PANEL_KEYS } from "./tui/keys.ts";

const SNAPSHOT: SettingsSnapshot = {
	app: {},
	global: {},
	project: {},
	themes: ["bytefly-dark"],
};

describe("the filter", () => {
	test("narrows only a non-blank query", () => {
		expect(isFiltering(NO_FILTER)).toBe(false);
		expect(isFiltering({ query: "  " })).toBe(false);
		expect(isFiltering({ query: "x" })).toBe(true);
	});

	test("matches a setting on its label, id, description, value or origin", () => {
		const view = settingViews(SNAPSHOT, "global").find((entry) => entry.id === "price.currency.code");
		if (view === undefined) throw new Error("no currency row");
		expect(settingMatches(view, { query: "currency" })).toBe(true);
		expect(settingMatches(view, { query: "price.currency.code" })).toBe(true);
		expect(settingMatches(view, { query: "default" })).toBe(true);
		expect(settingMatches(view, { query: "nope" })).toBe(false);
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
	test("settings entries group by heading, General first, and expose the scope row key", () => {
		const views = settingViews(SNAPSHOT, "global");
		const entries = settingEntries(views);
		expect(entries[0]?.kind).toBe("group");
		expect(entries[0]?.kind === "group" && entries[0].label).toBe("General");
		expect(entryKey(entries[0])).toBeUndefined();
		expect(entries.find((entry) => entry.kind === "group" && entry.label === "Team")?.kind).toBe("group");
		expect(entryKey(SCOPE_ENTRY)).toBe("screen:scope");
	});

	test("binds five actions and reads each key", () => {
		expect(PANEL_KEYS.map((key) => key.id)).toEqual(["close", "act", "scope", "reset", "filter"]);
		expect(keyFor(" ")).toBe("act");
		expect(keyFor("s")).toBe("scope");
		expect(keyFor("u")).toBe("reset");
		expect(keyFor("/")).toBe("filter");
		expect(keyFor("\t")).toBeUndefined();
		expect(keyFor("x")).toBeUndefined();
	});

	test("the hint row leads with the way out while filtering and names the five actions otherwise", () => {
		const texts = (filtering: boolean, scope: "global" | "project"): string[] =>
			hintsFor({ filtering, scope }).map((hint) => (typeof hint === "string" ? hint : hint.text));
		expect(texts(true, "project")[0]).toBe("Esc clear");
		expect(texts(true, "project")).toEqual(["Esc clear", "/ edit"]);
		const project = texts(false, "project");
		expect(project).toContain("Space change");
		expect(project).toContain("s scope");
		expect(project).toContain("u reset");
		expect(project).not.toContain("Space toggle");
		expect(project.join(" ")).not.toContain("Tab");
	});
});
