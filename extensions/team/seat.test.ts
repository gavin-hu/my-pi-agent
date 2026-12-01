/**
 * `team seat`: the round's door onto the lead's lease.
 *
 * The store's own rules are proved in `lib/workflow/seat-lease.test.ts`, and the mode's in
 * `extensions/board/seat.test.ts`. What is left for this file is the answering — which verb each
 * call means, the line the model reads, and the one notice a displacement or a hand owes — with the
 * bus handed in, so a notice is a recorded sentence rather than a claim.
 */

import { afterAll, describe, expect, test } from "bun:test";
import type { Deliver } from "../../lib/session/client.ts";
import { readSeat, type SeatLease, takeSeat } from "../../lib/workflow/seat-lease.ts";
import { actorOf } from "../../lib/workflow/session.ts";
import { boardHarness } from "../../test/helpers/board.ts";
import { writeJoinedRecord } from "../../test/helpers/bus.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import { named } from "../../test/helpers/team-names.ts";
import { type SeatAnswer, seatVerb } from "./seat.ts";
import type { SeatVerb } from "./types.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_000_000;

/** One board, one sender, and the `team seat` call a case makes over them. */
async function harness() {
	const board = boardHarness({ track: temps.track, now: NOW });
	const sent: Array<{ to: string; text: string }> = [];
	// The channels this call announced, kept apart from the mail: one is a message, the other is a
	// fact the board's own runtime reads on its next turn.
	const announced: string[] = [];
	const deliver: Deliver = {
		send: async (_ctx, input) => {
			sent.push({ to: input.to, text: input.text });
			return { ok: true, delivered: [input.to], failed: [] };
		},
		peers: async () => [],
	};
	const me = actorOf(await board.runtime.who(board.ctx, board.cwd));
	const answer = async (
		verb: SeatVerb | string | undefined,
		extra: { to?: string; steal?: boolean } = {},
	): Promise<SeatAnswer> =>
		seatVerb({
			session: board.runtime,
			ctx: board.ctx as never,
			me,
			deliver,
			verb,
			to: extra.to ?? "",
			steal: extra.steal === true,
			announce: (channel) => announced.push(channel),
		});
	const store = await board.runtime.store(board.cwd);
	const lease = async (): Promise<SeatLease | undefined> => {
		const read = await readSeat(store.dir);
		return read.kind === "lease" ? read.lease : undefined;
	};
	/** Write the seat as another session, which is the one state this door must refuse. */
	const seatAs = async (id: string): Promise<void> => {
		const taken = await takeSeat({ dir: store.dir, lockDir: store.lockDir(), now: NOW, holder: { id } });
		if (!taken.ok) throw new Error(taken.refusal.kind);
	};
	/** Put a peer on the bus, so a hand has a record to resolve its name to. */
	const onBus = async (name: string, id: string): Promise<void> => {
		writeJoinedRecord(await board.runtime.busDir(board.ctx.cwd), {
			id,
			label: name,
			lastSeen: NOW,
			details: named(name),
		});
	};
	return { board, sent, announced, me, mine: me.label, answer, lease, seatAs, onBus };
}

describe("team seat", () => {
	test("takes the seat and answers with the lease, telling nobody", async () => {
		const { answer, lease, mine, sent, announced, me } = await harness();
		const taken = await answer(undefined);
		expect(taken.ok).toBe(true);
		if (!taken.ok) return;
		expect(taken.text).toContain(`seat: ${mine}`);
		expect(taken.text).toContain("lease 30m");
		expect((await lease())?.holder.id).toBe(me.id as string);
		expect(sent).toEqual([]);
		// The board's runtime is told, which is what makes the seat a seat on this session's turn.
		expect(announced).toHaveLength(1);
	});

	test("refuses a live holder, then takes it with steal and tells the one it displaced", async () => {
		const { answer, sent, seatAs } = await harness();
		await seatAs("s-mike");
		const refused = await answer("take");
		expect(refused.ok).toBe(false);
		if (!refused.ok) expect(refused.error).toContain("holds it");
		expect(sent).toEqual([]);
		// A steal is the other session's call — the record moves and its holder hears.
		const stolen = await answer("take", { steal: true });
		expect(stolen.ok).toBe(true);
		expect(sent).toHaveLength(1);
		expect(sent[0]?.text).toContain("has taken the board's seat");
	});

	test("hands the seat on in one write, and tells the peer that now holds it", async () => {
		const { answer, sent, lease, onBus } = await harness();
		await onBus("mike", "s-mike");
		await answer("take");
		const handed = await answer("hand", { to: "mike" });
		expect(handed.ok).toBe(true);
		if (!handed.ok) return;
		// The record keeps the id; the word in the line and the notice is the name that record carries.
		expect(handed.text).toContain("seat: mike");
		expect((await lease())?.holder.id).toBe("s-mike");
		expect(sent).toHaveLength(1);
		expect(sent[0]?.to).toBe("s-mike");
	});

	test("refuses a hand to a name no record holds, and writes no lease", async () => {
		const { answer, sent, lease } = await harness();
		await answer("take");
		const handed = await answer("hand", { to: "nobody-live" });
		expect(handed.ok).toBe(false);
		if (!handed.ok) expect(handed.error).toContain('no session on this bus answers to "nobody-live"');
		// The seat is still this session's, and nobody was sent a notice for a lease that never moved.
		expect((await lease())?.holder.id).toBeDefined();
		expect(sent).toEqual([]);
	});

	test("drops this session's seat, and a second drop has nothing to do", async () => {
		const { answer, lease } = await harness();
		await answer("take");
		const dropped = await answer("drop");
		expect(dropped.ok).toBe(true);
		expect(await lease()).toBeUndefined();
		expect((await answer("drop")).ok).toBe(true);
	});

	test("names the argument a hand needs, and the verbs it has", async () => {
		const { answer } = await harness();
		await answer("take");
		const bare = await answer("hand");
		expect(bare.ok).toBe(false);
		if (!bare.ok) expect(bare.error).toContain("pass `to`");
		const odd = await answer("hold");
		expect(odd.ok).toBe(false);
		if (!odd.ok) expect(odd.error).toContain("take, hand, drop");
	});
});
