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

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import {
	asSeatLease,
	dropSeat,
	handSeat,
	holderText,
	holdRefusal,
	LEASE_MS,
	NO_ID_REFUSAL,
	readSeat,
	renewForPen,
	refusalLine,
	RENEW_AFTER_MS,
	SEAT_FILE,
	SEAT_VERSION,
	type SeatFile,
	type SeatHolder,
	type SeatLease,
	type SeatNamer,
	seatHolderOf,
	seatState,
	takeRefusedLine,
	takeRefusal,
	takeSeat,
	renewSeat,
	sameSeat,
} from "./seat-lease.ts";

const ROOT = mkdtempSync(join(tmpdir(), "pi-seat-lease-"));
afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

const NOW = 1_000_000;
const GAVIN: SeatHolder = { id: "s-gavin" };
const MIKE: SeatHolder = { id: "s-mike" };

/** The word a surface would print: this suite's roster, and the id's tail for anything else. */
const namer: SeatNamer = (id) => (id === GAVIN.id ? "gavin" : id === MIKE.id ? "mike" : id.slice(-6));

/** One board directory of this case's own, with the lock beside it as the product files it. */
function board(name: string): SeatFile {
	const dir = join(ROOT, name);
	return { dir, lockDir: join(ROOT, `${name}-presence`), now: NOW };
}

/** The record as the file holds it, untrusted, for cases about what is actually on disk. */
function onDisk(file: SeatFile): unknown {
	return JSON.parse(readFileSync(join(file.dir, SEAT_FILE), "utf-8"));
}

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
});

describe("the record", () => {
	test("a board with no seat reads as none, and says so in both shapes", async () => {
		const file = board("empty");
		expect(await readSeat(file.dir)).toEqual({ kind: "none" });
		expect(seatState(undefined, GAVIN, NOW)).toBe("none");
		expect(takeRefusal(undefined, GAVIN, NOW)).toBeUndefined();
	});

	test("holds the holder's id and nothing else", async () => {
		const file = board("shape");
		const taken = await takeSeat({ ...file, holder: GAVIN });
		expect(taken.ok).toBe(true);
		expect(onDisk(file)).toEqual({
			v: SEAT_VERSION,
			holder: { id: GAVIN.id },
			acquiredAt: NOW,
			renewedAt: NOW,
			leaseUntil: NOW + LEASE_MS,
		});
	});

	test("reads a version-1 record as its id, and refuses one with no id to name", () => {
		const legacy = { v: 1, holder: { id: GAVIN.id, label: "gavin" }, acquiredAt: 0, renewedAt: 0, leaseUntil: 1 };
		// The label is dropped: it is the word a rename leaves stale, so a read keeps the identity only.
		expect(asSeatLease(legacy)).toEqual({ v: SEAT_VERSION, holder: GAVIN, acquiredAt: 0, renewedAt: 0, leaseUntil: 1 });
		// A record nobody can be addressed at is debris, and the take's `steal` is what replaces it.
		expect(asSeatLease({ ...legacy, holder: { label: "gavin" } })).toBeUndefined();
		expect(asSeatLease({ ...legacy, holder: { id: "" } })).toBeUndefined();
		expect(asSeatLease({ ...legacy, v: 3 })).toBeUndefined();
		expect(asSeatLease({ ...legacy, acquiredAt: "soon" })).toBeUndefined();
		expect(asSeatLease(null)).toBeUndefined();
	});

	test("a holder is one id: two sessions are told apart by it, whatever they are called", () => {
		expect(sameSeat(GAVIN, { ...GAVIN })).toBe(true);
		expect(sameSeat(GAVIN, MIKE)).toBe(false);
	});
});

describe("the holder a session mints", () => {
	test("is its id, and nothing at all when the host reports none", () => {
		expect(seatHolderOf({ id: GAVIN.id })).toEqual(GAVIN);
		expect(seatHolderOf({})).toBeUndefined();
		expect(seatHolderOf({ id: "" })).toBeUndefined();
		expect(NO_ID_REFUSAL).toContain("no session id");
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

describe("taking the seat", () => {
	test("writes the lease and reads it back as this holder's", async () => {
		const file = board("take");
		const taken = await takeSeat({ ...file, holder: GAVIN });
		expect(taken.ok).toBe(true);
		if (!taken.ok) return;
		expect(taken.lease).toEqual({
			v: SEAT_VERSION,
			holder: GAVIN,
			acquiredAt: NOW,
			renewedAt: NOW,
			leaseUntil: NOW + LEASE_MS,
		});
		const read = await readSeat(file.dir);
		expect(read.kind).toBe("lease");
		expect(read.kind === "lease" ? seatState(read.lease, GAVIN, NOW) : undefined).toBe("mine");
		expect(read.kind === "lease" ? read.lease.holder : undefined).toEqual(GAVIN);
	});

	test("refuses a seat another session holds, naming it and the door, and writes nothing", async () => {
		const file = board("refused");
		await takeSeat({ ...file, holder: GAVIN });
		const before = onDisk(file);
		const refused = await takeSeat({ ...file, holder: MIKE });
		expect(refused.ok).toBe(false);
		if (refused.ok) return;
		expect(refused.refusal.kind).toBe("live");
		const line = takeRefusedLine(refused.refusal, namer, NOW);
		expect(line).toContain("gavin holds it");
		// The door it names is a word a person types, not an argument a model could pass (#1133).
		expect(line).toContain("`/lead steal`");
		expect(onDisk(file)).toEqual(before);
	});

	test("steals a live seat and hands back the holder a notice is owed", async () => {
		const file = board("steal");
		await takeSeat({ ...file, holder: GAVIN });
		const taken = await takeSeat({ ...file, holder: MIKE, steal: true });
		expect(taken.ok).toBe(true);
		if (!taken.ok) return;
		expect(taken.lease?.holder).toEqual(MIKE);
		expect(taken.displaced?.holder).toEqual(GAVIN);
		expect(seatState(taken.lease, GAVIN, NOW)).toBe("live");
	});

	test("takes a lapsed seat without a steal, and calls the holder lapsed rather than present", async () => {
		const file = board("lapsed");
		await takeSeat({ ...file, holder: GAVIN });
		const later = NOW + LEASE_MS;
		const taken = await takeSeat({ ...file, now: later, holder: MIKE });
		expect(taken.ok).toBe(true);
		if (!taken.ok) return;
		expect(taken.displaced?.holder).toEqual(GAVIN);
		const displaced = taken.displaced;
		if (displaced === undefined) return;
		expect(holderText(displaced, namer, later)).toContain("lapsed");
		// The lease a take writes is a fresh term, not the lapsed one plus a holder swap.
		expect(taken.lease?.leaseUntil).toBe(later + LEASE_MS);
	});

	test("leaves exactly one holder when two sessions take it at the same instant", async () => {
		const file = board("race");
		const answers = await Promise.all([takeSeat({ ...file, holder: GAVIN }), takeSeat({ ...file, holder: MIKE })]);
		expect(answers.filter((answer) => answer.ok)).toHaveLength(1);
		expect(answers.filter((answer) => !answer.ok)).toHaveLength(1);
		const read = await readSeat(file.dir);
		expect(read.kind).toBe("lease");
		const winner = answers.find((answer) => answer.ok);
		expect(read.kind === "lease" && winner?.ok ? read.lease.holder : undefined).toEqual(
			winner?.ok ? winner.lease?.holder : undefined,
		);
	});

	test("refuses to overwrite a record it cannot read unless told to", async () => {
		const file = board("debris");
		const path = join(file.dir, SEAT_FILE);
		mkdirSync(file.dir, { recursive: true });
		writeFileSync(path, "{ not a seat\n");
		expect((await readSeat(file.dir)).kind).toBe("unreadable");
		const refused = await takeSeat({ ...file, holder: GAVIN });
		expect(refused.ok).toBe(false);
		if (!refused.ok) expect(refusalLine(refused.refusal, namer, NOW)).toContain("cannot be read");
		// The repair is explicit, and the door is named rather than guessed at.
		const replaced = await takeSeat({ ...file, holder: GAVIN, steal: true });
		expect(replaced.ok).toBe(true);
		expect((await readSeat(file.dir)).kind).toBe("lease");
	});

	test("refuses a write a rival landed over, rather than claiming a seat it does not hold", async () => {
		const file = board("rival");
		const rival = JSON.stringify(
			{ v: SEAT_VERSION, holder: MIKE, acquiredAt: 1, renewedAt: 1, leaseUntil: 2 },
			null,
			"\t",
		);
		const taken = await takeSeat({
			...file,
			holder: GAVIN,
			afterWrite: async (path) => {
				writeFileSync(path, `${rival}\n`);
			},
		});
		expect(taken.ok).toBe(false);
		if (!taken.ok) expect(taken.refusal.kind).toBe("busy");
		expect((await readSeat(file.dir)).kind === "lease").toBe(true);
	});
});

describe("renewing, handing and dropping", () => {
	test("renews this holder's term and keeps when it was acquired", async () => {
		const file = board("renew");
		await takeSeat({ ...file, holder: GAVIN });
		const renewed = await renewSeat({ ...file, now: NOW + RENEW_AFTER_MS + 1, holder: GAVIN });
		expect(renewed.ok).toBe(true);
		if (!renewed.ok) return;
		expect(renewed.lease?.acquiredAt).toBe(NOW);
		expect(renewed.lease?.leaseUntil).toBe(NOW + RENEW_AFTER_MS + 1 + LEASE_MS);
	});

	test("refuses a renewal from a session that does not hold it", async () => {
		const file = board("renew-stranger");
		await takeSeat({ ...file, holder: GAVIN });
		const refused = await renewSeat({ ...file, holder: MIKE });
		expect(refused.ok).toBe(false);
		if (!refused.ok) expect(renewedFor(refused.refusal)).toContain("gavin holds it");
	});

	test("hands the seat in one write, so the giver cannot renew after it and the taker can", async () => {
		const file = board("hand");
		await takeSeat({ ...file, holder: GAVIN });
		const handed = await handSeat({ ...file, holder: GAVIN, to: MIKE });
		expect(handed.ok).toBe(true);
		if (!handed.ok) return;
		expect(handed.lease?.holder).toEqual(MIKE);
		expect(handed.displaced?.holder).toEqual(GAVIN);
		expect((await renewSeat({ ...file, holder: GAVIN })).ok).toBe(false);
		expect((await renewSeat({ ...file, holder: MIKE })).ok).toBe(true);
	});

	test("drops this holder's seat, and a drop of nothing is not a failure", async () => {
		const file = board("drop");
		await takeSeat({ ...file, holder: GAVIN });
		expect((await dropSeat({ ...file, holder: GAVIN })).ok).toBe(true);
		expect(await readSeat(file.dir)).toEqual({ kind: "none" });
		expect((await dropSeat({ ...file, holder: GAVIN })).ok).toBe(true);
	});

	test("answers `busy` when its proof refuses, rather than a drop that is still on disk", async () => {
		// A renewal landed over the copy the drop read: the seat is still somebody's, so the answer says
		// why rather than reporting a drop the record denies. The rival's record is put back untouched.
		const file = board("drop-raced");
		await takeSeat({ ...file, holder: GAVIN });
		const renewed = JSON.stringify(
			{ v: SEAT_VERSION, holder: GAVIN, acquiredAt: NOW, renewedAt: NOW + 1, leaseUntil: NOW + LEASE_MS },
			null,
			"\t",
		);
		const dropped = await dropSeat({
			...file,
			holder: GAVIN,
			afterWrite: async (path) => {
				writeFileSync(path, `${renewed}\n`);
			},
		});
		expect(dropped.ok).toBe(false);
		if (!dropped.ok) expect(dropped.refusal.kind).toBe("busy");
		const kept = (await readSeat(file.dir)) as { kind: string; lease?: SeatLease };
		expect(kept.kind).toBe("lease");
		expect(kept.lease?.renewedAt).toBe(NOW + 1);
	});

	test("leaves a seat it does not hold, so a peer cannot drop it", async () => {
		const file = board("drop-stranger");
		await takeSeat({ ...file, holder: GAVIN });
		const refused = await dropSeat({ ...file, holder: MIKE });
		expect(refused.ok).toBe(false);
		expect((await readSeat(file.dir)).kind).toBe("lease");
	});

	test("answers the one question hand, renew and drop share, naming the seat and not the verb", () => {
		const lease: SeatLease = {
			v: SEAT_VERSION,
			holder: GAVIN,
			acquiredAt: NOW,
			renewedAt: NOW,
			leaseUntil: NOW + LEASE_MS,
		};
		expect(holdRefusal(lease, GAVIN, NOW)).toBeUndefined();
		const refusal = holdRefusal(lease, MIKE, NOW);
		expect(refusal?.kind).toBe("live");
		expect(refusal === undefined ? "" : refusalLine(refusal, namer, NOW)).toContain("gavin holds it");
		const absent = holdRefusal(undefined, GAVIN, NOW);
		expect(absent === undefined ? "" : refusalLine(absent, namer, NOW)).toContain("no seat on this board");
		// A lapsed lease is a refusal to hold and a free take: the two verbs read one state differently.
		expect(holdRefusal(lease, MIKE, NOW + LEASE_MS)?.kind).toBe("expired");
		expect(takeRefusal(lease, MIKE, NOW + LEASE_MS)).toBeUndefined();
	});
});

/** The sentence a hold refusal is given at a door, which is that door's own frame around the fact. */
function renewedFor(refusal: Parameters<typeof refusalLine>[0]): string {
	return `this session does not hold the seat: ${refusalLine(refusal, namer, NOW)}.`;
}
