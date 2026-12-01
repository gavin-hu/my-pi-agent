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
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SEAT_CHANGED_CHANNEL } from "../../lib/events.ts";
import { LEAD_MODE_ENTRY_TYPE } from "../../lib/mode-state.ts";
import type { Register, RegisterInput, Unregister } from "../../lib/session/client.ts";
import { GLYPHS, STATUS_KEYS } from "../../lib/tui/glyphs.ts";
import { LEASE_MS, readSeat, type SeatLease, takeSeat } from "../../lib/workflow/seat-lease.ts";
import { actorOf, wordOf } from "../../lib/workflow/session.ts";
import { boardHarness, takeSeatFor } from "../../test/helpers/board.ts";
import { pageWithNoRecording } from "../../test/helpers/board-command.ts";
import { registeredRecord, writeJoinedRecord } from "../../test/helpers/bus.ts";
import { fakeCtx } from "../../test/helpers/context.ts";
import { boardCard } from "../../test/helpers/fixtures/board.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import { named, nameIn } from "../../test/helpers/team-names.ts";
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
			const me = await harness.runtime.who(ctx as never, ctx.cwd);
			const label = wordOf(me);
			return me.id === undefined ? { label } : { id: me.id, label };
		},
		// This fixture never asks for the name to move: the lease is the subject here, and the record write a
		// rename goes through is proved in `lead-name.test.ts`.
		name: async () => ({}),
		// The team is a seam with no wire here too: `lead-name.test.ts` owns the name, and the team's own
		// cases drive the factory below.
		join: async () => undefined,
		leaveBlockers: async () => [],
		leave: async () => ({ kind: "absent" }),
		// The notice itself is proved in `extensions/team/seat.test.ts`, where a bus is a seam; here
		// the line says whether it landed, which is the fact a reader acts on.
		notify: async () => "no bus in this fixture",
		now: () => clock.now,
	});
	return {
		runtime,
		ctx: harness.ctx,
		cwd: harness.cwd,
		label: async () => wordOf(await harness.runtime.who(harness.ctx, harness.cwd)),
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

/** The seat and the offer, as one turn start settles both: the seat narrows and returns early, so the
 * offer is the sync that has to run after it. */
describe("the seat and the offer", () => {
	/** A real factory over a harness, seated, with the bus loaded and this session's record as asked. */
	async function factory(joined: boolean) {
		const clock = { now: NOW };
		const harness = boardHarness({ track: temps.track, clock: () => clock.now, lead: "team-lead" });
		harness.fake.pi.registerTool({ name: "session" });
		if (joined) {
			const id = harness.ctx.sessionManager.getSessionId();
			writeJoinedRecord(await harness.runtime.busDir(harness.ctx.cwd), {
				id,
				label: "team-lead",
				lastSeen: NOW,
				details: named("team-lead"),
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

/**
 * The seat and the team, as one toggle: `/lead` is one word over the bus's membership, the record's name
 * and the board's lease. These cases drive the factory's own wiring over a fake transport, so what they
 * assert is the order of the writes and the line the person reads.
 */
describe("the seat and the team", () => {
	/** The branch a session holds the seat on, as the reconcile reads it. */
	const SEAT = [{ type: "custom", customType: LEAD_MODE_ENTRY_TYPE, data: { enabled: true } }];

	/** A board with the bus loaded, the seat free, and a transport that records its requests. */
	async function teamFixture(options: { joined?: boolean; refuseJoin?: string } = {}) {
		const clock = { now: NOW };
		const harness = boardHarness({ track: temps.track, clock: () => clock.now, lead: "team-lead" });
		// The tool a loaded bus is: `busLoaded` reads the registered names, not the active set.
		harness.fake.pi.registerTool({ name: "session" });
		if (options.joined === true) {
			// A member the bus holds, with no name: membership is the roster's answer (#1099).
			const id = harness.ctx.sessionManager.getSessionId();
			writeJoinedRecord(await harness.runtime.busDir(harness.ctx.cwd), { id, label: "team-lead", lastSeen: NOW });
		}
		const joins: Array<RegisterInput | undefined> = [];
		/** Whether a lease was still on disk when the leave ran: the seat must go first. */
		const leaves: boolean[] = [];
		// The bus a join writes: the record is what `onTeam` reads, so a transport that wrote none would be
		// asked twice and the cases would prove the wrong thing.
		const busDir = await harness.runtime.busDir(harness.ctx.cwd);
		const id = harness.ctx.sessionManager.getSessionId();
		const team: Register = {
			register: async (_ctx, input) => {
				joins.push(input);
				if (options.refuseJoin !== undefined) return { ok: false, error: options.refuseJoin };
				// The block is where the name lives since #1099: a membership join carries none, and `team: null`
				// deletes. The row this fake writes holds whatever the door asked for.
				const name = input?.details === undefined ? undefined : nameIn(input.details);
				const label = name ?? id.slice(-6);
				const details = name === undefined ? {} : named(name);
				writeJoinedRecord(busDir, { id, label, lastSeen: clock.now, ...(name === undefined ? {} : { details }) });
				return { ok: true, record: registeredRecord(label, { armed: true, wake: true }, id, details) };
			},
		};
		const leave: Unregister = {
			unregister: async (ctx) => {
				const store = await harness.runtime.store(ctx.cwd);
				leaves.push((await readSeat(store.dir)).kind === "lease");
				const record = registeredRecord("team-lead", undefined, id);
				return { ok: true, removed: true, record, released: ["lib/workflow/leave.ts"] };
			},
		};
		board(harness.fake.pi, { session: harness.runtime, page: pageWithNoRecording(), team, leave });
		for (const start of harness.fake.handlers.get("session_start") ?? []) await start({}, harness.ctx);
		const command = harness.fake.pi.commands.get("lead");
		if (command === undefined) throw new Error("the factory registered no /lead");
		/** One `/lead` on the branch the case names, answering with the ctx that records notifications. */
		const lead = async (branch: unknown[] = []) => {
			const made = fakeCtx({ cwd: harness.cwd, sessionId: harness.ctx.sessionManager.getSessionId(), branch });
			await command.handler("", made.ctx);
			return { lines: made.notifications, ctx: made.ctx };
		};
		const dir = async () => (await harness.runtime.store(harness.cwd)).dir;
		return { harness, joins, leaves, lead, dir };
	}

	test("a straight `/lead` joins the team once, and takes the seat under it", async () => {
		const { joins, lead } = await teamFixture();
		const { lines } = await lead();

		// One membership join with the wake a lead's mail needs, then the seat's own name, then the seat.
		expect(joins).toEqual([{ wake: true }, { wake: true, details: named("team-lead") }]);
		expect(lines.at(-1)).toContain("lead mode on · seat: ");
	});

	test("a session the roster already holds is not joined again, and only its name is written", async () => {
		const { joins, lead } = await teamFixture({ joined: true });
		await lead();

		// The membership is the roster's answer; a name is a separate write, and the seat always asks for its
		// own — so the only request is that write.
		expect(joins).toEqual([{ wake: true, details: named("team-lead") }]);
	});

	test("a refused join takes no seat: no lease and no mode", async () => {
		const { harness, lead, dir } = await teamFixture({ refuseJoin: "the label is retired" });
		const { lines } = await lead();

		expect(lines.at(-1)).toContain("seat: not taken — the label is retired");
		expect((await readSeat(await dir())).kind).toBe("none");
		expect(harness.fake.entries.filter((entry) => entry.customType === LEAD_MODE_ENTRY_TYPE)).toEqual([]);
	});

	test("the way out leaves the team, and the lease is already down when it does", async () => {
		const { harness, leaves, lead, dir } = await teamFixture();
		await takeSeatFor(harness);
		const { lines } = await lead(SEAT);

		expect(leaves).toEqual([false]);
		expect((await readSeat(await dir())).kind).toBe("none");
		expect(lines.at(-1)).toContain("lead mode off · off the team as team-lead · Released: lib/workflow/leave.ts.");
	});

	test("a card this session holds refuses the way out, and the seat is untouched", async () => {
		const { harness, leaves, lead, dir } = await teamFixture();
		const store = await harness.runtime.store(harness.cwd);
		// The owner the leave will compare against: the name a card op is written as, not a guess at it.
		const me = actorOf(await harness.runtime.who(harness.ctx, harness.cwd));
		const owner = { ...(me.id === undefined ? {} : { id: me.id }), label: me.label };
		mkdirSync(join(store.dir, "cards"), { recursive: true });
		writeFileSync(
			// The reader takes `0001.json` and up: a card file is named at four digits (#1 is `0001`).
			join(store.dir, "cards", "0001.json"),
			JSON.stringify(boardCard("1", { lane: "execute", title: "Mine", owner })),
		);
		await takeSeatFor(harness);
		// When the lease was taken, which is what a stand-down or a re-take would move: the refusal must
		// leave it exactly as it was.
		const seated = await readSeat(await dir());
		const taken = seated.kind === "lease" ? seated.lease.acquiredAt : -1;
		expect(taken).not.toBe(-1);
		const { lines } = await lead(SEAT);

		expect(lines.at(-1)).toContain("#1 execute is yours");
		expect(leaves).toEqual([]);
		const lease = await readSeat(await dir());
		expect(lease.kind === "lease" ? lease.lease.acquiredAt : -1).toBe(taken);
	});

	test("a seat another session took stands this one down, and leaves the team alone", async () => {
		const { harness, leaves, dir } = await teamFixture();
		const store = await harness.runtime.store(harness.cwd);
		await takeSeat({ dir: store.dir, lockDir: store.lockDir(), now: NOW, holder: { id: "s-peer", label: "mike" } });
		harness.fake.pi.events.emit(SEAT_CHANGED_CHANNEL, {});
		for (const starter of harness.fake.handlers.get("before_agent_start") ?? []) await starter({}, harness.ctx);

		// The seat went to a peer: this session stands down, and a stand-down is not a leave.
		expect(leaves).toEqual([]);
		expect((await readSeat(await dir())).kind).toBe("lease");
	});

	test("a seat the branch already holds is put back on the team at turn start", async () => {
		const { harness, joins } = await teamFixture();
		await takeSeatFor(harness);
		harness.fake.pi.events.emit(SEAT_CHANGED_CHANNEL, {});
		for (const starter of harness.fake.handlers.get("before_agent_start") ?? []) await starter({}, harness.ctx);

		// The membership a `/resume` lost is asked for again, which is what heals a seated session, and the
		// seat's own word goes on the record beside it (#1099).
		expect(joins.filter((input) => input?.details === undefined)).toHaveLength(1);
		expect(joins.at(-1)?.details).toEqual(named("team-lead"));
	});
});

/**
 * A session that starts on a lead branch, before any turn has run.
 *
 * A `/reload`, a resume and a `/tree` hop all build this factory from scratch while the branch and
 * the store still say the seat is on, so the start's own reconcile is what puts the mode back.
 */
describe("a session that starts on its branch's seat", () => {
	const SEAT = [{ type: "custom", customType: LEAD_MODE_ENTRY_TYPE, data: { enabled: true } }];

	/** The factory a reload builds: nothing driven yet, and the set the host carried plus what it re-activated. */
	async function reloaded(peer?: { id: string; label: string }) {
		const clock = { now: NOW };
		const harness = boardHarness({
			track: temps.track,
			clock: () => clock.now,
			now: NOW,
			branch: SEAT,
			lead: "team-lead",
		});
		if (peer === undefined) await takeSeatFor(harness);
		else {
			const store = await harness.runtime.store(harness.cwd);
			await takeSeat({ dir: store.dir, lockDir: store.lockDir(), now: NOW, holder: peer });
		}
		harness.fake.pi.setActiveTools(["read", "bash", "write", "edit", "job", "todo"]);
		board(harness.fake.pi, { session: harness.runtime, page: pageWithNoRecording() });
		return harness;
	}

	/** The host's event, on a factory nothing has driven. */
	async function emit(harness: Awaited<ReturnType<typeof reloaded>>, event: string): Promise<void> {
		for (const handler of harness.fake.handlers.get(event) ?? []) await handler({ type: event }, harness.ctx);
	}

	test("a reload re-seats the lead at the start, before any turn", async () => {
		const harness = await reloaded();
		await emit(harness, "session_start");

		expect(harness.ctx.statusCalls.at(-1)).toEqual({ key: STATUS_KEYS.leadMode, text: `${GLYPHS.lead} lead` });
		// The tools a reload re-activates go back with the same write that draws the chip.
		expect(harness.fake.pi.getActiveTools()).not.toContain("job");
		expect(harness.fake.pi.getActiveTools()).not.toContain("bash");
	});

	test("a tree jump onto a lead branch takes the store's seat from a fresh factory", async () => {
		const harness = await reloaded();
		await emit(harness, "session_tree");

		expect(harness.ctx.statusCalls.at(-1)).toEqual({ key: STATUS_KEYS.leadMode, text: `${GLYPHS.lead} lead` });
	});

	test("a reload whose lease a peer took starts unseated, and the branch says so", async () => {
		const harness = await reloaded({ id: "s-peer", label: "mike" });
		await emit(harness, "session_start");

		expect(harness.ctx.statusCalls.at(-1)).toEqual({ key: STATUS_KEYS.leadMode, text: undefined });
		expect(harness.fake.entries.at(-1)?.data).toMatchObject({ enabled: false });
	});
});
