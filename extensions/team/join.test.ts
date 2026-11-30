/**
 * `/team join <label>` — the door that takes the team, and writes nothing else.
 *
 * A join asks the bus for a record and records the slot; it does not rename the session, and it
 * does not edit the project's list, so a teammate's name has one owner (card #1057). The cases are
 * what each door asks for — a typed label, a drawn one, a name Pi already has, an id-derived
 * fallback — beside the joins that write nothing at all: a refused one, and a bus that is not
 * loaded.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentLabel } from "../../lib/session-address.ts";
import { boardHarness } from "../../test/helpers/board.ts";
import { fakeTeam, fakeDeliver, heldLabels, heldSlot, heldSlotNames, joinCommand } from "../../test/helpers/team-join.ts";
import { fakeCtx } from "../../test/helpers/context.ts";
import { withAgentDir } from "../../test/helpers/env.ts";
import { writeBusRecord } from "../../test/helpers/bus.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_760_000_000_000;

/** The project document at `cwd`, written the way the board reads it. */
function project(cwd: string, document: unknown): void {
	mkdirSync(join(cwd, ".pi"), { recursive: true });
	writeFileSync(join(cwd, ".pi", "bytefly.json"), typeof document === "string" ? document : JSON.stringify(document));
}

/** A project whose team is `teammates`, signed by `lead` when the case needs one. */
function teamProject(cwd: string, teammates: readonly string[], lead?: string): void {
	project(cwd, { team: { ...(lead === undefined ? {} : { lead }), teammates } });
}

describe("/team join", () => {
	test("asks for wake at both doors, so mail starts an idle session's turn", async () => {
		const board = boardHarness({ now: NOW, project: false, track: temps.track });
		const { team, wakes } = fakeTeam();
		const command = joinCommand(board, team);
		await command.handler("join billing-core", fakeCtx({ cwd: board.cwd, sessionId: "s-lead" }).ctx);
		await command.handler("join", fakeCtx({ cwd: board.cwd, sessionId: "s-lead" }).ctx);
		// The two asks this command builds, one per door. A record the bus already held disarmed is not
		// covered here — the fake has no mode, and this door asks `wake` whatever the record says, while
		// `joinTeam` is the door that replays a `listen: false`.
		expect(wakes).toEqual([true, true]);
	});

	test("holds the name it was given, and asks the bus for nothing but the watch", async () => {
		const board = boardHarness({ now: NOW, project: false, track: temps.track });
		const { team, inputs } = fakeTeam();
		const command = joinCommand(board, team);
		const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
		await command.handler("join billing-core", ctx);
		expect(await heldSlotNames(board)).toEqual(["billing-core"]);
		// The request is the watch and no address: the bus derives one, and a name is the slot's.
		expect(inputs).toEqual([{ wake: true }]);
		expect(notifications.at(-1)).toBe(
			"team: on the team as billing-core, listening. teammate · free: gavin, tom, jack +2 · 0 unread · `/team exit` to leave.",
		);
		// The standing is the session's, not this command's: `/board status` reports the team
		// whichever door put it there, so this door has to record what it did.
		expect(board.runtime.team.last()).toEqual({
			ok: true,
			label: "billing-lead",
			watching: { armed: true, wake: false },
		});
	});

	test("writes no teammate to the project: the slot is the name, not the list", async () => {
		await withAgentDir(async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			teamProject(board.cwd, ["gavin", "lily"]);
			const command = joinCommand(board, fakeTeam().team);
			const { ctx, notifications, notices } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
			await command.handler("join bob", ctx);
			// A typed label is a teammate's name, and the team holds it: the project's list is what a
			// bare join draws from, so a join that wrote it would be a second owner of the same word.
			expect(notifications.at(-1)).toBe(
				"team: on the team as bob, listening. teammate · free: gavin, lily · 0 unread · `/team exit` to leave.",
			);
			expect(notices.at(-1)?.kind).toBe("info");
			const document = JSON.parse(await Bun.file(join(board.cwd, ".pi", "bytefly.json")).text()) as {
				team?: { teammates?: readonly string[] };
			};
			expect(document.team?.teammates).toEqual(["gavin", "lily"]);
		});
	});

	test("a join that cannot read the project still lands, and says nothing about a bar", async () => {
		const board = boardHarness({ now: NOW, project: false, track: temps.track });
		project(board.cwd, "{ not json");
		const command = joinCommand(board, fakeTeam().team);
		const { ctx, notifications, notices } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
		await command.handler("join lily", ctx);
		const line = notifications.at(-1) ?? "";
		expect(line).toContain("team: on the team as lily");
		// The document is nobody's to replace, and the join does not need it: the record and the slot are
		// the membership, so a file that cannot be parsed is the pool's problem and not the join's.
		expect(notices.at(-1)?.kind).toBe("info");
		expect(await Bun.file(join(board.cwd, ".pi", "bytefly.json")).text()).toBe("{ not json");
	});

	test("a bare join draws the first free name of the default team", async () => {
		await withAgentDir(async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			const { team, inputs } = fakeTeam();
			const command = joinCommand(board, team);
			const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
			await command.handler("join", ctx);
			// `gavin` is the default lead's name and a session may not take it, so the first free name
			// of the default five is the one drawn — and it is the slot's, not the bus's.
			expect(await heldSlotNames(board)).toEqual(["tom"]);
			expect(inputs).toEqual([{ wake: true }]);
			expect(notifications.at(-1)).toBe(
				"team: on the team as tom, listening. teammate · free: gavin, jack, mike +1 · 0 unread · `/team exit` to leave. Team name from `team.teammates` — `/team join <label>` picks another.",
			);
			expect(existsSync(join(board.cwd, ".pi", "bytefly.json"))).toBe(false);
		});
	});

	test("a bare join draws the id-derived name when the project states an empty team", async () => {
		await withAgentDir(async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			// A stated empty list is the project saying nobody is on its team, which clears the default
			// roster: this is the only state left in which `team-agent-<id>` is the name a join draws.
			teamProject(board.cwd, []);
			const { team, inputs } = fakeTeam();
			const command = joinCommand(board, team);
			const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
			await command.handler("join", ctx);
			const drawn = agentLabel("s-lead");
			expect(await heldSlotNames(board)).toEqual([drawn]);
			expect(inputs).toEqual([{ wake: true }]);
			// Nothing was picked, so the line says nothing about where a name came from.
			expect(notifications.at(-1)).toBe(
				`team: on the team as ${drawn}, listening. teammate · no free name · 0 unread · \`/team exit\` to leave.`,
			);
		});
	});

	test("a bare join keeps the two words apart: Pi's title is the address, the team's name is the slot", async () => {
		await withAgentDir(async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			teamProject(board.cwd, ["tom"]);
			const command = joinCommand(board, fakeTeam().team);
			const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead", sessionName: "billing-lead" });
			await command.handler("join", ctx);
			// The title a person chose names the transport; the name a card is owned by is the team's,
			// and a join never writes one over the other (card #1059).
			expect(await board.runtime.who(ctx, board.cwd)).toEqual({
				id: "s-lead",
				name: "tom",
				address: "billing-lead",
			});
			expect(notifications.at(-1)).toBe(
				"team: on the team as tom, listening. teammate · no free name · 0 unread · `/team exit` to leave. Team name from `team.teammates` — `/team join <label>` picks another.",
			);
		});
	});

	test("a bare join takes the first name the team lists that nobody holds", async () => {
		await withAgentDir(async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			// A name the project signs with is not a name a session may take, and a name another record
			// holds waits for the pruner: `sam` is the first one this join can have.
			teamProject(board.cwd, ["gavin", "tom", "sam"], "gavin");
			await heldLabels(board, ["tom"], NOW);
			const command = joinCommand(board, fakeTeam().team);
			const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
			await command.handler("join", ctx);
			expect(await heldSlotNames(board)).toEqual(["sam"]);
			expect(notifications.at(-1)).toBe(
				"team: on the team as sam, listening. teammate · free: gavin · 0 unread · `/team exit` to leave. Team name from `team.teammates` — `/team join <label>` picks another.",
			);
		});
	});

	test("a bare join draws the name when the team can give none", async () => {
		await withAgentDir(async () => {
			const drawn = agentLabel("s-lead");
			// Two ways a list gives nothing: it names only the lead, and every name it names is held.
			for (const [teammates, held] of [
				[["gavin"], []],
				[
					["tom", "sam"],
					["tom", "sam"],
				],
			] as const) {
				const board = boardHarness({ now: NOW, project: false, track: temps.track });
				teamProject(board.cwd, teammates, "gavin");
				await heldLabels(board, held, NOW);
				const command = joinCommand(board, fakeTeam().team);
				const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
				await command.handler("join", ctx);
				expect(await heldSlotNames(board)).toEqual([drawn]);
				// Nothing was picked, so the line says nothing about where a name came from — only what the
				// pool still holds, which is the list less the names this case has somebody holding.
				const freeNames = teammates.filter((name) => !new Set<string>(held).has(name));
				const pool = freeNames.length === 0 ? "no free name" : `free: ${freeNames.join(", ")}`;
				expect(notifications.at(-1)).toBe(
					`team: on the team as ${drawn}, listening. teammate · ${pool} · 0 unread · \`/team exit\` to leave.`,
				);
			}
		});
	});

	test("a bare join holds the team's name even when the record already holds an address", async () => {
		await withAgentDir(async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			teamProject(board.cwd, ["tom"]);
			// A record a `/resume` or an earlier bus start left holds the address; the name a card is
			// owned by comes from the team, and the record's word is not it.
			writeBusRecord(await board.runtime.busDir(board.cwd), { id: "s-lead", label: "ops-helper", lastSeen: NOW });
			const command = joinCommand(board, fakeTeam().team);
			const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
			await command.handler("join", ctx);
			expect(await heldSlotNames(board)).toEqual(["tom"]);
			expect((await board.runtime.who(ctx, board.cwd)).address).toBe("ops-helper");
			expect(notifications.at(-1)).toBe(
				"team: on the team as tom, listening. teammate · no free name · 0 unread · `/team exit` to leave. Team name from `team.teammates` — `/team join <label>` picks another.",
			);
		});
	});

	test("a second typed join puts the first name down, so the session draws one", async () => {
		const board = boardHarness({ now: NOW, project: false, track: temps.track });
		const command = joinCommand(board, fakeTeam().team);
		const { ctx } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
		await command.handler("join billing-core", ctx);
		await command.handler("join lily", ctx);
		// Two slots for one session draw no name at all (`slotNameOf`), so a rename has to leave one.
		expect(await heldSlotNames(board)).toEqual(["lily"]);
		expect((await board.runtime.who(ctx, board.cwd)).name).toBe("lily");
	});

	test("a bare join draws a free name and sheds the pile a rename left, leaving one", async () => {
		await withAgentDir(async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			// Two names for this session before it joins, which is the state a rename used to leave behind.
			await heldSlot(board, "mike", "lead", NOW);
			await heldSlot(board, "old", "lead", NOW);
			const command = joinCommand(board, fakeTeam().team);
			const { ctx } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
			await command.handler("join", ctx);
			// `gavin` is the lead's name and `mike` is held, so the first free name of the default five is `tom`.
			expect(await heldSlotNames(board)).toEqual(["tom"]);
			expect((await board.runtime.who(ctx, board.cwd)).name).toBe("tom");
		});
	});

	test("a refused join says why, claims nothing, and writes no teammate", async () => {
		const board = boardHarness({ now: NOW, project: false, track: temps.track });
		const { team, inputs } = fakeTeam(() => ({ ok: false, error: 'the label "core" is already in use.' }));
		const command = joinCommand(board, team);
		const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
		await command.handler("join core", ctx);
		expect(notifications.at(-1)).toBe('team: not on the team — the label "core" is already in use.');
		// The bus was asked, and nothing followed it: no card, no slot, no file.
		expect(inputs).toEqual([{ wake: true }]);
		expect(existsSync(join(board.cwd, ".pi", "bytefly.json"))).toBe(false);
	});

	test("answers the bus's own sentence when there is no bus to join", async () => {
		const board = boardHarness({ now: NOW, project: false, track: temps.track });
		// No `session` tool is registered, which is how `board` and `team` loaded alone look.
		const command = joinCommand(board);
		const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
		await command.handler("join billing-core", ctx);
		expect(notifications.at(-1)).toBe("team: not on the team — the session bus is not loaded");
		expect(existsSync(join(board.cwd, ".pi", "bytefly.json"))).toBe(false);
	});
});
