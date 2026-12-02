/**
 * The seat's work grant, at the two places a card gate reads it: the actor's standing and the lease.
 *
 * The rule the card states is one sentence — a working seat is gated exactly as a peer, a held one as
 * it always was — so these cases are the two halves of it: the claim and `execute` it may now take,
 * and the refusal it keeps without the grant. The record's own cases are here because a renewal
 * rebuilds the lease field by field, which is where a new field is silently dropped.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Actor } from "../board/contract.ts";
import { seatCannot, seatOpens, seatTakes } from "./lead.ts";
import {
	asSeatLease,
	handSeat,
	readSeat,
	renewSeat,
	type SeatHolder,
	SEAT_VERSION,
	setWorkSeat,
	takeSeat,
	workingRefusal,
} from "./seat-lease.ts";
import {
	accepted,
	applyOp,
	approved,
	boardOf,
	created,
	LEAD,
	NOW,
	provedFor,
	refusal,
} from "../../test/helpers/fixtures/board-rules.ts";

const ROOT = mkdtempSync(join(tmpdir(), "pi-seat-work-"));
afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

/** The seat with its grant on: one value, and the same session the fixture's seat is. */
const WORKING: Actor = { ...LEAD, seat: "working" };
const HOLDER: SeatHolder = { id: "s-lead" };
const PEER: SeatHolder = { id: "s-core" };

/** A board of this case's own: the directory a lease is written to, and the lock beside it. */
function leaseFile(name: string) {
	const dir = join(ROOT, name);
	return { dir, lockDir: join(ROOT, `${name}-lock`), now: NOW };
}

describe("a working seat at the card gates", () => {
	test("claims a card where a held seat is refused, in the door's own words", () => {
		expect(seatTakes(LEAD)).toBe(seatCannot("taking a card"));
		expect(seatTakes(WORKING)).toBeUndefined();
		const card = created();
		// The seat's own sentence, unchanged: a seat without the grant is told the door that gives it back.
		expect(refusal(applyOp(card, { kind: "claim" }, LEAD, NOW, boardOf(card)))).toContain("Lead mode holds the seat");
		const claimed = accepted(applyOp(card, { kind: "claim" }, WORKING, NOW, boardOf(card)));
		expect(claimed.card.lane).toBe("plan");
		expect(claimed.card.owner).toEqual({ id: LEAD.id, label: LEAD.label });
	});

	test("opens `execute` on a card it holds, which the coordination seat cannot", () => {
		const card = approved(WORKING);
		expect(seatOpens(card, LEAD, "execute")).toBe(seatCannot("opening `execute` on a card this session holds"));
		expect(seatOpens(card, WORKING, "execute")).toBeUndefined();
		const opening = { kind: "move", lane: "execute", artifact: provedFor(card) } as const;
		expect(refusal(applyOp(card, opening, LEAD, NOW, boardOf(card)))).toContain("opening `execute`");
		const opened = accepted(applyOp(card, opening, WORKING, NOW, boardOf(card)));
		expect(opened.card.lane).toBe("execute");
		expect(opened.card.owner).toEqual(card.owner);
	});

	test("adds no authority a peer lacks: the grant does not sign, and does not move another's card", () => {
		const card = approved();
		const blocked = { kind: "move", lane: "blocked", blocker: "decision", blockedBy: "a person decides" } as const;
		// The one allowance the seat has without holding a card is unchanged by the grant, in the same words.
		expect(refusal(applyOp(card, blocked, WORKING, NOW, boardOf(card)))).toBe(
			"#4 is held by billing-core. The seat opens `execute` by approving the contract; moving it stays the holder's.",
		);
	});
});

describe("the grant on the record", () => {
	test("reads only an explicit true, so a hand-edited word is no grant", () => {
		const base = { v: SEAT_VERSION, holder: { id: "s-lead" }, acquiredAt: 1, renewedAt: 1, leaseUntil: 2 };
		expect(asSeatLease({ ...base, work: true })?.work).toBe(true);
		expect(asSeatLease({ ...base, work: "yes" })?.work).toBeUndefined();
		expect(asSeatLease({ ...base, work: 1 })?.work).toBeUndefined();
		expect(asSeatLease(base)?.work).toBeUndefined();
	});

	test("survives a renewal, because the record keeps what is the same holder's", async () => {
		const file = leaseFile("renew");
		const taken = await takeSeat({ ...file, holder: HOLDER, work: true });
		expect(taken.ok && taken.lease?.work).toBe(true);
		const renewed = await renewSeat({ ...file, holder: HOLDER, now: NOW + 60_000 });
		expect(renewed.ok && renewed.lease?.work).toBe(true);
		const read = await readSeat(file.dir);
		expect(read.kind === "lease" && read.lease.work).toBe(true);
	});

	test("is not inherited by a hand: the seat changes hands, the permission does not", async () => {
		const file = leaseFile("hand");
		await takeSeat({ ...file, holder: HOLDER, work: true });
		const handed = await handSeat({ ...file, holder: HOLDER, to: PEER });
		expect(handed.ok && handed.lease?.holder.id).toBe(PEER.id);
		expect(handed.ok && handed.lease?.work).toBeUndefined();
	});

	test("is set and cleared in one write, and a repeat is answered without one", async () => {
		const file = leaseFile("set");
		await takeSeat({ ...file, holder: HOLDER });
		const granted = await setWorkSeat({ ...file, holder: HOLDER, work: true });
		expect(granted.ok && granted.lease?.work).toBe(true);
		// The same answer again moves no term: a grant is a permission, not a renewal.
		const again = await setWorkSeat({ ...file, holder: HOLDER, work: true, now: NOW + 60_000 });
		expect(again.ok && again.lease?.renewedAt).toBe(NOW);
		const withdrawn = await setWorkSeat({ ...file, holder: HOLDER, work: false });
		expect(withdrawn.ok && withdrawn.lease?.work).toBeUndefined();
	});

	test("words the take it refuses, and names the call that gets past a live holder", () => {
		// The take-side sentence is the lease's, so its two arms are pinned here rather than only through
		// the tool: nothing is a refusal until a card is actually held, and the door it names is the verb
		// a session with that card can open.
		expect(workingRefusal(undefined)).toBeUndefined();
		expect(workingRefusal({ id: "12" })).toBe(
			"the seat cannot `edit`: #12 execute is yours — `board seat work` holds the seat and that card, or `card release 12` frees it.",
		);
	});

	test("is nobody's to set on a seat this session does not hold", async () => {
		const file = leaseFile("other");
		await takeSeat({ ...file, holder: HOLDER });
		const refused = await setWorkSeat({ ...file, holder: PEER, work: true });
		expect(refused.ok).toBe(false);
		expect(refused.ok ? undefined : refused.refusal.kind).toBe("live");
		const read = await readSeat(file.dir);
		expect(read.kind === "lease" && read.lease.work).toBeUndefined();
	});
});
