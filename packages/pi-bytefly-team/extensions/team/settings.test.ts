/**
 * The team settings contribution: the five Team rows' declarative descriptors — labels, defaults,
 * stored leaves, options and validation rules — so base renders and validates them without the
 * team's own normalizer.
 */

import { describe, expect, test } from "bun:test";
import type { SettingRowContribution } from "@gavin-hu/pi-bytefly/lib/host/settings.ts";
import { TEAM_SETTINGS } from "./team-settings.ts";

const TEAM_IDS = [
	"team.wip.plan",
	"team.wip.execute",
	"team.wip.perOwner",
	"team.pen.authority",
	"team.names",
] as const;

function rowWith(id: string): SettingRowContribution {
	const row = TEAM_SETTINGS.rows.find((entry) => entry.id === id);
	if (row === undefined) throw new Error(`no contributed row ${id}`);
	return row;
}

describe("the team settings contribution", () => {
	test("contributes the five Team rows in order, each on its team section leaf", () => {
		expect(TEAM_SETTINGS.rows.map((row) => row.id)).toEqual([...TEAM_IDS]);
		expect(TEAM_SETTINGS.rows.every((row) => row.group === "Team")).toBe(true);
		expect(TEAM_SETTINGS.rows.map((row) => [row.id, row.config, row.json])).toEqual([
			["team.wip.plan", { section: "team", path: ["wip", "plan"] }, "number"],
			["team.wip.execute", { section: "team", path: ["wip", "execute"] }, "number"],
			["team.wip.perOwner", { section: "team", path: ["wip", "perOwner"] }, "number"],
			["team.pen.authority", { section: "team", path: ["pen", "authority"] }, undefined],
			["team.names", { section: "team", path: ["names"] }, "list"],
		]);
	});

	test("keeps today's labels, defaults and list formatting fields", () => {
		expect(rowWith("team.wip.plan")).toMatchObject({
			label: "Plan limit",
			kind: "text",
			fallback: "3",
			json: "number",
			maxLength: 2,
			validation: { kind: "integer", min: 1, max: 20 },
		});
		expect(rowWith("team.wip.execute")).toMatchObject({ label: "Execute limit", fallback: "5" });
		expect(rowWith("team.wip.perOwner")).toMatchObject({ label: "Cards per session", fallback: "1" });
		expect(rowWith("team.pen.authority")).toMatchObject({
			label: "Who signs",
			kind: "enum",
			fallback: "person",
			options: [
				{ value: "person", label: "A person signs" },
				{ value: "lead", label: "The lead signs for itself" },
			],
		});
		expect(rowWith("team.names")).toMatchObject({
			label: "Names",
			kind: "text",
			fallback: "gavin,tom,jack,mike,sam",
			json: "list",
			maxLength: 840,
			emptyLabel: "(no one)",
			validation: { kind: "list", maxItems: 20, maxItemLength: 40, unique: true },
		});
	});

	test("declares the rules that normalize and validate stated values without the team normalizer", () => {
		expect(rowWith("team.wip.plan").validation).toEqual({ kind: "integer", min: 1, max: 20 });
		expect(rowWith("team.wip.execute").validation).toEqual({ kind: "integer", min: 1, max: 20 });
		expect(rowWith("team.wip.perOwner").validation).toEqual({ kind: "integer", min: 1, max: 20 });
		expect(rowWith("team.pen.authority").validation).toBeUndefined();
		expect(rowWith("team.names").validation).toEqual({
			kind: "list",
			maxItems: 20,
			maxItemLength: 40,
			unique: true,
		});
	});
});
