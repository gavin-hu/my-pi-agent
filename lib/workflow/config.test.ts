/**
 * The `team` and `board` sections: who signs, who is on the team, and the two numbers a lane is
 * held to.
 *
 * One reader per section, so the cases here are about each key falling back on its own and about
 * the project's file winning over the global one — the two ways a merged setting surprises the
 * person who set it — plus the default team, and the two answers a project can state that are
 * empty: no lead, and no team.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../../test/helpers/env.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import {
	boardConfig,
	DEFAULT_BOARD_CONFIG,
	DEFAULT_TEAM_CONFIG,
	normalizeTeamConfig,
	readBoardConfig,
	readTeamConfig,
} from "./config.ts";
import { MAX_WIP, normalizeWipConfig } from "../board/settings.ts";
import { DEFAULT_WIP } from "./limits.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** A repository directory whose `.pi/bytefly.json` holds `document`. */
function projectWith(document: unknown): string {
	const cwd = temps.track(tempDir("pi-board-config-"));
	mkdirSync(join(cwd, ".pi"), { recursive: true });
	writeFileSync(join(cwd, ".pi", "bytefly.json"), typeof document === "string" ? document : JSON.stringify(document));
	return cwd;
}

/** An agent directory whose `bytefly.json` holds `document`. */
function agentWith(document: unknown): string {
	const agentDir = temps.track(tempDir("pi-board-agent-"));
	writeFileSync(join(agentDir, "bytefly.json"), typeof document === "string" ? document : JSON.stringify(document));
	return agentDir;
}

describe("the default board", () => {
	test("starts a project with a lead and five names to draw", () => {
		expect(DEFAULT_TEAM_CONFIG).toEqual({ lead: "gavin", teammates: ["gavin", "tom", "jack", "mike", "sam"] });
		expect(DEFAULT_BOARD_CONFIG).toEqual({
			lead: "gavin",
			teammates: ["gavin", "tom", "jack", "mike", "sam"],
			wip: { perOwner: 1, plan: 3, execute: 5 },
		});
	});

	test("a caller overrides one key and keeps the rest", () => {
		expect(boardConfig({ lead: "billing-lead" })).toEqual({
			lead: "billing-lead",
			teammates: ["gavin", "tom", "jack", "mike", "sam"],
			wip: { perOwner: 1, plan: 3, execute: 5 },
		});
	});
});

describe("normalizeTeamConfig", () => {
	test("an absent section is the default team", () => {
		expect(normalizeTeamConfig(undefined)).toEqual(DEFAULT_TEAM_CONFIG);
	});

	test("each key falls back on its own", () => {
		// The base is stated rather than left to the default, so the case is about the fallback and
		// not about what the default happens to hold.
		const base = { lead: "", teammates: [] };
		expect(normalizeTeamConfig({ lead: "billing-lead" }, base)).toEqual({ lead: "billing-lead", teammates: [] });
		expect(normalizeTeamConfig({ teammates: ["tom", "api-core"] }, base)).toEqual({
			lead: "",
			teammates: ["tom", "api-core"],
		});
	});

	test("an unstated key keeps the default underneath", () => {
		expect(normalizeTeamConfig({ lead: "billing-lead" }).teammates).toEqual(DEFAULT_TEAM_CONFIG.teammates);
		expect(normalizeTeamConfig({ teammates: ["tom"] }).lead).toBe("gavin");
	});

	test("a lead is a label", () => {
		// A name is flattened and capped by the same rule every label obeys.
		expect(normalizeTeamConfig({ lead: "  billing   lead  " }).lead).toBe("billing lead");
		expect(normalizeTeamConfig({ lead: "x".repeat(60) }).lead).toHaveLength(40);
	});

	test("a blank lead keeps the running one, and the running one may be none", () => {
		expect(normalizeTeamConfig({ lead: "   " }, { lead: "team-lead", teammates: [] }).lead).toBe("team-lead");
		expect(normalizeTeamConfig({ lead: 7 }, { lead: "team-lead", teammates: [] }).lead).toBe("team-lead");
		expect(normalizeTeamConfig({ lead: "" }).lead).toBe("");
	});

	test("an empty list is a team of nobody, and stays empty", () => {
		expect(normalizeTeamConfig({ teammates: [] }, { lead: "", teammates: ["tom"] }).teammates).toEqual([]);
		// And it clears the default team too: `[]` is a project saying nobody, not a file that said nothing.
		expect(normalizeTeamConfig({ teammates: [] }).teammates).toEqual([]);
	});

	test("an empty lead is no lead, and clears the default one", () => {
		expect(normalizeTeamConfig({ lead: "" }).lead).toBe("");
	});

	test("a stated team keeps any label, in order, without a duplicate", () => {
		expect(normalizeTeamConfig({ teammates: ["Billing-Core", "tom", "billing-core"] }).teammates).toEqual([
			"billing-core",
			"tom",
		]);
	});
});

describe("normalizeWipConfig", () => {
	test("each limit falls back on its own and is clamped", () => {
		expect(normalizeWipConfig(undefined)).toEqual(DEFAULT_WIP);
		expect(normalizeWipConfig({ wip: { plan: 2 } })).toEqual({ perOwner: 1, plan: 2, execute: 5 });
		expect(normalizeWipConfig({ wip: { perOwner: 1, plan: 0, execute: 99 } })).toEqual({
			perOwner: 1,
			plan: 1,
			execute: MAX_WIP,
		});
	});
});

describe("readBoardConfig", () => {
	test("reads board.wip and the team from the project's bytefly.json", async () => {
		const cwd = projectWith({
			board: { wip: { perOwner: 1, plan: 2, execute: 4 } },
			team: { lead: "team-lead", teammates: ["team-lead", "tom"] },
		});
		expect(await readBoardConfig(cwd, { agentDir: temps.track(tempDir("pi-board-agent-")) })).toEqual({
			wip: { perOwner: 1, plan: 2, execute: 4 },
			lead: "team-lead",
			teammates: ["team-lead", "tom"],
		});
	});

	test("each section is normalized over the global one key by key", async () => {
		const agentDir = agentWith({
			board: { wip: { perOwner: 1, plan: 1, execute: 2 } },
			team: { lead: "team-lead", teammates: ["team-lead"] },
		});
		const cwd = projectWith({ team: { lead: "billing-lead" } });
		// The project named the lead and said nothing about the numbers or the list, so the global
		// answers hold for both.
		expect(await readBoardConfig(cwd, { agentDir })).toEqual({
			wip: { perOwner: 1, plan: 1, execute: 2 },
			lead: "billing-lead",
			teammates: ["team-lead"],
		});
	});

	test("a project that empties its team says so, and the global list does not come back", async () => {
		const agentDir = agentWith({ team: { teammates: ["team-lead", "tom"] } });
		const cwd = projectWith({ team: { teammates: [] } });
		expect((await readBoardConfig(cwd, { agentDir })).teammates).toEqual([]);
	});

	test("a malformed file is the default board, not a broken one", async () => {
		const cwd = projectWith("{ not json");
		expect(await readBoardConfig(cwd, { agentDir: temps.track(tempDir("pi-board-agent-")) })).toEqual(
			DEFAULT_BOARD_CONFIG,
		);
	});
});

describe("readTeamConfig", () => {
	test("reads the team alone, which is what the footer needs", () => {
		const cwd = projectWith({ board: { wip: { plan: 9 } }, team: { lead: "team-lead", teammates: ["tom"] } });
		expect(readTeamConfig(cwd, { agentDir: temps.track(tempDir("pi-board-agent-")) })).toEqual({
			lead: "team-lead",
			teammates: ["tom"],
		});
	});
});
