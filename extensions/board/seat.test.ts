/**
 * The seat's lease, driven through the mode's own runtime over a real store.
 *
 * The runtime's unit behaviour lives in `runtime.test.ts`; these are the acceptance cases the card
 * promised, and the ones only two sessions on one store can show: a race leaves one holder, a lapsed
 * lease moves in one call, a page that closes itself moves no grant, and a hand is atomic. The two
 * harnesses share one cwd, one agent directory and one clock, so they meet at one board and one
 * lock — which is what makes "racing" mean anything.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { SEAT_CHANGED_CHANNEL } from "../../lib/events.ts";
import { LEASE_MS, readSeat, type SeatLease } from "../../lib/workflow/seat-lease.ts";
import { busActorOf } from "../../lib/workflow/session.ts";
import { boardHarness, takeSeatFor } from "../../test/helpers/board.ts";
import { pageWithNoRecording } from "../../test/helpers/board-command.ts";
import { writeJoinedRecord } from "../../test/helpers/bus.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import board from "./index.ts";
import { createLeadRuntime, type LeadRuntime } from "./runtime.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_000_000;

/** What one session in a pair is: the mode's runtime, over the harness's board and one clock. */
interface Seat {
	runtime: LeadRuntime;
	ctx: ReturnType<typeof boardHarness>["ctx"];
	cwd: string;
	label(): Promise<string>;
	lease(): Promise<SeatLease | undefined>;
}

/** One session's runtime, wired to a harness's store the way `extensions/board/index.ts` wires it. */
function seatOf(harness: ReturnType<typeof boardHarness>, clock: { now: number }): Seat {
	const runtime = createLeadRuntime(harness.fake.pi, {
		board: async (cwd) => {
			const store = await harness.runtime.store(cwd);
			return { dir: store.dir, lockDir: store.lockDir(), lead: store.config().lead };
		},
		holder: async (ctx) => {
			const me = busActorOf(await harness.runtime.who(ctx as never, ctx.cwd));
			return me.id === undefined ? { label: me.label } : { id: me.id, label: me.label };
		},
		// This fixture never asks for the name to move: the lease is the subject here, and the join a
		// rename travels on is proved in `lead-name.test.ts`.
		rename: async () => undefined,
		// The notice itself is proved in `extensions/team/seat.test.ts`, where a bus is a seam; here
		// the line says whether it landed, which is the fact a reader acts on.
		notify: async () => "no bus in this fixture",
		now: () => clock.now,
	});
	return {
		runtime,
		ctx: harness.ctx,
		cwd: harness.cwd,
		label: async () => (await harness.runtime.who(harness.ctx, harness.cwd)).address,
		lease: async () => {
			const read = await readSeat((await harness.runtime.store(harness.cwd)).dir);
			return read.kind === "lease" ? read.lease : undefined;
		},
	};
}

/** Two sessions on one board, and the one clock both judge a lease by. */
async function pair(): Promise<{ first: Seat; second: Seat; clock: { now: number } }> {
	const clock = { now: NOW };
	const host = boardHarness({ track: temps.track, clock: () => clock.now, sessionId: "s-one" });
	const peer = boardHarness({
		track: temps.track,
		cwd: host.cwd,
		agentDir: host.agentDir,
		clock: () => clock.now,
		sessionId: "s-two",
	});
	return { first: seatOf(host, clock), second: seatOf(peer, clock), clock };
}

describe("a seat two sessions want", () => {
	test("leaves exactly one holder when both take it at the same instant", async () => {
		const { first, second } = await pair();
		const lines = await Promise.all([first.runtime.acquire(first.ctx), second.runtime.acquire(second.ctx)]);
		// One took it, one was told who holds it: the refusal is a sentence about the other session.
		expect(lines.filter((line) => line.startsWith("seat: ") && line.includes("holds it"))).toHaveLength(1);
		expect([first.runtime.isEnabled(), second.runtime.isEnabled()].filter(Boolean)).toHaveLength(1);
		expect([await first.label(), await second.label()]).toContain((await first.lease())?.holder.label ?? "");
	});

	test("moves a lapsed lease in one call, and says whether the holder heard", async () => {
		const { first, second, clock } = await pair();
		await first.runtime.acquire(first.ctx);
		clock.now = NOW + LEASE_MS;
		const line = await second.runtime.acquire(second.ctx);
		expect(line).toContain("seat: ");
		// The bus is a seam with no wire in this fixture, so the clause is the one a reader gets: the
		// record moved, and the displaced holder could not be told.
		expect(line).toContain("was not told");
		expect((await second.lease())?.holder.label).toBe(await second.label());
	});
});

describe("the page as a view", () => {
	test("a page that closes itself moves no grant", async () => {
		const { first } = await pair();
		await first.runtime.acquire(first.ctx);
		// The idle grace closes the page and nobody tells the session: the seat is the store's.
		await first.runtime.reconcile(first.ctx);
		expect(first.runtime.isEnabled()).toBe(true);
		expect((await first.lease())?.holder.label).toBe(await first.label());
	});
});

describe("handing the seat on", () => {
	test("is one write: the giver stands down and the record names only the taker", async () => {
		const { first } = await pair();
		await first.runtime.acquire(first.ctx);
		expect(await first.runtime.hand(first.ctx, "mike")).toContain("seat: mike");
		expect(first.runtime.isEnabled()).toBe(false);
		expect((await first.lease())?.holder.label).toBe("mike");
		// The giver cannot take it back by asking again, and a reconcile leaves it stood down.
		expect(await first.runtime.acquire(first.ctx)).toContain("holds it");
		await first.runtime.reconcile(first.ctx);
		expect(first.runtime.isEnabled()).toBe(false);
	});

	test("is refused when this session does not hold it", async () => {
		const { first, second } = await pair();
		await first.runtime.acquire(first.ctx);
		expect(await second.runtime.hand(second.ctx, "mike")).toContain("does not hold the seat");
		expect((await first.lease())?.holder.label).toBe(await first.label());
	});
});

/**
 * The seat and the offer, as one turn start settles both.
 *
 * The seat narrows the tool set and returns early; the offer is the sync that has to run after it,
 * or a lead on the team is handed the narrowing and never the tool it signs with.
 */
describe("the seat and the offer", () => {
	/** A real factory over a harness, seated, with the bus loaded and this session's record as asked. */
	async function factory(joined: boolean) {
		const clock = { now: NOW };
		const harness = boardHarness({ track: temps.track, clock: () => clock.now, lead: "team-lead" });
		harness.fake.pi.registerTool({ name: "session" });
		if (joined) {
			writeJoinedRecord(await harness.runtime.busDir(harness.ctx.cwd), {
				id: harness.ctx.sessionManager.getSessionId(),
				label: "team-lead",
				lastSeen: NOW,
			});
		}
		board(harness.fake.pi, { session: harness.runtime, page: pageWithNoRecording() });
		// The host's start, which is where the extension takes its listener for the seat's channel.
		for (const start of harness.fake.handlers.get("session_start") ?? []) await start({}, harness.ctx);
		await takeSeatFor(harness);
		// The record was written out of band, which is what `team seat` does: the extension is told,
		// and the next turn reads the store instead of trusting a branch that never named it.
		harness.fake.pi.events.emit(SEAT_CHANGED_CHANNEL, {});
		for (const starter of harness.fake.handlers.get("before_agent_start") ?? []) await starter({}, harness.ctx);
		return harness.fake.pi.getActiveTools();
	}

	test("a lead on no team gets the seat's narrowing and not the board tool", async () => {
		const active = await factory(false);
		expect(active).toContain("plan");
		expect(active).not.toContain("board");
	});

	test("a lead on the team keeps both, because the sync runs after the seat's reach", async () => {
		const active = await factory(true);
		expect(active).toContain("plan");
		expect(active).toContain("board");
	});
});
