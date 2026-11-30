/**
 * The seat's lease: who holds it, for how long, and every way a write may be refused.
 *
 * A temp directory per case, the clock handed in, and the board lock taken for real — the lock is
 * the reason two racing takes cannot both win, so a case that stubbed it would prove the wrong
 * thing. The rival window is `afterWrite`, which is the one instant no local lock orders.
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
	LEASE_MS,
	mayHold,
	mayTake,
	readSeat,
	RENEW_AFTER_MS,
	SEAT_FILE,
	type SeatFile,
	type SeatHolder,
	seatState,
	takeSeat,
	renewSeat,
	sameSeat,
} from "./seat-lease.ts";

const ROOT = mkdtempSync(join(tmpdir(), "pi-seat-lease-"));
afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

const NOW = 1_000_000;
const GAVIN: SeatHolder = { id: "s-gavin", label: "gavin" };
const MIKE: SeatHolder = { id: "s-mike", label: "mike" };

/** One board directory of this case's own, with the lock beside it as the product files it. */
function board(name: string): SeatFile {
	const dir = join(ROOT, name);
	return { dir, lockDir: join(ROOT, `${name}-presence`), now: NOW };
}

/** The record as the file holds it, untrusted, for cases about what is actually on disk. */
function onDisk(file: SeatFile): unknown {
	return JSON.parse(readFileSync(join(file.dir, SEAT_FILE), "utf-8"));
}

describe("the record", () => {
	test("a board with no seat reads as none, and says so in both shapes", async () => {
		const file = board("empty");
		expect(await readSeat(file.dir)).toEqual({ kind: "none" });
		expect(seatState(undefined, GAVIN, NOW)).toBe("none");
		expect(mayTake(undefined, GAVIN, NOW)).toBeUndefined();
	});

	test("narrows an untrusted value, and refuses every shape this build did not write", () => {
		expect(asSeatLease({ v: 1, holder: GAVIN, acquiredAt: 0, renewedAt: 0, leaseUntil: 1 })).toBeDefined();
		expect(asSeatLease({ v: 2, holder: GAVIN, acquiredAt: 0, renewedAt: 0, leaseUntil: 1 })).toBeUndefined();
		expect(asSeatLease({ v: 1, holder: { label: "" }, acquiredAt: 0, renewedAt: 0, leaseUntil: 1 })).toBeUndefined();
		expect(asSeatLease({ v: 1, holder: GAVIN, acquiredAt: 0, renewedAt: 0, leaseUntil: "soon" })).toBeUndefined();
		expect(asSeatLease(null)).toBeUndefined();
	});

	test("a holder is one name: the ids when both have one, else the label without case", () => {
		expect(sameSeat(GAVIN, { ...GAVIN })).toBe(true);
		expect(sameSeat(GAVIN, { label: "GAVIN" })).toBe(true);
		expect(sameSeat(GAVIN, MIKE)).toBe(false);
		// Two sessions that both report an id are told apart by it, whatever they are called.
		expect(sameSeat({ id: "s-1", label: "gavin" }, { id: "s-2", label: "gavin" })).toBe(false);
	});
});

describe("taking the seat", () => {
	test("writes the lease and reads it back as this holder's", async () => {
		const file = board("take");
		const taken = await takeSeat({ ...file, holder: GAVIN });
		expect(taken.ok).toBe(true);
		if (!taken.ok) return;
		expect(taken.lease).toEqual({ v: 1, holder: GAVIN, acquiredAt: NOW, renewedAt: NOW, leaseUntil: NOW + LEASE_MS });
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
		expect(refused.error).toContain("gavin holds it");
		expect(refused.error).toContain("steal: true");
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
		expect(holderText(displaced, later)).toContain("lapsed");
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
		if (!refused.ok) expect(refused.error).toContain("cannot be read");
		// The repair is explicit, and the door is named rather than guessed at.
		const replaced = await takeSeat({ ...file, holder: GAVIN, steal: true });
		expect(replaced.ok).toBe(true);
		expect((await readSeat(file.dir)).kind).toBe("lease");
	});

	test("refuses a write a rival landed over, rather than claiming a seat it does not hold", async () => {
		const file = board("rival");
		const rival = JSON.stringify({ v: 1, holder: MIKE, acquiredAt: 1, renewedAt: 1, leaseUntil: 2 }, null, "\t");
		const taken = await takeSeat({
			...file,
			holder: GAVIN,
			afterWrite: async (path) => {
				writeFileSync(path, `${rival}\n`);
			},
		});
		expect(taken.ok).toBe(false);
		if (!taken.ok) expect(taken.error).toContain("another session wrote the seat");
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
		if (!refused.ok) expect(refused.error).toContain("does not hold the seat");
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

	test("leaves a seat it does not hold, so a peer cannot drop it", async () => {
		const file = board("drop-stranger");
		await takeSeat({ ...file, holder: GAVIN });
		const refused = await dropSeat({ ...file, holder: MIKE });
		expect(refused.ok).toBe(false);
		expect((await readSeat(file.dir)).kind).toBe("lease");
	});

	test("answers the one question hand, renew and drop share, naming the seat and not the verb", () => {
		const lease = { v: 1 as const, holder: GAVIN, acquiredAt: NOW, renewedAt: NOW, leaseUntil: NOW + LEASE_MS };
		expect(mayHold(lease, GAVIN, NOW)).toBeUndefined();
		expect(mayHold(lease, MIKE, NOW)).toContain("gavin holds it");
		expect(mayHold(undefined, GAVIN, NOW)).toContain("no seat on this board");
	});
});
