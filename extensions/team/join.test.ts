/**
 * `/team join <label>` — the door that takes the team's name, and writes nothing else.
 *
 * A join decides a name and asks the bus for one write: the record it serves, with `details.team.name`
 * in the same request (#1099). It does not rename the session, it does not edit the project's list, and
 * it writes no second store, so a teammate's name has one owner (card #1057). The cases are what each
 * door decides — a typed label, a drawn one, a name nothing may take — beside the joins that write
 * nothing at all: a refused one, and a bus that is not loaded.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { boardHarness } from "../../test/helpers/board.ts";
import { writeBusRecord } from "../../test/helpers/bus.ts";
import { fakeCtx } from "../../test/helpers/context.ts";
import { withAgentDir } from "../../test/helpers/env.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import { fakeDeliver, fakeTeam, heldNames, heldNamesOnBus, joinCommand } from "../../test/helpers/team-join.ts";
import { named } from "../../test/helpers/team-names.ts";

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
		const { team, wakes } = fakeTeam(board);
		const command = joinCommand(board, team);
		await command.handler("join billing-core", fakeCtx({ cwd: board.cwd, sessionId: "s-lead" }).ctx);
		await command.handler("join", fakeCtx({ cwd: board.cwd, sessionId: "s-lead" }).ctx);
		// The two asks this command builds, one per door. A record the bus already held disarmed is not
		// covered here — the fake has no mode, and this door asks `wake` whatever the record says, while
		// `joinTeam` is the door that replays a `listen: false`.
		expect(wakes).toEqual([true, true]);
	});

	test("names the session in the one write, beside the watch", async () => {
		const board = boardHarness({ now: NOW, project: false, track: temps.track });
		const { team, inputs } = fakeTeam(board);
		const command = joinCommand(board, team);
		const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
		await command.handler("join billing-core", ctx);
		// One request: the watch, and the block the bus stores without reading (#1098, #1099).
		expect(inputs).toEqual([{ wake: true, details: named("billing-core") }]);
		expect(await heldNamesOnBus(board)).toEqual(["billing-core"]);
		expect((await board.runtime.who(ctx, board.cwd)).name).toBe("billing-core");
		expect(notifications.at(-1)).toContain("team: on the team as billing-core, listening.");
		// The standing is the session's, not this command's: the board's own line reports the team
		// whichever door put it there, so this door has to record what it did.
		expect(board.runtime.team.last()).toEqual({ name: "billing-core", listening: true });
	});

	test("writes no teammate to the project: the record is the name, not the list", async () => {
		await withAgentDir(async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			teamProject(board.cwd, ["gavin", "lily"]);
			const command = joinCommand(board, fakeTeam(board).team);
			const { ctx, notifications, notices } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
			await command.handler("join bob", ctx);
			// A typed name is a teammate's, and the team holds it: the project's list is what a bare join
			// draws from, so a join that wrote it would be a second owner of the same word.
			expect(notifications.at(-1)).toContain("team: on the team as bob, listening.");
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
		const command = joinCommand(board, fakeTeam(board).team);
		const { ctx, notifications, notices } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
		await command.handler("join lily", ctx);
		const line = notifications.at(-1) ?? "";
		expect(line).toContain("team: on the team as lily");
		// The document is nobody's to replace, and the join does not need it: the record is the membership,
		// so a file that cannot be parsed is the pool's problem and not the join's.
		expect(notices.at(-1)?.kind).toBe("info");
		expect(await Bun.file(join(board.cwd, ".pi", "bytefly.json")).text()).toBe("{ not json");
	});

	test("a bare join draws the first free name of the default team", async () => {
		await withAgentDir(async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			const { team, inputs } = fakeTeam(board);
			const command = joinCommand(board, team);
			const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
			await command.handler("join", ctx);
			// `gavin` is the lead's name and a session may not take it, so the first free name of the
			// default list is the one drawn — and it goes on the record like any other.
			expect(inputs).toEqual([{ wake: true, details: named("tom") }]);
			expect(notifications.at(-1)).toContain("Team name from `team.teammates` — `/team join <label>` picks another.");
			expect(existsSync(join(board.cwd, ".pi", "bytefly.json"))).toBe(false);
		});
	});

	test("a bare join takes no name when the project states an empty team, and answers to its id", async () => {
		await withAgentDir(async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			// A stated empty list is the project saying nobody is on its team, which clears the default
			// roster: the join still lands, and no name is invented for it.
			teamProject(board.cwd, []);
			const { team, inputs } = fakeTeam(board);
			const command = joinCommand(board, team);
			const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
			await command.handler("join", ctx);
			expect(inputs).toEqual([{ wake: true }]);
			expect((await board.runtime.who(ctx, board.cwd)).name).toBeUndefined();
			expect(notifications.at(-1)).toBe(
				"team: on the team as s-lead, listening. teammate · no free name · 0 unread · `/team leave` to leave. No free name in `team.teammates` — `/team join <label>` picks one, and the id's tail stops being its name.",
			);
		});
	});

	test("a bare join keeps what the record already carries rather than drawing again", async () => {
		await withAgentDir(async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			teamProject(board.cwd, ["tom", "sam"]);
			// The record a previous join wrote: a bare join four turns later keeps the name it took.
			writeBusRecord(await board.runtime.busDir(board.cwd), {
				id: "s-lead",
				label: "sam",
				lastSeen: NOW,
				details: named("sam"),
			});
			const { team, inputs } = fakeTeam(board);
			const command = joinCommand(board, team);
			const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
			await command.handler("join", ctx);
			// The same name written again, which is one merge of the block it already holds: what a bare
			// join does not do is draw a second one.
			expect(inputs).toEqual([{ wake: true, details: named("sam") }]);
			expect(notifications.at(-1)).toContain("team: on the team as sam, listening.");
			expect(notifications.at(-1)).not.toContain("Team name from");
		});
	});

	test("a bare join takes the first name the team lists that nobody wears", async () => {
		await withAgentDir(async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			// A name the project signs with is not a name a session may take, and a name another record
			// wears is its own: `sam` is the first one this join can have.
			teamProject(board.cwd, ["gavin", "tom", "sam"], "gavin");
			await heldNames(board, ["tom"], NOW);
			const command = joinCommand(board, fakeTeam(board).team);
			const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
			await command.handler("join", ctx);
			expect(await heldNamesOnBus(board)).toEqual(["sam", "tom"]);
			expect(notifications.at(-1)).toContain("team: on the team as sam, listening.");
		});
	});

	test("the line offers only names a take would accept: nothing worn, retired or the lead's", async () => {
		await withAgentDir(async () => {
			const board = boardHarness({ now: NOW, project: false, track: temps.track });
			teamProject(board.cwd, ["gavin", "tom", "sam", "ada"], "gavin");
			await heldNames(board, ["tom"], NOW);
			const command = joinCommand(board, fakeTeam(board).team);
			const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
			await command.handler("join", ctx);
			// `sam` was taken by this join, `tom` is somebody's and `gavin` is the seat's, so the pool is one.
			expect(notifications.at(-1)).toContain("teammate · free: ada · 0 unread · `/team leave` to leave.");
		});
	});

	test("a typed name a live session wears is refused before the bus is asked", async () => {
		const board = boardHarness({ now: NOW, project: false, track: temps.track });
		await heldNames(board, ["tom"], NOW);
		const { team, inputs } = fakeTeam(board);
		const command = joinCommand(board, team);
		const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
		await command.handler("join tom", ctx);
		expect(notifications.at(-1)).toBe(
			'team: not on the team — the label "tom" is worn by s-tom; `--take` takes it, and that session is told.',
		);
		expect(inputs).toEqual([]);
	});

	test("`--take` takes the name from a live session and tells it", async () => {
		const board = boardHarness({ now: NOW, project: false, track: temps.track });
		await heldNames(board, ["tom"], NOW);
		const { team, inputs } = fakeTeam(board);
		const sent: Array<{ to: string; text: string }> = [];
		const command = joinCommand(board, team, {}, { deliver: fakeDeliver(sent) });
		const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
		await command.handler("join tom --take", ctx);
		expect(inputs).toEqual([{ wake: true, details: named("tom") }]);
		expect(sent).toEqual([{ to: "s-tom", text: 's-lead took the label "tom" — `/team join tom` takes it back.' }]);
		expect(notifications.at(-1)).toContain("Took it from tom, who was told.");
	});

	test("a second typed join replaces the first name, because the record holds one", async () => {
		const board = boardHarness({ now: NOW, project: false, track: temps.track });
		const command = joinCommand(board, fakeTeam(board).team);
		const { ctx } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
		await command.handler("join billing-core", ctx);
		await command.handler("join lily", ctx);
		expect(await heldNamesOnBus(board)).toEqual(["lily"]);
		expect((await board.runtime.who(ctx, board.cwd)).name).toBe("lily");
	});

	test("a refused join says why, claims nothing, and writes no teammate", async () => {
		const board = boardHarness({ now: NOW, project: false, track: temps.track });
		const { team, inputs } = fakeTeam(board, () => ({ ok: false, error: 'the label "core" is already in use.' }));
		const command = joinCommand(board, team);
		const { ctx, notifications } = fakeCtx({ cwd: board.cwd, sessionId: "s-lead" });
		await command.handler("join core", ctx);
		expect(notifications.at(-1)).toBe('team: not on the team — the label "core" is already in use.');
		// The bus was asked, and nothing followed it: no card, no record, no file.
		expect(inputs).toEqual([{ wake: true, details: named("core") }]);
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
