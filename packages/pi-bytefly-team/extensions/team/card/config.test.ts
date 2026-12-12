/**
 * The `team` and `board` sections: who is on the team, and the two numbers a lane is held to.
 *
 * One reader per section, so the cases here are about the list falling back over the global one and
 * about the project's file winning over the global one — the two ways a merged setting surprises the
 * person who set it — plus the default team, and the one answer a project can state that is empty:
 * no team.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import {
	DEFAULT_TEAM_CONFIG,
	DEFAULT_WIP,
	MAX_WIP,
	normalizeAuthority,
	normalizeTeamConfig,
	normalizeWipConfig,
	readTeamConfig,
} from "@gavin-hu/pi-bytefly/lib/record/board/settings.ts";
import { boardConfig, boardConfigReader, DEFAULT_BOARD_CONFIG, readBoardConfig } from "./config.ts";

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

const NAMES = ["gavin", "tom", "jack", "mike", "sam"];

describe("the default board", () => {
	test("starts a project with five names to draw", () => {
		expect(DEFAULT_TEAM_CONFIG).toEqual({ teammates: NAMES });
		expect(DEFAULT_BOARD_CONFIG).toEqual({
			teammates: NAMES,
			wip: { perOwner: 1, plan: 3, execute: 5 },
			authority: "person",
			waiver: "off",
		});
	});

	test("a board nobody configured answers to a person, not to its own lead", () => {
		// Autonomy is a decision a file makes: a default of `lead` would grant judgement to a board
		// whose owner never said so (#1133).
		expect(DEFAULT_BOARD_CONFIG.authority).toBe("person");
	});

	test("a caller overrides one key and keeps the rest", () => {
		expect(boardConfig({ teammates: ["billing-lead"] })).toEqual({
			teammates: ["billing-lead"],
			wip: { perOwner: 1, plan: 3, execute: 5 },
			authority: "person",
			waiver: "off",
		});
	});
});

describe("normalizeTeamConfig", () => {
	test("an absent section is the default team", () => {
		expect(normalizeTeamConfig(undefined)).toEqual(DEFAULT_TEAM_CONFIG);
	});

	test("a stated list replaces the base, and an unstated one keeps it", () => {
		// The base is stated rather than left to the default, so the case is about the fallback and
		// not about what the default happens to hold.
		const base = { teammates: ["team-lead"] };
		expect(normalizeTeamConfig({ teammates: ["tom", "api-core"] }, base)).toEqual({ teammates: ["tom", "api-core"] });
		expect(normalizeTeamConfig({}, base)).toEqual({ teammates: ["team-lead"] });
	});

	test("an unstated list keeps the default underneath", () => {
		expect(normalizeTeamConfig({}).teammates).toEqual(DEFAULT_TEAM_CONFIG.teammates);
	});

	test("an empty list is a team of nobody, and stays empty", () => {
		expect(normalizeTeamConfig({ teammates: [] }, { teammates: ["tom"] }).teammates).toEqual([]);
		// And it clears the default team too: `[]` is a project saying nobody, not a file that said nothing.
		expect(normalizeTeamConfig({ teammates: [] }).teammates).toEqual([]);
	});

	test("a stated team keeps any label, in order, without a duplicate", () => {
		expect(normalizeTeamConfig({ teammates: ["Billing-Core", "tom", "billing-core"] }).teammates).toEqual([
			"billing-core",
			"tom",
		]);
	});
});

describe("normalizeAuthority", () => {
	test("reads the two words, and nothing else as autonomy", () => {
		expect(normalizeAuthority(undefined)).toBe("person");
		expect(normalizeAuthority("person")).toBe("person");
		expect(normalizeAuthority("lead")).toBe("lead");
		// Fail closed: a word this build does not know is the default, never the granting one.
		expect(normalizeAuthority("Lead")).toBe("person");
		expect(normalizeAuthority(true)).toBe("person");
		expect(normalizeAuthority("autonomous")).toBe("person");
	});

	test("a stated word wins over the base a nearer layer carries", () => {
		expect(normalizeAuthority("lead", "person")).toBe("lead");
		expect(normalizeAuthority("person", "lead")).toBe("person");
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
			team: { teammates: ["team-lead", "tom"] },
		});
		expect(await readBoardConfig(cwd, { agentDir: temps.track(tempDir("pi-board-agent-")) })).toEqual({
			wip: { perOwner: 1, plan: 2, execute: 4 },
			teammates: ["team-lead", "tom"],
			authority: "person",
			waiver: "off",
		});
	});

	test("each section is normalized over the global one key by key", async () => {
		const agentDir = agentWith({
			board: { wip: { perOwner: 1, plan: 1, execute: 2 } },
			team: { teammates: ["team-lead", "tom"] },
		});
		const cwd = projectWith({ team: { teammates: ["billing-lead"] } });
		// The project named its team and said nothing about the numbers, so the global answers hold.
		expect(await readBoardConfig(cwd, { agentDir })).toEqual({
			wip: { perOwner: 1, plan: 1, execute: 2 },
			teammates: ["billing-lead"],
			authority: "person",
			waiver: "off",
		});
	});

	test("a project that empties its team says so, and the global list does not come back", async () => {
		const agentDir = agentWith({ team: { teammates: ["team-lead", "tom"] } });
		const cwd = projectWith({ team: { teammates: [] } });
		expect((await readBoardConfig(cwd, { agentDir })).teammates).toEqual([]);
	});

	test("reads board.authority from the project, which is how a lead board is asked for", async () => {
		const cwd = projectWith({ board: { authority: "lead" } });
		expect((await readBoardConfig(cwd, { agentDir: temps.track(tempDir("pi-board-agent-")) })).authority).toBe("lead");
	});

	test("keeps the global authority when the project states none", async () => {
		const agentDir = agentWith({ board: { authority: "lead" } });
		const cwd = projectWith({ board: { wip: { plan: 2 } } });
		expect((await readBoardConfig(cwd, { agentDir })).authority).toBe("lead");
	});

	test("lets the project's own word win over the global one", async () => {
		const agentDir = agentWith({ board: { authority: "lead" } });
		const cwd = projectWith({ board: { authority: "person" } });
		expect((await readBoardConfig(cwd, { agentDir })).authority).toBe("person");
	});

	test("reads a word this build does not know as the person's pen", async () => {
		const cwd = projectWith({ board: { authority: "self" } });
		expect((await readBoardConfig(cwd, { agentDir: temps.track(tempDir("pi-board-agent-")) })).authority).toBe(
			"person",
		);
	});

	test("a malformed file is the default board, not a broken one", async () => {
		const cwd = projectWith("{ not json");
		expect(await readBoardConfig(cwd, { agentDir: temps.track(tempDir("pi-board-agent-")) })).toEqual(
			DEFAULT_BOARD_CONFIG,
		);
	});

	test("reads board.gate as the repository's own gate, and states none until a file does", async () => {
		const agentDir = temps.track(tempDir("pi-board-agent-"));
		expect((await readBoardConfig(projectWith({}), { agentDir })).gate).toBeUndefined();
		const declared = projectWith({ board: { gate: "  bun run check  " } });
		// Trimmed, because a command a person wrote arrives with the spaces they typed.
		expect((await readBoardConfig(declared, { agentDir })).gate).toBe("bun run check");
	});

	test("a gate that is not one line is no gate at all", async () => {
		const agentDir = temps.track(tempDir("pi-board-agent-"));
		for (const gate of ["", "   ", "make test\nrm -rf /", 42, ["bun", "test"]]) {
			const cwd = projectWith({ board: { gate } });
			expect((await readBoardConfig(cwd, { agentDir })).gate).toBeUndefined();
		}
	});
});

describe("boardConfigReader", () => {
	test("answers the record it already read while the documents are still", () => {
		const cwd = projectWith({ board: { authority: "lead" } });
		const read = boardConfigReader(cwd, { agentDir: temps.track(tempDir("pi-board-agent-")) });
		const first = read();
		expect(first.authority).toBe("lead");
		// The same answer, not a second parse: noise on the disk costs two stats, not a read.
		expect(read()).toBe(first);
	});

	test("obeys a document rewritten to the same length", () => {
		// A size would answer the stale number here, and the stamp's other half is the write time —
		// which the filesystem records under its clock's tick, so the case states the second write's
		// time rather than racing two writes into the same tick.
		const cwd = projectWith({ board: { wip: { plan: 3 } } });
		const read = boardConfigReader(cwd, { agentDir: temps.track(tempDir("pi-board-agent-")) });
		expect(read().wip.plan).toBe(3);
		writeFileSync(join(cwd, ".pi", "bytefly.json"), JSON.stringify({ board: { wip: { plan: 4 } } }));
		utimesSync(join(cwd, ".pi", "bytefly.json"), 0, 0);
		expect(read().wip.plan).toBe(4);
	});

	test("re-reads the defaults once a document that stated them is removed", () => {
		const cwd = projectWith({ board: { authority: "lead" } });
		const read = boardConfigReader(cwd, { agentDir: temps.track(tempDir("pi-board-agent-")) });
		expect(read().authority).toBe("lead");
		rmSync(join(cwd, ".pi", "bytefly.json"));
		expect(read().authority).toBe("person");
	});
});

describe("readTeamConfig", () => {
	test("reads the team alone, which is what the footer needs", () => {
		const cwd = projectWith({ board: { wip: { plan: 9 } }, team: { teammates: ["tom"] } });
		expect(readTeamConfig(cwd, { agentDir: temps.track(tempDir("pi-board-agent-")) })).toEqual({
			teammates: ["tom"],
		});
	});
});
