/**
 * What `/lead drop` does to the team: the roster is restored, not reset.
 *
 * The mode's own join is the only thing it gives back, so the two cases that matter are the ones a
 * plain leave cannot tell apart — a session the mode recruited goes back off the team, and a session
 * that was a teammate before the seat stays one. The third case is the partial the mode may leave:
 * a card that refuses the leave, under a seat that is already given back.
 *
 * The branch is what carries `joined`, so each case hands in the entry the runtime would have written:
 * a real host appends it, and `fakeCtx` does not, which is why it is spelled out here.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LEAD_MODE_ENTRY_TYPE } from "../../lib/host/mode-state.ts";
import type { Unregister } from "../../lib/session/client.ts";
import { readSeat } from "../../lib/workflow/seat-lease.ts";
import { actorOf } from "../../lib/workflow/session.ts";
import { boardHarness, takeSeatFor } from "../../test/helpers/board.ts";
import { pageWithNoRecording } from "../../test/helpers/board-command.ts";
import { registeredRecord } from "../../test/helpers/bus.ts";
import { fakeCtx } from "../../test/helpers/context.ts";
import { boardCard } from "../../test/helpers/fixtures/board.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import board from "./index.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_000_000;

/** The branch the mode is standing on, as `apply` wrote it: `joined` only when the mode recruited. */
function seatBranch(options: { joined?: true } = {}): unknown[] {
	return [
		{
			type: "custom",
			customType: LEAD_MODE_ENTRY_TYPE,
			data: { enabled: true, removed: [], ...(options.joined === true ? { joined: true } : {}) },
		},
	];
}

/** A board with the bus loaded, one lease this session took, and a leave that records when it ran. */
async function dropFixture() {
	const harness = boardHarness({ track: temps.track, clock: () => NOW, teammates: ["team-lead"] });
	// The tool a loaded bus is: `busLoaded` reads the registered names, not the active set.
	harness.fake.pi.registerTool({ name: "session" });
	/** Whether a lease was still on disk when the leave ran: the seat must go first. */
	const leaves: boolean[] = [];
	const leave: Unregister = {
		unregister: async (ctx) => {
			const store = await harness.runtime.store(ctx.cwd);
			leaves.push((await readSeat(store.dir)).kind === "lease");
			const id = harness.ctx.sessionManager.getSessionId();
			return {
				ok: true,
				removed: true,
				record: registeredRecord("team-lead", undefined, id),
				released: ["lib/workflow/leave.ts"],
			};
		},
	};
	board(harness.fake.pi, { session: harness.runtime, page: pageWithNoRecording(), leave });
	for (const start of harness.fake.handlers.get("session_start") ?? []) await start({}, harness.ctx);
	const command = harness.fake.pi.commands.get("lead");
	if (command === undefined) throw new Error("the factory registered no /lead");
	await takeSeatFor(harness);
	/** One `/lead drop` on the branch a case names, answering with the line the person reads. */
	const drop = async (branch: unknown[] = seatBranch()) => {
		const made = fakeCtx({ cwd: harness.cwd, sessionId: harness.ctx.sessionManager.getSessionId(), branch });
		await command.handler("drop", made.ctx);
		return made.notifications.at(-1);
	};
	const dir = async () => (await harness.runtime.store(harness.cwd)).dir;
	return { harness, leaves, drop, dir };
}

describe("/lead drop restores the roster", () => {
	test("a session this mode recruited goes back off the team, after the seat is down", async () => {
		const { leaves, drop, dir } = await dropFixture();

		const line = await drop(seatBranch({ joined: true }));

		expect(leaves).toEqual([false]);
		expect((await readSeat(await dir())).kind).toBe("none");
		expect(line).toContain("lead mode off · seat given back · off the team as ");
	});

	test("a teammate the mode found is still a teammate afterwards", async () => {
		const { leaves, drop, dir } = await dropFixture();

		const line = await drop(seatBranch());

		// No leave at all: the record was not this mode's, so it is not this mode's to remove.
		expect(leaves).toEqual([]);
		expect((await readSeat(await dir())).kind).toBe("none");
		expect(line).toBe("lead mode off · seat given back · still on the team");
	});

	test("a card that refuses the leave is a clause under a seat already given back", async () => {
		const { harness, leaves, drop, dir } = await dropFixture();
		const store = await harness.runtime.store(harness.cwd);
		// The owner the leave compares against: the name a card op is written as, not a guess at it.
		const me = actorOf(await harness.runtime.who(harness.ctx, harness.cwd));
		const owner = { ...(me.id === undefined ? {} : { id: me.id }), label: me.label };
		mkdirSync(join(store.dir, "cards"), { recursive: true });
		writeFileSync(
			// The reader takes `0001.json` and up: a card file is named at four digits (#1 is `0001`).
			join(store.dir, "cards", "0001.json"),
			JSON.stringify(boardCard("1", { lane: "execute", title: "Mine", owner })),
		);

		const line = await drop(seatBranch({ joined: true }));

		// The mode ends either way: the seat is what it is, and the card holds only the leave.
		expect((await readSeat(await dir())).kind).toBe("none");
		expect(leaves).toEqual([]);
		expect(line).toContain("lead mode off · seat given back");
		expect(line).toContain("#1 execute is yours");
	});
});
