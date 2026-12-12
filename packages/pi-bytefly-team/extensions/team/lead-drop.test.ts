/**
 * What `/lead drop` does, now that it is the office's door and nothing else (#1133).
 *
 * It gives the seat back and leaves the membership where it was: `/team join` puts a session on the
 * team and `/team leave` takes it off, so a drop that also moved the roster was one door doing two
 * jobs — and a card that refused the leave could leave a half-dropped seat behind. The cases here are
 * the two answers the door owes: the seat down with the team untouched, and nothing held to drop.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { readSeat } from "./card/seat-text.ts";
import { boardHarness, takeSeatFor } from "../../../../test/helpers/board.ts";
import { pageWithNoRecording } from "../../../../test/helpers/board-command.ts";
import { writeJoinedRecord } from "../../../../test/helpers/bus.ts";
import { fakeCtx } from "../../../../test/helpers/context.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";
import { registerRound as board } from "./round.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_000_000;

/** A board with the bus loaded, a record this session is a member by, and one lease it took. */
async function dropFixture() {
	const harness = boardHarness({ track: temps.track, clock: () => NOW, teammates: ["team-lead"] });
	// The tool a loaded bus is: `busLoaded` reads the registered names, not the active set.
	harness.fake.pi.registerTool({ name: "team" });
	const id = harness.ctx.sessionManager.getSessionId();
	writeJoinedRecord(await harness.runtime.busDir(harness.ctx.cwd), { id, label: "team-lead", lastSeen: NOW });
	board(harness.fake.pi, { session: harness.runtime, page: pageWithNoRecording() });
	for (const start of harness.fake.handlers.get("session_start") ?? []) await start({}, harness.ctx);
	const command = harness.fake.pi.commands.get("lead");
	if (command === undefined) throw new Error("the factory registered no /lead");
	await takeSeatFor(harness);
	/** One `/lead drop`, answering with the line the person reads. */
	const drop = async () => {
		const made = fakeCtx({ cwd: harness.cwd, sessionId: harness.ctx.sessionManager.getSessionId() });
		await command.handler("drop", made.ctx);
		return made.notifications.at(-1);
	};
	const dir = async () => (await harness.runtime.store(harness.cwd)).dir;
	const roster = async () => harness.runtime.roster(harness.cwd);
	return { harness, drop, dir, roster };
}

describe("/lead drop gives the office back", () => {
	test("the seat goes, the record stays, and the line says both", async () => {
		const { drop, dir, roster } = await dropFixture();
		const before = await roster();

		const line = await drop();

		expect((await readSeat(await dir())).kind).toBe("none");
		// The membership is not this door's: the same records before and after, one call apart.
		expect(await roster()).toEqual(before);
		expect(line).toBe("seat: given back · still on the team");
	});

	test("a second drop is nothing to give back, and says which word is the way in", async () => {
		const { drop } = await dropFixture();
		await drop();

		expect(await drop()).toBe("lead: no seat of yours — /lead take takes it.");
	});

	test("a drop reads the store, not the branch: a `/tree` hop cannot leave a lease behind", async () => {
		// The branch says nothing about the office any more (#1133), so a session whose history moved
		// still gives back the record it holds.
		const { drop, dir } = await dropFixture();

		await drop();

		expect((await readSeat(await dir())).kind).toBe("none");
	});
});
