/**
 * The settings catalogue: its capped row set, the views each scope reads from
 * the two documents, the origins and shadow flag, and the pure value helpers
 * the runtime and the editor share.
 */

import { describe, expect, test } from "bun:test";
import {
	MAX_SETTING_ROWS,
	nextValue,
	SETTING_ROWS,
	type SettingsSnapshot,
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

function row(id: string) {
	const found = SETTING_ROWS.find((entry) => entry.id === id);
	if (found === undefined) throw new Error(`no row ${id}`);
	return found;
}

describe("the catalogue", () => {
	test("holds exactly its cap and names every row once", () => {
		expect(SETTING_ROWS).toHaveLength(MAX_SETTING_ROWS);
		const ids = SETTING_ROWS.map((entry) => entry.id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	test("lists every row in both scopes, marking the personal-file choices read-only in Project", () => {
		const globalViews = settingViews(SNAPSHOT, "global");
		const projectViews = settingViews(SNAPSHOT, "project");
		expect(globalViews.map((view) => view.id)).toEqual(SETTING_ROWS.map((entry) => entry.id));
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
		expect(views.get("price.currency.code")).toMatchObject({ value: "CNY", valueLabel: "CNY (¥)" });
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

	test("a team names list reads as a list and an empty one as no one", () => {
		const named = new Map(
			settingViews({ ...SNAPSHOT, global: { team: { names: ["gavin", "ada"] } } }, "global").map((view) => [
				view.id,
				view,
			]),
		);
		expect(named.get("team.names")?.valueLabel).toBe("gavin, ada");
		const empty = new Map(
			settingViews({ ...SNAPSHOT, global: { team: { names: [] } } }, "global").map((view) => [view.id, view]),
		);
		expect(empty.get("team.names")?.valueLabel).toBe("(no one)");
	});
});

describe("the value helpers", () => {
	test("nextValue cycles the curated options and wraps, leaving a text row as it is", () => {
		const boolean = row("notify.enabled");
		expect(nextValue(boolean, "false").value).toBe("true");
		expect(nextValue(boolean, "true").value).toBe("false");
		expect(nextValue(row("price.currency.code"), "CNY").value).toBe("USD");
		expect(nextValue(row("price.currency.code"), "USD").value).toBe("CNY");
		expect(nextValue(row("team.wip.plan"), "5")).toEqual({ value: "5", label: "5" });
		expect(nextValue(row("team.pen.authority"), "an-uncurated-value").value).toBe("person");
	});

	test("textError refuses a non-text row, an over-long value and a value outside the rule", () => {
		expect(textError(row("notify.enabled"), "true")).toContain("is not a text setting.");
		const teamNames = row("team.names");
		const limit = teamNames.text?.maxLength ?? 0;
		expect(limit).toBeGreaterThan(0);
		expect(textError(teamNames, "x".repeat(limit + 1))).toContain(teamNames.label);
		expect(textError(teamNames, "gavin, ada")).toBeUndefined();

		const wip = row("team.wip.plan");
		expect(textError(wip, "0")).toBeDefined();
		expect(textError(wip, "5")).toBeUndefined();
	});

	test("storedValue maps each declared JSON type", () => {
		expect(storedValue(row("notify.enabled"), "true")).toBe(true);
		expect(storedValue(row("notify.enabled"), "false")).toBe(false);
		expect(storedValue(row("team.wip.plan"), "12")).toBe(12);
		expect(storedValue(row("team.names"), "gavin, ada")).toEqual(["gavin", "ada"]);
		expect(storedValue(row("team.pen.authority"), "person")).toBe("person");
	});
});
