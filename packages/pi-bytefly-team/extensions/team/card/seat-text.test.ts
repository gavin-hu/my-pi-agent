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

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import { seatBoardIn, seatOnDisk } from "../../../../../test/helpers/seat-fixture.ts";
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
	takeRefusedLine,
	takeSeat,
} from "./seat-text.ts";

const ROOT = mkdtempSync(join(tmpdir(), "pi-seat-text-"));
afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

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
