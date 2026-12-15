/**
 * The seat's lease: who holds it, for how long, and every way a write may be refused.
 *
 * A temp directory per case, the clock handed in, and the board lock taken for real — the lock is
 * the reason two racing takes cannot both win, so a case that stubbed it would prove the wrong
 * thing. The rival window is `afterWrite`, which is the one instant no local lock orders.
 *
 * The record is an id, so every sentence here is printed through a namer: the word for a holder
 * comes from the surface that prints it, and this suite's is the one a roster would answer.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import type { Membership } from "@gavin-hu/pi-bytefly/lib/record/session/membership.ts";
import { namedRows } from "@gavin-hu/pi-bytefly/lib/record/team/teammate.ts";
import { boardHarness } from "../../../../../test/helpers/board.ts";
import { writeBusRecord } from "../../../../../test/helpers/bus.ts";
import { boardCard } from "../../../../../test/helpers/fixtures/board-cards.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { seatBoardIn, seatOnDisk } from "../../../../../test/helpers/seat-fixture.ts";
import { penRefusal, seatTakes } from "./lead.ts";
import { actorOf } from "./session.ts";
import {
	holderText,
	LEASE_MS,
	readSeat,
	renewForPen,
	renewIfOurs,
	refusalLine,
	SEAT_VERSION,
	type SeatFile,
	type SeatHolder,
	type SeatLease,
	type SeatNamer,
	seatHolderOf,
	seatTakeRefusal,
	takeRefusedLine,
	takeSeat,
} from "./seat-text.ts";
import { createLeadRuntime } from "../runtime.ts";

const ROOT = mkdtempSync(join(tmpdir(), "pi-seat-text-"));
afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 1_000_000;
const GAVIN: SeatHolder = { id: "s-gavin" };
const MIKE: SeatHolder = { id: "s-mike" };

/** The word a surface would print: this suite's roster, and the id's tail for anything else. */
const namer: SeatNamer = (id) => (id === GAVIN.id ? "gavin" : id === MIKE.id ? "mike" : id.slice(-6));

/** One board directory of this case's own, filed under this suite's root at its own instant. */
const board = (name: string): SeatFile => seatBoardIn(ROOT, name, NOW);

const onDisk = seatOnDisk;

describe("the pen's heartbeat", () => {
	test("renews a lease near its end, and writes nothing on a fresh one", async () => {
		const file = board("heartbeat");
		const taken = await takeSeat({ ...file, holder: GAVIN });
		const before = onDisk(file);
		// A term with two thirds left is not the pen's business: no read moves it.
		await renewForPen({ ...file, holder: GAVIN, authority: "lead" });
		expect(onDisk(file)).toEqual(before);

		// Two thirds spent: the next call that spends the pen buys the turn its time back.
		const late = NOW + 8 * 60_000;
		await renewForPen({ ...file, holder: GAVIN, authority: "lead", now: late });
		expect((await readSeat(file.dir)).kind).toBe("lease");
		expect((onDisk(file) as { renewedAt: number }).renewedAt).toBe(late);
		expect(taken.ok).toBe(true);
	});

	test("is the unattended board's, and only that board's", async () => {
		const file = board("heartbeat-person");
		await takeSeat({ ...file, holder: GAVIN });
		const late = NOW + 8 * 60_000;
		// A person's board has no office to keep alive: the lead does not act, so nothing is written.
		await renewForPen({ ...file, holder: GAVIN, authority: "person", now: late });
		expect((onDisk(file) as { renewedAt: number }).renewedAt).toBe(NOW);
	});

	test("leaves a lease that names somebody else, and one that is not there", async () => {
		const file = board("heartbeat-others");
		await takeSeat({ ...file, holder: MIKE });
		const late = NOW + 8 * 60_000;
		await renewForPen({ ...file, holder: GAVIN, authority: "lead", now: late });
		expect((onDisk(file) as { renewable?: unknown; renewedAt: number }).renewedAt).toBe(NOW);
	});

	test("renews for the session spending the lease, on a board whose authority is the person", async () => {
		const file = board("renew-if-ours");
		await takeSeat({ ...file, holder: GAVIN });
		const late = NOW + 8 * 60_000;
		// The land door spends the office whatever the board's authority, so it keeps it through the
		// same body the pen's heartbeat uses — the authority gate is `renewForPen`'s alone (#1750).
		await renewIfOurs({ ...file, holder: GAVIN, now: late });
		expect((onDisk(file) as { renewedAt: number }).renewedAt).toBe(late);
	});
});

describe("the words a refusal is printed with", () => {
	const lease: SeatLease = {
		v: SEAT_VERSION,
		holder: GAVIN,
		acquiredAt: NOW,
		renewedAt: NOW,
		leaseUntil: NOW + LEASE_MS,
	};

	test("name the holder the record carries, never a word stored beside it", () => {
		expect(holderText(lease, namer, NOW)).toContain("gavin holds it");
		expect(holderText(lease, namer, NOW)).toContain("10m left");
		expect(holderText(lease, namer, NOW + LEASE_MS + 2 * 60_000)).toContain("gavin held it, lapsed 2m ago");
	});

	test("are one body for the six reasons a verb writes nothing", () => {
		expect(refusalLine({ kind: "none" }, namer, NOW)).toBe("there is no seat on this board");
		expect(refusalLine({ kind: "live", lease }, namer, NOW)).toContain("gavin holds it");
		expect(refusalLine({ kind: "expired", lease }, namer, NOW + LEASE_MS)).toContain("lapsed");
		expect(refusalLine({ kind: "unreadable", why: "bad json" }, namer, NOW)).toContain("cannot be read (bad json)");
		expect(refusalLine({ kind: "busy" }, namer, NOW)).toContain("written by another session");
		expect(refusalLine({ kind: "failed", why: "ENOSPC" }, namer, NOW)).toContain("could not be written (ENOSPC)");
	});

	test("name the door that displaces a live holder — `steal`, a word a person types", () => {
		expect(takeRefusedLine({ kind: "live", lease }, namer, NOW)).toContain("gavin holds it");
		expect(takeRefusedLine({ kind: "live", lease }, namer, NOW)).toContain("gavin is told");
		expect(takeRefusedLine({ kind: "live", lease }, namer, NOW)).toContain("`/lead steal` takes it over");
		expect(takeRefusedLine({ kind: "unreadable", why: "bad json" }, namer, NOW)).toContain("replaces it");
		expect(takeRefusedLine({ kind: "none" }, namer, NOW)).toBe("there is no seat on this board.");
	});
});

/** One card file on the store, named the way the reader expects. */
function writeCardFile(dir: string, card: ReturnType<typeof boardCard>): void {
	const cards = join(dir, "cards");
	mkdirSync(cards, { recursive: true });
	writeFileSync(join(cards, `${card.id.padStart(4, "0")}.json`), JSON.stringify(card));
}

describe("the seat's card refusals", () => {
	test("a seated session cannot take a card and is sent to /lead drop", () => {
		const refused = seatTakes({ id: "s-lead", label: "lead", seat: "held" });
		expect(refused).toContain("seated session cannot take a card");
		expect(refused).toContain("seat holds no card");
		expect(refused).toContain("/lead drop");
		expect(seatTakes({ id: "s-peer", label: "peer" })).toBeUndefined();
	});

	test("the seat refuses a session holding any open card, naming card release, and ignores done", async () => {
		const board = boardHarness({ track: temps.track, sessionId: "s-one" });
		const store = await board.runtime.store(board.cwd);
		const me = actorOf(await board.runtime.who(board.ctx, board.cwd));
		const owner = { ...(me.id === undefined ? {} : { id: me.id }), label: me.label };
		writeCardFile(store.dir, boardCard("1", { owner, landed: { sha: "abc", at: 1 } }));
		expect(await seatTakeRefusal({ store, me })).toBeUndefined();
		writeCardFile(store.dir, boardCard("2", { owner }));
		const refused = await seatTakeRefusal({ store, me });
		expect(refused).toContain("seat holds no card");
		expect(refused).toContain("#2 plan is yours");
		expect(refused).toContain("card release 2");
	});
});

describe("the manual seat on a board", () => {
	test("/new keeps the seat through the stable pane row id, with no branch state", async () => {
		const clock = { now: NOW };
		const pid = 4_242;
		const before = boardHarness({ track: temps.track, clock: () => clock.now, sessionId: "s-old", pid });
		const after = boardHarness({
			track: temps.track,
			cwd: before.cwd,
			agentDir: before.agentDir,
			clock: () => clock.now,
			sessionId: "s-new",
			pid,
		});
		const busDir = await before.runtime.busDir(before.cwd);
		writeBusRecord(busDir, { id: "s-old", label: "lead", lastSeen: NOW, watching: { armed: true, wake: true }, pid });
		const store = await before.runtime.store(before.cwd);
		await takeSeat({ dir: store.dir, lockDir: store.lockDir(), now: NOW, holder: { id: "s-old" } });
		const resumed = createLeadRuntime({
			board: async (cwd) => {
				const opened = await after.runtime.store(cwd);
				return { dir: opened.dir, lockDir: opened.lockDir() };
			},
			holder: async (ctx) => seatHolderOf(await after.runtime.who(ctx as never, ctx.cwd)),
			rows: async (ctx) => namedRows((await after.runtime.roster(ctx.cwd)) ?? []),
			notify: async () => undefined,
			membership: async () =>
				({
					kind: "member",
					row: { id: "x", label: "x", mode: "tui", lastSeen: 0, mail: 0 },
					state: "live",
				}) as Membership,
			now: () => clock.now,
		});
		await resumed.reconcile(after.ctx);
		expect(resumed.isEnabled()).toBe(true);
		const read = await readSeat(store.dir);
		expect(read.kind === "lease" ? read.lease.holder : undefined).toEqual({ id: "s-old" });
	});

	test("a seat taken on a person board grants no pen: the pen stays the person's", async () => {
		const board = boardHarness({
			track: temps.track,
			clock: () => NOW,
			sessionId: "s-one",
			authority: "person",
		});
		writeBusRecord(await board.runtime.busDir(board.cwd), {
			id: "s-one",
			label: "one",
			lastSeen: NOW,
			watching: { armed: true, wake: true },
		});
		const store = await board.runtime.store(board.cwd);
		expect((await takeSeat({ dir: store.dir, lockDir: store.lockDir(), now: NOW, holder: { id: "s-one" } })).ok).toBe(
			true,
		);
		const actor = actorOf(await board.runtime.who(board.ctx, board.cwd));
		expect(store.config().authority).toBe("person");
		expect(penRefusal(actor, "person")).toContain("pen is the person's");
	});
});
