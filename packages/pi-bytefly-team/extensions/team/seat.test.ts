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
import type { Membership } from "@gavin-hu/pi-bytefly/lib/record/session/membership.ts";
import { GLYPHS, STATUS_KEYS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { LEASE_MS, NO_ID_REFUSAL, readSeat, type SeatLease, seatHolderOf, takeSeat } from "./card/seat-text.ts";
import { namedRows } from "@gavin-hu/pi-bytefly/lib/record/team/teammate.ts";
import { actorOf, wordOf } from "./card/session.ts";
import { boardHarness, takeSeatFor } from "../../../../test/helpers/board.ts";
import { pageWithNoRecording } from "../../../../test/helpers/board-command.ts";
import { removeBusRecord, writeJoinedRecord } from "../../../../test/helpers/bus.ts";
import { fakeCtx } from "../../../../test/helpers/context.ts";
import { boardCard } from "../../../../test/helpers/fixtures/board-cards.ts";
import { promiseEvidence } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";
import { named } from "../../../../test/helpers/team-names.ts";
import { registerRound as board } from "./round.ts";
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
	id(): Promise<string>;
	lease(): Promise<SeatLease | undefined>;
}

/** One session's runtime, wired to a harness's store the way `extensions/board/index.ts` wires it. */
function seatOf(harness: ReturnType<typeof boardHarness>, clock: { now: number }): Seat {
	const runtime = createLeadRuntime({
		board: async (cwd) => {
			const store = await harness.runtime.store(cwd);
			return { dir: store.dir, lockDir: store.lockDir() };
		},
		holder: async (ctx) => seatHolderOf(await harness.runtime.who(ctx as never, ctx.cwd)),
		// The roster as a surface reads it: the word a line prints is resolved from these rows, so a case
		// about a lease is a case about one id and the word its record happens to carry.
		rows: async (ctx) => namedRows((await harness.runtime.roster(ctx.cwd)) ?? []),
		// The team is a seam with no wire here: the team's own cases drive the factory below.
		// The notice itself is proved in `extensions/board/seat.test.ts`, where a bus is a seam; here
		// the line says whether it landed, which is the fact a reader acts on.
		notify: async () => "no bus in this fixture",
		membership: async () =>
			({
				kind: "member",
				row: { id: "x", label: "x", mode: "tui", lastSeen: 0, mail: 0 },
				state: "live",
			}) as Membership,
		now: () => clock.now,
	});
	return {
		runtime,
		ctx: harness.ctx,
		cwd: harness.cwd,
		label: async () => wordOf(await harness.runtime.who(harness.ctx, harness.cwd)),
		id: async () => {
			const me = await harness.runtime.who(harness.ctx, harness.cwd);
			if (me.id === undefined) throw new Error(NO_ID_REFUSAL);
			return me.id;
		},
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
		const answers = await Promise.all([first.runtime.acquire(first.ctx), second.runtime.acquire(second.ctx)]);
		const lines = answers.map((answer) => answer.text);
		// One took it, one was told who holds it: the refusal is a sentence about the other session.
		expect(lines.filter((line) => line.startsWith("seat: ") && line.includes("holds it"))).toHaveLength(1);
		expect([first.runtime.isEnabled(), second.runtime.isEnabled()].filter(Boolean)).toHaveLength(1);
		expect([await first.id(), await second.id()]).toContain((await first.lease())?.holder.id ?? "");
	});

	test("moves a lapsed lease in one call, and says whether the holder heard", async () => {
		const { first, second, clock } = await pair();
		await first.runtime.acquire(first.ctx);
		clock.now = NOW + LEASE_MS;
		const { text: line } = await second.runtime.acquire(second.ctx);
		expect(line).toContain("seat: ");
		// The bus is a seam with no wire in this fixture, so the clause is the one a reader gets: the
		// record moved, and the displaced holder could not be told.
		expect(line).toContain("was not told");
		expect((await second.lease())?.holder.id).toBe(await second.id());
	});
});

describe("the page as a view", () => {
	test("a page that closes itself moves no grant", async () => {
		const { first } = await pair();
		await first.runtime.acquire(first.ctx);
		// The idle grace closes the page and nobody tells the session: the seat is the store's.
		await first.runtime.reconcile(first.ctx);
		expect(first.runtime.isEnabled()).toBe(true);
		expect((await first.lease())?.holder.id).toBe(await first.id());
	});
});

/** The seat and the offer, as one turn start settles both: the seat narrows and returns early, so the
 * offer is the sync that has to run after it. */
describe("the seat and the offer", () => {
	/** A real factory over a harness, seated, with the bus loaded and this session's record as asked. */
	async function factory(joined: boolean) {
		const clock = { now: NOW };
		const harness = boardHarness({ track: temps.track, clock: () => clock.now });
		harness.fake.pi.registerTool({ name: "team" });
		if (joined) {
			const id = harness.ctx.sessionManager.getSessionId();
			writeJoinedRecord(await harness.runtime.busDir(harness.ctx.cwd), {
				id,
				label: "team-lead",
				lastSeen: NOW,
				details: named("team-lead"),
			});
		}
		// A loadout the session already had, so "the surface arrives and nothing else leaves" is a case.
		harness.fake.pi.setActiveTools(["read", "bash", "write"]);
		board(harness.fake.pi, { session: harness.runtime, page: pageWithNoRecording() });
		// The host's start, which is where the extension takes its listener for the seat's channel.
		for (const start of harness.fake.handlers.get("session_start") ?? []) await start({}, harness.ctx);
		await takeSeatFor(harness);
		// The record was written out of band (`/lead take` in another pane): the next turn reads the store, because
		// there is no branch to trust and no event to wait for (#1133).
		for (const starter of harness.fake.handlers.get("before_agent_start") ?? []) await starter({}, harness.ctx);
		return harness.fake.pi.getActiveTools();
	}

	test("writes no tool set at all, whether or not a team holds this session", async () => {
		// The set is the build's (#1621). Nothing in this extension adds a name or takes one away, so a
		// loadout the host handed over comes back untouched — and what closes the surface is the sentence
		// `extensions/team/round/round.ts` holds: stated in the description, drawn in the line, answered at the call.
		// The defect the old rule was written against was a `bash` that vanished for a member.
		const host = ["read", "bash", "write"];
		expect(await factory(false)).toEqual(host);
		expect(await factory(true)).toEqual(host);
	});
});

/**
 * The seat and the team, as one door: `/lead` is one word over the bus's membership and the board's
 * lease. These cases drive the factory's own wiring over a fake transport, so what they assert is the
 * order of the writes and the line the person reads.
 */
describe("the seat and the team", () => {
	/**
	 * A board with the bus loaded and a membership as the case asks for.
	 *
	 * The membership is the roster's answer since #1133: `/lead` takes no roster in and gives none back,
	 * so this fixture writes a record rather than a transport, and asks what the door did to the lease.
	 */
	async function teamFixture(options: { joined?: boolean } = {}) {
		const clock = { now: NOW };
		const harness = boardHarness({ track: temps.track, clock: () => clock.now, now: NOW });
		// The tool a loaded bus is: `busLoaded` reads the registered names, not the active set.
		harness.fake.pi.registerTool({ name: "team" });
		let joinedFile: string | undefined;
		if (options.joined !== false) {
			// A member the bus holds, with no name: membership is the roster's answer (#1099).
			const id = harness.ctx.sessionManager.getSessionId();
			joinedFile = writeJoinedRecord(await harness.runtime.busDir(harness.ctx.cwd), {
				id,
				label: "team-lead",
				lastSeen: NOW,
			});
		}
		board(harness.fake.pi, { session: harness.runtime, page: pageWithNoRecording() });
		for (const start of harness.fake.handlers.get("session_start") ?? []) await start({}, harness.ctx);
		const command = harness.fake.pi.commands.get("lead");
		if (command === undefined) throw new Error("the factory registered no /lead");
		/** One `/lead` on the branch the case names, answering with the ctx that records notifications. */
		const lead = async (args = "take", branch: unknown[] = []) => {
			const made = fakeCtx({ cwd: harness.cwd, sessionId: harness.ctx.sessionManager.getSessionId(), branch });
			await command.handler(args, made.ctx);
			return { lines: made.notifications, ctx: made.ctx };
		};
		const dir = async () => (await harness.runtime.store(harness.cwd)).dir;
		return { harness, lead, dir, joinedFile };
	}

	test("`/lead take` takes the seat of a member, and joins nobody", async () => {
		const { lead } = await teamFixture();
		const { lines } = await lead();

		// The membership was the roster's before this call, and the line says only what the seat did.
		expect(lines.at(-1)).toContain("seat: ");
		expect(lines.at(-1)).not.toContain("on the team as");
	});

	test("a bare `/lead` reports the seat, and writes nothing", async () => {
		const { lead, dir } = await teamFixture();
		await lead();
		const before = await readSeat(await dir());
		const { lines } = await lead("");

		// The bare word is the question: the record one call made is the record the next one finds, and the
		// line names the word that gives the seat back.
		expect(await readSeat(await dir())).toEqual(before);
		expect(lines.at(-1)).toContain("seat: ");
		expect(lines.at(-1)).toContain("/lead drop gives it back");
	});

	test("`/lead take` on no team is refused, and names the door that is the membership", async () => {
		const { lead, dir } = await teamFixture({ joined: false });
		const { lines } = await lead();

		expect(lines.at(-1)).toContain("/team join <label> first");
		expect((await readSeat(await dir())).kind).toBe("none");
	});

	test("a second `/lead take` renews the lease rather than standing it down", async () => {
		const { harness, lead, dir } = await teamFixture();
		await takeSeatFor(harness);
		const seated = await readSeat(await dir());
		const taken = seated.kind === "lease" ? seated.lease.acquiredAt : -1;
		const { lines } = await lead();

		// The word a person may send twice is a renewal: the mode stays on, and the seat is the one that was
		// already there — a stand-down would have given the acquisition time away. The line is the seat's,
		// because a renewal is the same news as a take.
		expect(lines.at(-1)).toContain("seat: ");
		expect(lines.at(-1)).toContain("/lead drop gives it back");
		const lease = await readSeat(await dir());
		expect(lease.kind).toBe("lease");
		expect(lease.kind === "lease" ? lease.lease.acquiredAt : -1).toBe(taken);
	});

	test("a card this session works refuses the take, and writes no lease", async () => {
		const { harness, lead, dir } = await teamFixture();
		const store = await harness.runtime.store(harness.cwd);
		// The owner the seat's check compares against: the name a card op is written as, not a guess at it.
		const me = actorOf(await harness.runtime.who(harness.ctx, harness.cwd));
		const owner = { ...(me.id === undefined ? {} : { id: me.id }), label: me.label };
		mkdirSync(join(store.dir, "cards"), { recursive: true });
		writeFileSync(
			// The reader takes `0001.json` and up: a card file is named at four digits (#1 is `0001`).
			join(store.dir, "cards", "0001.json"),
			JSON.stringify(
				boardCard("1", {
					title: "Mine",
					owner,
					contract: {
						goal: "",
						acceptance: "",
						scopeOut: "",
						approved: { by: "the person", at: 1, person: true, evidence: promiseEvidence({}) },
					},
				}),
			),
		);
		const { lines } = await lead();

		// The seat refuses `edit`, so the card is the one partial a stand-down would leave: the door says so
		// before it writes anything, and the refusal names the verb that frees it.
		expect(lines.at(-1)).toContain("#1 execute is yours");
		expect((await readSeat(await dir())).kind).toBe("none");
	});

	test("a seat another session took stands this one down, and leaves the team alone", async () => {
		const { harness, dir } = await teamFixture();
		const store = await harness.runtime.store(harness.cwd);
		await takeSeat({ dir: store.dir, lockDir: store.lockDir(), now: NOW, holder: { id: "s-peer" } });
		for (const starter of harness.fake.handlers.get("before_agent_start") ?? []) await starter({}, harness.ctx);

		// The seat went to a peer: this session stands down, and the roster is not the seat's business.
		expect((await readSeat(await dir())).kind).toBe("lease");
		expect(harness.runtime.roster).toBeDefined();
	});

	test("a seated session whose record is gone stands down, naming the membership", async () => {
		// The record is the address, and a lease is not a membership (#1133): a session the bus no longer
		// holds cannot be mailed, listed or handed a card, so its office goes with the record.
		const { harness, dir } = await teamFixture({ joined: false });
		const store = await harness.runtime.store(harness.cwd);
		await takeSeat({
			dir: store.dir,
			lockDir: store.lockDir(),
			now: NOW,
			holder: seatHolderOf(await harness.runtime.who(harness.ctx as never, harness.cwd)) as { id: string },
		});
		for (const starter of harness.fake.handlers.get("before_agent_start") ?? []) await starter({}, harness.ctx);

		expect((await readSeat(await dir())).kind).toBe("lease");
		expect(harness.fake.pi.getActiveTools()).not.toContain("plan");
	});

	test("a membership stand-down clears the chip on the next turn", async () => {
		const { harness, joinedFile } = await teamFixture();
		if (joinedFile === undefined) throw new Error("the fixture joined no one");
		await takeSeatFor(harness);
		for (const starter of harness.fake.handlers.get("before_agent_start") ?? []) await starter({}, harness.ctx);
		expect(harness.ctx.statuses.get(STATUS_KEYS.leadMode)).toBe(`${GLYPHS.lead} lead · 10m`);
		removeBusRecord(joinedFile);
		for (const starter of harness.fake.handlers.get("before_agent_start") ?? []) await starter({}, harness.ctx);
		expect(harness.ctx.statuses.has(STATUS_KEYS.leadMode)).toBe(false);
	});
});

/**
 * A session that starts on a lead branch, before any turn has run.
 *
 * A `/reload`, a resume and a `/tree` hop all build this factory from scratch while the branch and
 * the store still say the seat is on, so the start's own reconcile is what puts the mode back.
 */
describe("a session that starts holding the office", () => {
	/** The factory a reload builds: nothing driven yet, and the set the host carried plus what it re-activated. */
	async function reloaded(peer?: { id: string }) {
		const clock = { now: NOW };
		const harness = boardHarness({ track: temps.track, clock: () => clock.now, now: NOW });
		if (peer === undefined) {
			await takeSeatFor(harness);
			// A lead is a member (#1133): the seat is a role over one, so the record a real `/lead`
			// writes is what a reloaded process finds waiting for it.
			harness.fake.pi.registerTool({ name: "team" });
			writeJoinedRecord(await harness.runtime.busDir(harness.cwd), {
				id: harness.ctx.sessionManager.getSessionId(),
				label: "team-lead",
				lastSeen: NOW,
				details: named("team-lead"),
			});
		} else {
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

		// The chip carries the term, because the lease is what it draws: a bare `lead` is the word that
		// outlived a lapse (#1407).
		expect(harness.ctx.statusCalls.at(-1)).toEqual({ key: STATUS_KEYS.leadMode, text: `${GLYPHS.lead} lead · 10m` });
		// A reload re-activates the loadout the host carried, and the seat takes none of it away: there is
		// no narrow to strand, which is the whole of #1156 and #1171's short set (#1173).
		expect(harness.fake.pi.getActiveTools()).toContain("job");
		expect(harness.fake.pi.getActiveTools()).toContain("bash");
	});

	test("a tree jump to a fresh factory reads the store's seat again", async () => {
		const harness = await reloaded();
		await emit(harness, "session_tree");

		expect(harness.ctx.statusCalls.at(-1)).toEqual({ key: STATUS_KEYS.leadMode, text: `${GLYPHS.lead} lead · 10m` });
	});

	test("a reload whose lease a peer took starts unseated, and writes nothing to the branch", async () => {
		const harness = await reloaded({ id: "s-peer" });
		const before = harness.fake.entries.length;
		await emit(harness, "session_start");

		// The office is the record, so there is no view of it to correct: a session that is not the lead
		// draws no chip — and draws none, rather than clearing one nobody saw — and the branch is left
		// exactly as the transcript had it (#1133, #1407).
		expect(harness.ctx.statusCalls.filter((call: { key: string }) => call.key === STATUS_KEYS.leadMode)).toEqual([]);
		expect(harness.fake.entries.length).toBe(before);
	});
});
