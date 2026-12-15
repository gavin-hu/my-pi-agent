/**
 * The seat's record: the lease, its four verbs, and every way a write may be refused.
 *
 * A temp directory per case, the clock handed in, and the board lock taken for real — the lock is the
 * reason two racing takes cannot both win, so a case that stubbed it would prove the wrong thing. The
 * rival window is `afterWrite`, the one instant no local lock orders.
 *
 * What the doors *say* from a refusal is the extension's, and its suite is
 * `extensions/team/card/seat-text.test.ts`: a case here asserts the kind of a refusal, and a case
 * there asserts its sentence, so the fact and the wording cannot drift into one file.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";
import { seatBoardIn, seatOnDisk } from "../../../../../test/helpers/seat-fixture.ts";
import {
	asSeatLease,
	dropSeat,
	LEASE_MS,
	readSeat,
	RENEW_AFTER_MS,
	SEAT_FILE,
	SEAT_VERSION,
	type SeatFile,
	type SeatHolder,
	type SeatLease,
	type SeatTakeover,
	holdRefusal,
	renewSeat,
	sameSeat,
	NO_ID_REFUSAL,
	handSeat,
	seatHolderOf,
	seatState,
	takeRefusal,
	takeSeat,
} from "./seat.ts";

const ROOT = mkdtempSync(join(tmpdir(), "pi-seat-text-"));
afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

const NOW = 1_000_000;
const GAVIN: SeatHolder = { id: "s-gavin" };
const MIKE: SeatHolder = { id: "s-mike" };

/** One board directory of this case's own, filed under this suite's root at its own instant. */
const board = (name: string): SeatFile => seatBoardIn(ROOT, name, NOW);

const onDisk = seatOnDisk;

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

	test("keeps a valid takeover record and drops a malformed one without refusing the lease", () => {
		const takeover: SeatTakeover = {
			by: "standby",
			at: NOW,
			debt: ["requested", "land"],
			previous: { kind: "lapsed", holder: GAVIN, leaseUntil: NOW - 1 },
			candidates: [MIKE.id, GAVIN.id],
		};
		const base: SeatLease = {
			v: SEAT_VERSION,
			holder: MIKE,
			acquiredAt: NOW,
			renewedAt: NOW,
			leaseUntil: NOW + LEASE_MS,
		};
		expect(asSeatLease({ ...base, takeover })).toEqual({ ...base, takeover });
		expect(asSeatLease({ ...base, takeover: { ...takeover, debt: ["mail"] } })).toEqual(base);
		expect(asSeatLease({ ...base, takeover: { ...takeover, by: "take" } })).toEqual(base);
		expect(asSeatLease({ ...base, takeover: { ...takeover, previous: { kind: "lapsed", holder: {} } } })).toEqual(base);
		expect(asSeatLease({ ...base, takeover: "standby" })).toEqual(base);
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

	test("a lapsed lease that still names the holder is that holder's own; a peer's is expired", () => {
		const lapsed: SeatLease = { v: SEAT_VERSION, holder: GAVIN, acquiredAt: 0, renewedAt: 0, leaseUntil: NOW };
		// Nobody took the office, so the term running out does not hand it to the crowd: the door that
		// spends it keeps it, and the fourth verb agrees with hand, renew and drop (#1750).
		expect(seatState(lapsed, GAVIN, NOW + 60_000)).toBe("mine");
		// A term that ran out under somebody else is a free take, and the word is `/lead take`.
		expect(seatState(lapsed, MIKE, NOW + 60_000)).toBe("expired");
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
		// The word that displaces it is a door a person types, not an argument a model could pass
		// (#1133): `seat-text.test.ts` asserts the sentence, and this case the fact it is worded from.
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
		// Lapsed at `later`: the term had run out when the rival took it, so the word is `lapsed`.
		expect(displaced.leaseUntil).toBeLessThanOrEqual(later);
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
		if (!refused.ok) expect(refused.refusal.kind).toBe("unreadable");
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

	test("writes a takeover only on a standby take, preserves it through renewal, and clears it on hand or ordinary take", async () => {
		const takeover: SeatTakeover = {
			by: "standby",
			at: NOW,
			debt: ["approve"],
			previous: { kind: "none" },
			candidates: [GAVIN.id, MIKE.id],
		};
		const standby = board("standby-take");
		const taken = await takeSeat({ ...standby, holder: GAVIN, takeover });
		expect(taken.ok && taken.lease?.takeover).toEqual(takeover);
		const renewed = await renewSeat({ ...standby, now: NOW + RENEW_AFTER_MS + 1, holder: GAVIN });
		expect(renewed.ok && renewed.lease?.takeover).toEqual(takeover);
		const handed = await handSeat({ ...standby, now: NOW + RENEW_AFTER_MS + 2, holder: GAVIN, to: MIKE });
		expect(handed.ok && handed.lease?.takeover).toBeUndefined();

		const ordinary = board("ordinary-take");
		await takeSeat({ ...ordinary, holder: GAVIN, takeover });
		const displaced = await takeSeat({ ...ordinary, now: NOW + 1, holder: MIKE, steal: true });
		expect(displaced.ok && displaced.lease?.takeover).toBeUndefined();
	});

	test("refuses a renewal from a session that does not hold it", async () => {
		const file = board("renew-stranger");
		await takeSeat({ ...file, holder: GAVIN });
		const refused = await renewSeat({ ...file, holder: MIKE });
		expect(refused.ok).toBe(false);
		if (!refused.ok) expect(refused.refusal.kind).toBe("live");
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
		const absent = holdRefusal(undefined, GAVIN, NOW);
		expect(absent?.kind).toBe("none");
		// A lapsed lease is a refusal to hold and a free take: the two verbs read one state differently.
		expect(holdRefusal(lease, MIKE, NOW + LEASE_MS)?.kind).toBe("expired");
		expect(takeRefusal(lease, MIKE, NOW + LEASE_MS)).toBeUndefined();
	});
});
