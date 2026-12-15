/**
 * The one `team` section: who is on the team, how many cards a lane holds, who answers the pen,
 * what a card delegates, the repository gate and the mail ages.
 *
 * One reader for the section, so the cases here are about the list falling back over the global one
 * and about the project's file winning over the global one — the two ways a merged setting surprises
 * the person who set it — plus the default team, the one answer a project can state that is empty:
 * no team. The flat view and the effective ceilings are here too, because both read this section.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import {
	DEFAULT_TEAM_CONFIG,
	DEFAULT_WIP,
	effectiveAuthority,
	effectiveWaiver,
	MAX_WIP,
	normalizeAuthority,
	normalizeTeamConfig,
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
	test("starts a project with one team section and five names to draw", () => {
		expect(DEFAULT_TEAM_CONFIG).toEqual({
			names: NAMES,
			wip: { perOwner: 1, plan: 3, execute: 5 },
			pen: { authority: "person", waiver: "off" },
			contract: { deps: "closed", tests: "closed", paths: "closed" },
			land: { gate: undefined },
			mail: { ttlMinutes: 1_440, unheldGraceMinutes: 60, clearOnRead: false },
		});
		expect(DEFAULT_BOARD_CONFIG).toEqual({
			names: NAMES,
			wip: { perOwner: 1, plan: 3, execute: 5 },
			authority: "person",
			waiver: "off",
			contract: { deps: "closed", tests: "closed", paths: "closed" },
		});
	});

	test("a board nobody configured answers to a person, not to its own lead", () => {
		expect(DEFAULT_BOARD_CONFIG.authority).toBe("person");
		expect(DEFAULT_BOARD_CONFIG.waiver).toBe("off");
	});

	test("a caller overrides one key and keeps the rest", () => {
		expect(boardConfig({ names: ["billing-lead"] })).toEqual({
			names: ["billing-lead"],
			wip: { perOwner: 1, plan: 3, execute: 5 },
			authority: "person",
			waiver: "off",
			contract: { deps: "closed", tests: "closed", paths: "closed" },
		});
	});
});

describe("normalizeTeamConfig", () => {
	test("an absent section is the default team", () => {
		expect(normalizeTeamConfig(undefined)).toEqual(DEFAULT_TEAM_CONFIG);
	});

	test("a stated list replaces the base, and an unstated one keeps it", () => {
		const base = { ...DEFAULT_TEAM_CONFIG, names: ["team-lead"] };
		expect(normalizeTeamConfig({ names: ["tom", "api-core"] }, base).names).toEqual(["tom", "api-core"]);
		expect(normalizeTeamConfig({}, base).names).toEqual(["team-lead"]);
	});

	test("an unstated list keeps the default underneath", () => {
		expect(normalizeTeamConfig({}).names).toEqual(DEFAULT_TEAM_CONFIG.names);
	});

	test("an empty list is a team of nobody, and stays empty", () => {
		expect(normalizeTeamConfig({ names: [] }, { ...DEFAULT_TEAM_CONFIG, names: ["tom"] }).names).toEqual([]);
		expect(normalizeTeamConfig({ names: [] }).names).toEqual([]);
	});

	test("a stated team keeps any label, in order, without a duplicate", () => {
		expect(normalizeTeamConfig({ names: ["Billing-Core", "tom", "billing-core"] }).names).toEqual([
			"billing-core",
			"tom",
		]);
	});

	test("layers every nested leaf over its base and clamps unknown words safe", () => {
		const normalized = normalizeTeamConfig({
			wip: { plan: 2 },
			pen: { authority: "lead", waiver: "nope" },
			contract: { deps: "open", tests: "bad" },
			land: { gate: "  bun run check  " },
			mail: { ttlMinutes: 30, clearOnRead: true },
		});
		expect(normalized.wip).toEqual({ perOwner: 1, plan: 2, execute: 5 });
		expect(normalized.pen).toEqual({ authority: "lead", waiver: "off" });
		expect(normalized.contract).toEqual({ deps: "open", tests: "closed", paths: "closed" });
		expect(normalized.land.gate).toBe("bun run check");
		expect(normalized.mail).toEqual({ ttlMinutes: 30, unheldGraceMinutes: 60, clearOnRead: true });
		const base = normalizeTeamConfig({ pen: { authority: "lead", waiver: "lead" }, mail: { ttlMinutes: 20 } });
		const next = normalizeTeamConfig({ pen: { authority: "self" }, mail: { unheldGraceMinutes: 0 } }, base);
		expect(next.pen).toEqual({ authority: "person", waiver: "lead" });
		expect(next.mail).toEqual({ ttlMinutes: 20, unheldGraceMinutes: 0, clearOnRead: false });
	});
});

describe("normalizeAuthority", () => {
	test("reads the two words, and nothing else as autonomy", () => {
		expect(normalizeAuthority(undefined)).toBe("person");
		expect(normalizeAuthority("person")).toBe("person");
		expect(normalizeAuthority("lead")).toBe("lead");
		expect(normalizeAuthority("Lead")).toBe("person");
		expect(normalizeAuthority(true)).toBe("person");
		expect(normalizeAuthority("autonomous")).toBe("person");
	});

	test("a stated word wins over the base a nearer layer carries", () => {
		expect(normalizeAuthority("lead", "person")).toBe("lead");
		expect(normalizeAuthority("person", "lead")).toBe("person");
	});
});

describe("teams wip", () => {
	test("each limit falls back on its own and is clamped", () => {
		expect(normalizeTeamConfig({ wip: { plan: 2 } }).wip).toEqual({ perOwner: 1, plan: 2, execute: 5 });
		expect(normalizeTeamConfig({ wip: { perOwner: 1, plan: 0, execute: 99 } }).wip).toEqual({
			perOwner: 1,
			plan: 1,
			execute: MAX_WIP,
		});
	});
});

describe("effective ceilings", () => {
	test("authority is the stricter of board and contract", () => {
		expect(effectiveAuthority("lead", { authority: "person" })).toBe("person");
		expect(effectiveAuthority("lead", { authority: "lead" })).toBe("lead");
		expect(effectiveAuthority("lead", {})).toBe("lead");
		expect(effectiveAuthority("person", { authority: "lead" })).toBe("person");
		expect(effectiveAuthority("person", {})).toBe("person");
	});

	test("waiver is the stricter of board and contract", () => {
		expect(effectiveWaiver("off", { waiver: "lead" })).toBe("off");
		expect(effectiveWaiver("lead", { waiver: "off" })).toBe("off");
		expect(effectiveWaiver("lead", { waiver: "lead" })).toBe("lead");
		expect(effectiveWaiver("lead", {})).toBe("lead");
	});
});

describe("readBoardConfig", () => {
	test("reads team.wip and the names from the project's bytefly.json", async () => {
		const cwd = projectWith({
			team: { wip: { perOwner: 1, plan: 2, execute: 4 }, names: ["team-lead", "tom"] },
		});
		expect(await readBoardConfig(cwd, { agentDir: temps.track(tempDir("pi-board-agent-")) })).toEqual({
			wip: { perOwner: 1, plan: 2, execute: 4 },
			names: ["team-lead", "tom"],
			authority: "person",
			waiver: "off",
			contract: { deps: "closed", tests: "closed", paths: "closed" },
		});
	});

	test("the section is normalized over the global one leaf by leaf", async () => {
		const agentDir = agentWith({
			team: {
				wip: { perOwner: 1, plan: 1, execute: 2 },
				names: ["team-lead", "tom"],
				pen: { authority: "lead" },
				contract: { tests: "lead" },
			},
		});
		const cwd = projectWith({ team: { names: ["billing-lead"] } });
		const read = await readBoardConfig(cwd, { agentDir });
		expect(read.wip).toEqual({ perOwner: 1, plan: 1, execute: 2 });
		expect(read.names).toEqual(["billing-lead"]);
		expect(read.authority).toBe("lead");
		expect(read.contract.tests).toBe("lead");
	});

	test("a project that empties its team says so, and the global list does not come back", async () => {
		const agentDir = agentWith({ team: { names: ["team-lead", "tom"] } });
		const cwd = projectWith({ team: { names: [] } });
		expect((await readBoardConfig(cwd, { agentDir })).names).toEqual([]);
	});

	test("reads team.pen.authority from the project, which is how a lead board is asked for", async () => {
		const cwd = projectWith({ team: { pen: { authority: "lead" } } });
		expect((await readBoardConfig(cwd, { agentDir: temps.track(tempDir("pi-board-agent-")) })).authority).toBe("lead");
	});

	test("keeps the global authority when the project states none", async () => {
		const agentDir = agentWith({ team: { pen: { authority: "lead" } } });
		const cwd = projectWith({ team: { wip: { plan: 2 } } });
		expect((await readBoardConfig(cwd, { agentDir })).authority).toBe("lead");
	});

	test("lets the project's own word win over the global one", async () => {
		const agentDir = agentWith({ team: { pen: { authority: "lead" } } });
		const cwd = projectWith({ team: { pen: { authority: "person" } } });
		expect((await readBoardConfig(cwd, { agentDir })).authority).toBe("person");
	});

	test("reads a word this build does not know as the person's pen", async () => {
		const cwd = projectWith({ team: { pen: { authority: "self" } } });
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

	test("reads team.land.gate as the repository's own gate, and states none until a file does", async () => {
		const agentDir = temps.track(tempDir("pi-board-agent-"));
		expect((await readBoardConfig(projectWith({}), { agentDir })).gate).toBeUndefined();
		const declared = projectWith({ team: { land: { gate: "  bun run check  " } } });
		expect((await readBoardConfig(declared, { agentDir })).gate).toBe("bun run check");
	});

	test("a gate that is not one line is no gate at all", async () => {
		const agentDir = temps.track(tempDir("pi-board-agent-"));
		for (const gate of ["", "   ", "make test\nrm -rf /", 42, ["bun", "test"]]) {
			const cwd = projectWith({ team: { land: { gate } } });
			expect((await readBoardConfig(cwd, { agentDir })).gate).toBeUndefined();
		}
	});
});

describe("boardConfigReader", () => {
	test("answers the record it already read while the documents are still", () => {
		const cwd = projectWith({ team: { pen: { authority: "lead" } } });
		const read = boardConfigReader(cwd, { agentDir: temps.track(tempDir("pi-board-agent-")) });
		const first = read();
		expect(first.authority).toBe("lead");
		expect(read()).toBe(first);
	});

	test("obeys a document rewritten to the same length", () => {
		const cwd = projectWith({ team: { wip: { plan: 3 } } });
		const read = boardConfigReader(cwd, { agentDir: temps.track(tempDir("pi-board-agent-")) });
		expect(read().wip.plan).toBe(3);
		writeFileSync(join(cwd, ".pi", "bytefly.json"), JSON.stringify({ team: { wip: { plan: 4 } } }));
		utimesSync(join(cwd, ".pi", "bytefly.json"), 0, 0);
		expect(read().wip.plan).toBe(4);
	});

	test("re-reads the defaults once a document that stated them is removed", () => {
		const cwd = projectWith({ team: { pen: { authority: "lead" } } });
		const read = boardConfigReader(cwd, { agentDir: temps.track(tempDir("pi-board-agent-")) });
		expect(read().authority).toBe("lead");
		rmSync(join(cwd, ".pi", "bytefly.json"));
		expect(read().authority).toBe("person");
	});
});

describe("readTeamConfig", () => {
	test("reads the whole section alone, which is what mail and the footer need", () => {
		const cwd = projectWith({ team: { wip: { plan: 9 }, names: ["tom"], mail: { clearOnRead: true } } });
		expect(readTeamConfig(cwd, { agentDir: temps.track(tempDir("pi-board-agent-")) })).toEqual({
			...DEFAULT_TEAM_CONFIG,
			wip: { ...DEFAULT_WIP, plan: 9 },
			names: ["tom"],
			mail: { ...DEFAULT_TEAM_CONFIG.mail, clearOnRead: true },
		});
	});
});
