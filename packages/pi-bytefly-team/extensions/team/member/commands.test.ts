/**
 * `/team`'s words: what the command is called, and the block a reader gets after a typo.
 *
 * The round it prints is `round.test.ts`'s subject. What is here mounts the command and asks only
 * what a person types — the description a lead reads in the command list, and the usage block that
 * answers `help` and a word it does not know.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { ensureHostIdentity } from "@gavin-hu/pi-bytefly/lib/record/session/hosts.ts";
import { LEAD_ROUND } from "@gavin-hu/pi-bytefly/lib/record/team/round-text.ts";
import { registeredRecord, writeBusRecord } from "../../../../../test/helpers/bus.ts";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { teamCommandHarness } from "../../../../../test/helpers/team.ts";
import { fakeTeam } from "../../../../../test/helpers/team-join.ts";
import { TEAM_DESCRIPTION } from "./commands.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_760_000_000_000;

/** The command on a board of this suite's; the wiring is `test/helpers/team.ts`, shared with the
 * completer's suite. */
const mount = teamCommandHarness(NOW, temps.track);

describe("the command", () => {
	test("is registered under its own name, and prints the board it reads", async () => {
		const { command, ctx, notifications } = mount();
		// The round's own line, from `lib/record/workflow/round-text.ts`: `team`'s lead guideline says the same
		// sentence, so the two surfaces that name the round cannot describe it differently.
		expect(command.description).toContain(LEAD_ROUND);
		// An empty board through the real store, so the command's three reads (cards, bus,
		// clock) are the shipped ones.
		await command.handler("", ctx);
		expect(notifications.at(-1)).toBe("team: nothing to report — the board is empty");
	});

	test("answers about one member, and says when this repository has no bus", async () => {
		const { command, ctx, notifications } = mount();
		await command.handler("billing-core", ctx);
		// The question reads the same store and roster the round does, through the shipped readers: a
		// harness with no bus directory is the fact it must state rather than a failure.
		expect(notifications.at(-1)).toBe("team: no session bus on this repository — nobody has joined");
	});
});

describe("the bar hears a door", () => {
	/** How many times a door told the bar to look again, and the seam that counts them. */
	function announced() {
		const seen: number[] = [];
		return { seen, announce: async () => void seen.push(1) };
	}

	test("a landed join announces the membership it took, and the leave announces the clear", async () => {
		const join = announced();
		const { command, ctx } = mount({ team: fakeTeam().team, announce: join.announce });
		await command.handler("join billing-core", ctx);
		// One event, on the frame the command returns: a command starts no turn, so a door that waited
		// for one would be a chip the bar draws at the next message or never.
		expect(join.seen).toEqual([1]);

		const leaving = announced();
		const leave = mount({
			leave: {
				unregister: async () => ({ ok: true, removed: true, record: registeredRecord("billing-lead"), released: [] }),
			},
			announce: leaving.announce,
		});
		await leave.command.handler("leave", leave.ctx);
		expect(leaving.seen).toEqual([1]);
	});

	test("a refused join announces nothing, so no chip is drawn for a name it never took", async () => {
		const join = announced();
		const { command, ctx } = mount({
			team: fakeTeam(undefined, () => ({ ok: false, error: "the bus refused" })).team,
			announce: join.announce,
		});
		await command.handler("join billing-core", ctx);
		expect(join.seen).toEqual([]);
	});

	test("a refused leave announces nothing, because the session still holds its name", async () => {
		const leaving = announced();
		const { command, ctx } = mount({
			leave: { unregister: async () => ({ ok: false, error: "the bus refused" }) },
			announce: leaving.announce,
		});
		await command.handler("leave", ctx);
		expect(leaving.seen).toEqual([]);
	});
});

describe("its words", () => {
	test("describes the round and the two words a person types, and no more", () => {
		// One sentence, shared with the guideline that says whose round it is, then the doors. No word
		// is described twice, which is what the usage block this description replaced always drifted into.
		expect(TEAM_DESCRIPTION).toContain(LEAD_ROUND);
		expect(TEAM_DESCRIPTION).toContain("/team join");
		expect(TEAM_DESCRIPTION).toContain("/team leave");
		expect(TEAM_DESCRIPTION).not.toContain("/team who");
	});

	test("reads a word it does not know as a member's name, and says which member it is not", async () => {
		const { command, ctx, notifications } = mount();
		// `who` was a word and is a member's name now, so it takes the label path: the answer names the bus
		// this repository has not got rather than a usage block the surface no longer keeps.
		await command.handler("who", ctx);
		expect(notifications.at(-1)).toBe("team: no session bus on this repository — nobody has joined");
	});
});

describe("a member whose process has died", () => {
	test("is a gone row, not a live one, when this machine can name itself", async () => {
		// The bug this card was opened for: a read that names no machine marks every record this build
		// wrote as a stranger's, the pid half of the rule is skipped, and a corpse stays `live` for the
		// whole `SESSION_TTL_MS` window. A host identity is what makes the two reads differ, which is why
		// the fixture writes one; the heartbeat is fresh and only the process is gone.
		const agentDir = temps.track(tempDir("pi-agent-host-"));
		const host = (await ensureHostIdentity(agentDir)).id;
		const { command, ctx, notifications, board } = mount({ agentDir });
		writeBusRecord(await board.runtime.busDir(board.cwd), {
			id: "s-dead",
			label: "billing-core",
			lastSeen: NOW,
			pid: 999_999_999,
			host,
		});
		await command.handler("", ctx);
		expect(notifications.at(-1)).toContain("billing-core — idle · gone");
	});
});
