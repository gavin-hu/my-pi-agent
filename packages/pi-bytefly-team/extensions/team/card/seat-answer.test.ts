/**
 * Handing the seat to a peer the bus lists: a live record takes it, and one whose process stopped is
 * refused before the lease moves or a notice is written.
 *
 * The roster is read off the disk through the harness's own bus, so a case states the record a real
 * join leaves and lets the one liveness rule judge it: a pid no process can have is gone, a fresh
 * heartbeat is live. The notice is a seam `handAnswer` is handed, so a refused hand can assert that
 * nothing would have been sent.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { boardHarness, takeSeatFor } from "../../../../../test/helpers/board.ts";
import { writeBusRecord, writeJoinedRecord } from "../../../../../test/helpers/bus.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { named } from "../../../../../test/helpers/team-names.ts";
import type { Deliver, SendInput } from "../session/client.ts";
import { handedNotice, readSeat } from "./seat-text.ts";
import { actorOf } from "./session.ts";
import { handAnswer } from "./seat-answer.ts";

const NOW = 50_000;
const ME = "s-me";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** One hand on a board whose sender holds the seat, with the bus record a target would leave. */
async function handFixture(target: { id: string; label: string; pid?: number }) {
	const board = boardHarness({ track: temps.track, clock: () => NOW, now: NOW, sessionId: ME });
	const busDir = await board.runtime.busDir(board.cwd);
	writeJoinedRecord(busDir, { id: ME, label: "gavin", lastSeen: NOW, details: named("gavin") });
	if (target.pid === undefined) {
		writeJoinedRecord(busDir, {
			id: target.id,
			label: target.label,
			lastSeen: NOW,
			details: named(target.label),
		});
	} else {
		writeBusRecord(busDir, {
			id: target.id,
			label: target.label,
			lastSeen: NOW,
			pid: target.pid,
			watching: { armed: true, wake: true },
			details: named(target.label),
		});
	}
	await takeSeatFor(board);
	const store = await board.runtime.store(board.cwd);
	const sent: SendInput[] = [];
	const deliver: Deliver = {
		send: async (_ctx, input) => {
			sent.push(input);
			return { ok: true, delivered: [input.to], failed: [] };
		},
		peers: async () => undefined,
	};
	const me = actorOf(await board.runtime.who(board.ctx, board.cwd));
	const hand = (to: string) => handAnswer({ session: board.runtime, store, ctx: board.ctx, me, deliver, now: NOW, to });
	return { store, sent, hand };
}

/** A record whose process is not running: the pid is above every host's range, as `member/round.test.ts` uses. */
const DEAD = { id: "s-dead", label: "kate", pid: 999_999_999 };

describe("handing the seat to a stopped record", () => {
	test("refuses the gone label, moving no lease and writing no notice", async () => {
		const { store, sent, hand } = await handFixture(DEAD);

		const answer = await hand("kate");

		expect(answer).toEqual({ ok: false, error: 'no seat handed: no session on this bus answers to "kate".' });
		expect(await readSeat(store.dir)).toMatchObject({ kind: "lease", lease: { holder: { id: ME } } });
		expect(sent).toEqual([]);
	});

	test("refuses the gone id too, so an id spelling cannot seat a dead record", async () => {
		const { store, sent, hand } = await handFixture(DEAD);

		const answer = await hand("s-dead");

		expect(answer.ok).toBe(false);
		expect(await readSeat(store.dir)).toMatchObject({ kind: "lease", lease: { holder: { id: ME } } });
		expect(sent).toEqual([]);
	});

	test("hands the seat to a live peer and sends it the handed notice", async () => {
		const { store, sent, hand } = await handFixture({ id: "s-kate", label: "kate" });

		const answer = await hand("kate");

		expect(answer).toEqual({ ok: true, text: "seat: kate · handed from gavin" });
		expect(await readSeat(store.dir)).toMatchObject({ kind: "lease", lease: { holder: { id: "s-kate" } } });
		expect(sent).toEqual([{ kind: "event", to: "s-kate", text: handedNotice("gavin") }]);
	});
});
