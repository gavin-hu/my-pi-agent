/**
 * The team settings contribution: with the pack loaded `/bytefly` shows the five Team rows with
 * today's labels, defaults and validation, reading and writing the same `team` section leaves.
 */

import { describe, expect, test } from "bun:test";
import {
	BASE_SETTING_ROWS,
	settingRows,
	settingViews,
	type SettingsSnapshot,
	storedValue,
	textError,
} from "@gavin-hu/pi-bytefly/extensions/bytefly/settings/catalogue.ts";
import { TEAM_SETTINGS } from "./settings.ts";

const SNAPSHOT: SettingsSnapshot = {
	app: {},
	global: {},
	project: {},
	themes: [],
};

const TEAM_IDS = [
	"team.wip.plan",
	"team.wip.execute",
	"team.wip.perOwner",
	"team.pen.authority",
	"team.names",
] as const;

function contributionRow(id: string) {
	const row = TEAM_SETTINGS.rows.find((entry) => entry.id === id);
	if (row === undefined) throw new Error(`no contributed row ${id}`);
	return row;
}

function view(id: string, snapshot: SettingsSnapshot = SNAPSHOT, scope: "global" | "project" = "global") {
	const rows = settingRows([TEAM_SETTINGS]);
	const found = settingViews(snapshot, scope, rows).find((entry) => entry.id === id);
	if (found === undefined) throw new Error(`no view ${id}`);
	return found;
}

describe("the team settings contribution", () => {
	test("contributes the whole Team group after the base rows, with base alone unchanged", () => {
		expect(BASE_SETTING_ROWS.some((row) => TEAM_IDS.includes(row.id as (typeof TEAM_IDS)[number]))).toBe(false);
		const loaded = settingRows([TEAM_SETTINGS]);
		expect(loaded.map((row) => row.id)).toEqual([...BASE_SETTING_ROWS.map((row) => row.id), ...TEAM_IDS]);
		expect(TEAM_SETTINGS.rows.every((row) => row.group === "Team")).toBe(true);
	});

	test("keeps every row written to the same team section leaf and JSON type", () => {
		expect(TEAM_SETTINGS.rows.map((row) => [row.id, row.config, row.json])).toEqual([
			["team.wip.plan", { section: "team", path: ["wip", "plan"] }, "number"],
			["team.wip.execute", { section: "team", path: ["wip", "execute"] }, "number"],
			["team.wip.perOwner", { section: "team", path: ["wip", "perOwner"] }, "number"],
			["team.pen.authority", { section: "team", path: ["pen", "authority"] }, undefined],
			["team.names", { section: "team", path: ["names"] }, "list"],
		]);
		expect(storedValue(contributionRow("team.wip.plan"), "12")).toBe(12);
		expect(storedValue(contributionRow("team.names"), "gavin, ada")).toEqual(["gavin", "ada"]);
	});

	test("shows the same defaults, labels and list formatting as before", () => {
		expect(view("team.wip.plan")).toMatchObject({ value: "3", valueLabel: "3", origin: "default" });
		expect(view("team.wip.execute")).toMatchObject({ value: "5", valueLabel: "5" });
		expect(view("team.wip.perOwner")).toMatchObject({ value: "1", valueLabel: "1" });
		expect(view("team.pen.authority")).toMatchObject({
			value: "person",
			valueLabel: "A person signs",
			options: [
				{ value: "person", label: "A person signs" },
				{ value: "lead", label: "The lead signs for itself" },
			],
		});
		expect(view("team.names")).toMatchObject({
			value: "gavin,tom,jack,mike,sam",
			valueLabel: "gavin, tom, jack, mike, sam",
		});
		expect(view("team.names", { ...SNAPSHOT, global: { team: { names: ["Gavin", "ada"] } } }).valueLabel).toBe(
			"gavin, ada",
		);
		expect(view("team.names", { ...SNAPSHOT, global: { team: { names: [] } } }).valueLabel).toBe("(no one)");
	});

	test("normalizes stated values by its declared rules without the team normalizer", () => {
		const snapshot: SettingsSnapshot = {
			...SNAPSHOT,
			global: { team: { wip: { plan: 99 }, pen: { authority: "bogus" }, names: ["Gavin", "ada", "gavin"] } },
		};
		expect(view("team.wip.plan", snapshot).value).toBe("20");
		expect(view("team.pen.authority", snapshot).value).toBe("person");
		expect(view("team.names", snapshot).valueLabel).toBe("gavin, ada");
	});

	test("validates the integer range and the names list as the old rows did", () => {
		expect(textError(view("team.wip.plan"), "0")).toBeDefined();
		expect(textError(view("team.wip.plan"), "99")).toBeDefined();
		expect(textError(view("team.wip.plan"), "5")).toBeUndefined();
		const names = view("team.names");
		expect(textError(names, "gavin, ada")).toBeUndefined();
		expect(textError(names, "x".repeat(41))).toBeDefined();
		expect(textError(names, "gavin, gavin")).toBeDefined();
		expect(textError(names, Array.from({ length: 21 }, (_, index) => `n${index}`).join(","))).toBeDefined();
	});
});
