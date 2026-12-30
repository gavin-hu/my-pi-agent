/**
 * The settings catalogue: its capped base row set, assembled contributions, the views each scope
 * reads from the two documents, the origins and shadow flag, and the pure value helpers the runtime
 * and the editor share.
 */

import { describe, expect, test } from "bun:test";
import type { SettingRowContribution, SettingsContribution } from "@gavin-hu/pi-bytefly/lib/host/settings.ts";
import {
	BASE_SETTING_ROWS,
	MAX_SETTING_ROWS,
	nextValue,
	type SettingDescriptor,
	type SettingsSnapshot,
	settingRows,
	settingViews,
	storedValue,
	textError,
} from "./catalogue.ts";

const SNAPSHOT: SettingsSnapshot = {
	app: {},
	global: {},
	project: {},
	themes: ["bytefly-dark"],
};

const CONTRIBUTED: SettingsContribution = {
	rows: [
		{
			id: "extra.limit",
			group: "Extras",
			label: "Limit",
			description: "A contributed integer row.",
			source: "bytefly",
			kind: "text",
			fallback: "3",
			json: "number",
			options: [],
			maxLength: 2,
			validation: { kind: "integer", min: 1, max: 20 },
			config: { section: "extra", path: ["limit"] },
		},
		{
			id: "extra.names",
			group: "Extras",
			label: "Names",
			description: "A contributed list row.",
			source: "bytefly",
			kind: "text",
			fallback: "ada",
			json: "list",
			options: [],
			maxLength: 20,
			validation: { kind: "list", maxItems: 2, maxItemLength: 5, unique: true },
			emptyLabel: "(nobody)",
			config: { section: "extra", path: ["names"] },
		},
		{
			id: "extra.mode",
			group: "Extras",
			label: "Mode",
			description: "A contributed enum row.",
			source: "bytefly",
			kind: "enum",
			fallback: "a",
			options: [
				{ value: "a", label: "Alpha" },
				{ value: "b", label: "Beta" },
			],
			config: { section: "extra", path: ["mode"] },
		},
	],
};

function row(id: string, rows: readonly SettingDescriptor[] = BASE_SETTING_ROWS) {
	const found = rows.find((entry) => entry.id === id);
	if (found === undefined) throw new Error(`no row ${id}`);
	return found;
}

describe("the catalogue", () => {
	test("base rows alone are unique, below the cap, and carry no contributed group", () => {
		expect(BASE_SETTING_ROWS.length).toBeLessThan(MAX_SETTING_ROWS);
		const ids = BASE_SETTING_ROWS.map((entry) => entry.id);
		expect(new Set(ids).size).toBe(ids.length);
		expect(new Set(BASE_SETTING_ROWS.map((entry) => entry.group))).toEqual(
			new Set(["General", "Notifications", "Session"]),
		);
		expect(settingRows()).toEqual(BASE_SETTING_ROWS);
	});

	test("contributed rows append after base rows and the assembled catalogue stays capped and unique", () => {
		const loaded = settingRows([CONTRIBUTED]);
		expect(loaded.map((entry) => entry.id)).toEqual([
			...BASE_SETTING_ROWS.map((entry) => entry.id),
			"extra.limit",
			"extra.names",
			"extra.mode",
		]);

		const tooMany: SettingsContribution = {
			rows: Array.from({ length: MAX_SETTING_ROWS - BASE_SETTING_ROWS.length + 1 }, (_, index) => ({
				...(CONTRIBUTED.rows[0] as SettingRowContribution),
				id: `extra.${index}`,
			})),
		};
		expect(() => settingRows([tooMany])).toThrow(/at most 15 rows/);
		const duplicate: SettingsContribution = {
			rows: [{ ...(CONTRIBUTED.rows[0] as SettingRowContribution), id: "byteflyUi" }],
		};
		expect(() => settingRows([duplicate])).toThrow(/Duplicate setting row/);
	});

	test("lists every row in both scopes, marking the personal-file choices read-only in Project", () => {
		const globalViews = settingViews(SNAPSHOT, "global");
		const projectViews = settingViews(SNAPSHOT, "project");
		expect(globalViews.map((view) => view.id)).toEqual(BASE_SETTING_ROWS.map((entry) => entry.id));
		expect(projectViews.map((view) => view.id)).toEqual(globalViews.map((view) => view.id));

		const project = new Map(projectViews.map((view) => [view.id, view]));
		expect(project.get("byteflyUi")?.readOnly).toBe(true);
		expect(project.get("theme")?.readOnly).toBe(true);
		expect(project.get("price.currency.code")?.readOnly).toBe(true);
		expect(project.get("notify.enabled")?.readOnly).toBe(false);
		const global = new Map(globalViews.map((view) => [view.id, view]));
		expect(global.get("byteflyUi")?.readOnly).toBe(false);
	});

	test("reads defaults when neither document states a key", () => {
		const views = new Map(settingViews(SNAPSHOT, "global").map((view) => [view.id, view]));
		expect(views.get("byteflyUi")).toMatchObject({ value: "false", valueLabel: "Off", origin: "default" });
		expect(views.get("price.currency.code")).toMatchObject({ value: "USD", valueLabel: "USD ($)" });
		expect(views.get("theme")?.options.map((option) => option.value)).toEqual(["system", "bytefly-dark"]);
		expect(views.get("theme")?.valueLabel).toBe("system");
	});

	test("takes an app preference from the settings and labels an automatic theme pair", () => {
		const views = new Map(
			settingViews({ ...SNAPSHOT, app: { quietStartup: true, theme: "dark/light" } }, "global").map((view) => [
				view.id,
				view,
			]),
		);
		expect(views.get("byteflyUi")).toMatchObject({ value: "true", valueLabel: "On", origin: "global" });
		expect(views.get("theme")?.valueLabel).toBe("dark/light (automatic)");
	});

	test("reads a bytefly section through its own normalizer and reports the origin", () => {
		const global = new Map(
			settingViews({ ...SNAPSHOT, global: { notify: { enabled: "yes" } } }, "global").map((view) => [view.id, view]),
		);
		// A mistyped flag normalizes back to its default rather than reading as true.
		expect(global.get("notify.enabled")).toMatchObject({ value: "false", valueLabel: "Off", origin: "global" });
		const stated = new Map(
			settingViews({ ...SNAPSHOT, global: { notify: { enabled: true } } }, "global").map((view) => [view.id, view]),
		);
		expect(stated.get("notify.enabled")).toMatchObject({ value: "true", valueLabel: "On", origin: "global" });
	});

	test("project reads the project document, marks the inherited origin and the shadowing conflict", () => {
		const snapshot: SettingsSnapshot = {
			...SNAPSHOT,
			global: { notify: { turnFinished: true, needsInput: true } },
			project: { notify: { turnFinished: false, needsInput: true } },
		};
		const views = new Map(settingViews(snapshot, "project").map((view) => [view.id, view]));
		expect(views.get("notify.turnFinished")).toMatchObject({
			value: "false",
			valueLabel: "Off",
			origin: "project",
			shadow: true,
		});
		// Both files agree: one fact written twice is not a conflict.
		expect(views.get("notify.needsInput")).toMatchObject({ origin: "project", shadow: false });

		const inherited = new Map(
			settingViews({ ...SNAPSHOT, global: { job: { wakeOnFinish: true } } }, "project").map((view) => [view.id, view]),
		);
		expect(inherited.get("job.wakeOnFinish")).toMatchObject({ origin: "inherited", value: "true" });
	});

	test("reads contributed leaves by their declared rules and labels a list row", () => {
		const rows = settingRows([CONTRIBUTED]);
		const snapshot: SettingsSnapshot = {
			...SNAPSHOT,
			global: { extra: { limit: 99, names: ["Ada", "ada", "bob"], mode: "bogus" } },
		};
		const views = new Map(settingViews(snapshot, "global", rows).map((view) => [view.id, view]));
		expect(views.get("extra.limit")).toMatchObject({ value: "20", valueLabel: "20", origin: "global" });
		expect(views.get("extra.names")).toMatchObject({ value: "ada,bob", valueLabel: "ada, bob" });
		expect(views.get("extra.mode")).toMatchObject({ value: "a", valueLabel: "Alpha" });

		const empty = new Map(
			settingViews({ ...snapshot, global: { extra: { names: [] } } }, "global", rows).map((view) => [view.id, view]),
		);
		expect(empty.get("extra.names")?.valueLabel).toBe("(nobody)");
	});
});

describe("the value helpers", () => {
	test("nextValue cycles the curated options and wraps, leaving a text row as it is", () => {
		const boolean = row("notify.enabled");
		expect(nextValue(boolean, "false").value).toBe("true");
		expect(nextValue(boolean, "true").value).toBe("false");
		expect(nextValue(row("price.currency.code"), "CNY").value).toBe("USD");
		expect(nextValue(row("price.currency.code"), "USD").value).toBe("CNY");
		const rows = settingRows([CONTRIBUTED]);
		expect(nextValue(row("extra.limit", rows), "5")).toEqual({ value: "5", label: "5" });
		expect(nextValue(row("extra.mode", rows), "an-uncurated-value").value).toBe("a");
	});

	test("textError refuses a non-text row, an over-long value and a value outside the rule", () => {
		expect(textError(row("notify.enabled"), "true")).toContain("is not a text setting.");
		const rows = settingRows([CONTRIBUTED]);
		const names = row("extra.names", rows);
		const limit = names.maxLength ?? 0;
		expect(limit).toBeGreaterThan(0);
		expect(textError(names, "x".repeat(limit + 1))).toContain(names.label);
		expect(textError(names, "ada, bob")).toBeUndefined();
		expect(textError(names, "ada, ada")).toBeDefined();

		const limitRow = row("extra.limit", rows);
		expect(textError(limitRow, "0")).toBeDefined();
		expect(textError(limitRow, "5")).toBeUndefined();
	});

	test("storedValue maps each declared JSON type", () => {
		expect(storedValue(row("notify.enabled"), "true")).toBe(true);
		expect(storedValue(row("notify.enabled"), "false")).toBe(false);
		const rows = settingRows([CONTRIBUTED]);
		expect(storedValue(row("extra.limit", rows), "12")).toBe(12);
		expect(storedValue(row("extra.names", rows), "ada, bob")).toEqual(["ada", "bob"]);
		expect(storedValue(row("extra.mode", rows), "a")).toBe("a");
	});
});
