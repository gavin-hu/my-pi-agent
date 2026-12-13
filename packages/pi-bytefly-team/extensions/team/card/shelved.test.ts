/**
 * The park: its reason boundary, the shape a read is held to, and the operations that write it.
 *
 * Its own suite rather than more cases in `card.test.ts` or `rules.test.ts`, which both sit on
 * a size bar: the park is one capability — a card set aside, in its lane or in the pool — and the
 * record's shape and the lane matrix are the other suites'. `shelve`/`unshelve` are the pool half;
 * `park` is the tool's word for both.
 */

import { describe, expect, test } from "bun:test";
import {
	accepted,
	applyOp,
	boardOf,
	CORE,
	claimed,
	created,
	doneOf,
	LEAD,
	mayOp,
	NOW,
	refusal,
	reviewed,
	stepOf,
} from "../../../../../test/helpers/fixtures/board-rules.ts";
import { type Waiting, isWaiting, MAX_WAITING, normalizeWaiting } from "@gavin-hu/pi-bytefly/lib/record/board/lane.ts";
import { isCard } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { sortForLane } from "@gavin-hu/pi-bytefly/lib/record/board/pile.ts";

const PARK: Waiting = { why: "waiting on pi 1.7 to publish", by: "tom", at: 5_000 };

describe("normalizeWaiting", () => {
	test("keeps one sanitized line, so a row can hold it", () => {
		expect(normalizeWaiting("  waiting on pi 1.7\npublish  ", undefined, "you", false, 1_000)).toEqual({
			waiting: { why: "waiting on pi 1.7 publish", by: "you", at: 1_000 },
		});
	});

	test("refuses an absent or empty reason, because a park with no why is a lost card", () => {
		for (const raw of [undefined, null, 7, "", "   "]) {
			expect(normalizeWaiting(raw, undefined, "you", false, 1_000)).toHaveProperty("error");
		}
	});

	test("holds the one-line cap", () => {
		const long = "x".repeat(MAX_WAITING + 3);
		expect(normalizeWaiting(long, undefined, "you", false, 1_000)).toEqual({
			error: `why is ${MAX_WAITING + 3} characters; the limit is ${MAX_WAITING} — trim 3.`,
		});
		expect(normalizeWaiting("x".repeat(MAX_WAITING), undefined, "you", false, 1_000)).toHaveProperty("waiting");
	});

	test("turns the width the door read into a moment, and keeps the original on a repeat", () => {
		const first = normalizeWaiting("later", 86_400_000, "you", false, 2_000);
		expect(first).toEqual({ waiting: { why: "later", by: "you", at: 2_000, until: 86_402_000 } });
		const again = normalizeWaiting("later", undefined, "you", false, 9_000, PARK);
		expect(again).toEqual({ waiting: { why: "later", by: "you", at: PARK.at } });
	});

	test("refuses a width that is not one", () => {
		for (const raw of [-1, 1.5, "30d"]) {
			expect(normalizeWaiting("later", raw, "you", false, 1_000)).toEqual({
				error: "until must be a length of time in whole milliseconds.",
			});
		}
	});
});

describe("isWaiting", () => {
	test("reads a park with a bound and one without", () => {
		expect(isWaiting(PARK)).toBe(true);
		expect(isWaiting({ ...PARK, until: 9_000 })).toBe(true);
	});

	test("refuses a park that lost its moment, its author, or its why", () => {
		for (const bad of [
			{ by: PARK.by, why: PARK.why },
			{ at: PARK.at, why: PARK.why },
			{ at: PARK.at, by: PARK.by },
			{ ...PARK, why: "" },
			{ ...PARK, by: "" },
			{ ...PARK, at: 1.5 },
			{ ...PARK, why: "x".repeat(MAX_WAITING + 1) },
			{ ...PARK, until: "30d" },
			{ ...PARK, until: 1.5 },
		]) {
			expect(isWaiting(bad)).toBe(false);
		}
		for (const bad of [undefined, null, "parked", 5]) expect(isWaiting(bad)).toBe(false);
	});
});

describe("a park on the card", () => {
	test("a pool card carrying one is a card, and a card without one is unchanged", () => {
		expect(isCard({ ...created(), waiting: PARK })).toBe(true);
		expect(isCard(created())).toBe(true);
	});

	test("a park this build cannot read is not a card", () => {
		// A hand-edited file is where this bites: the record is dropped rather than guessing which
		// half of the park was meant.
		for (const bad of [{ ...PARK, why: "" }, { ...PARK, at: "yesterday" }, true]) {
			expect(isCard({ ...created(), waiting: bad })).toBe(false);
		}
	});
});

describe("shelve and unshelve", () => {
	/** A card in the pool, set aside by the seat. */
	const aside = (note = "waiting on pi 1.7", until?: number) =>
		stepOf(created(), { kind: "shelve", note, ...(until === undefined ? {} : { until }) }, LEAD);

	test("sets a pool card aside with its one line, and marks who and when", () => {
		const card = aside();
		expect(card.lane).toBe("backlog");
		expect(card.waiting).toEqual({ why: "waiting on pi 1.7", by: LEAD.label, at: NOW });
		expect("owner" in card).toBe(false);
	});

	test("needs no claim, which is the whole reason the seat can use it", () => {
		// The seat cannot hold a card, and a park asks it to hold nothing: the actor holds no card
		// here, and the operation still answers yes.
		const pool = created();
		expect(mayOp(pool, { kind: "shelve", note: "not now" }, LEAD, boardOf(pool))).toBeUndefined();
	});

	test("refuses a card somebody holds, and names the route back", () => {
		const card = claimed();
		expect(refusal(applyOp(card, { kind: "shelve", note: "later" }, LEAD, NOW, boardOf(card)))).toBe(
			"#4 is in plan; only a pool card is parked this way — `card release 4` puts it back.",
		);
	});

	test("refuses a finished card", () => {
		const done = stepOf(reviewed(), doneOf(reviewed()), CORE);
		expect(refusal(applyOp(done, { kind: "shelve", note: "later" }, LEAD, NOW, boardOf(done)))).toBe(
			"#4 is done; it cannot be parked.",
		);
	});

	test("fixes the reason on a repeat, and keeps the moment it went aside", () => {
		const first = aside();
		const again = accepted(
			applyOp(first, { kind: "shelve", note: "waiting on the release" }, LEAD, NOW + 5_000, boardOf(first)),
		);
		expect(again.changed).toBe(true);
		expect(again.card.waiting).toEqual({ why: "waiting on the release", by: LEAD.label, at: NOW });
	});

	test("repeating the same sentence is the same park, so the revision does not move", () => {
		const first = aside();
		const again = applyOp(first, { kind: "shelve", note: "waiting on pi 1.7" }, LEAD, NOW + 5_000, boardOf(first));
		expect(accepted(again).changed).toBe(false);
	});

	test("bounds the park to a moment, from the width the door read", () => {
		expect(aside("until the release", 86_400_000).waiting?.until).toBe(NOW + 86_400_000);
	});

	test("answers an open offer, so the two pool facts never share a card", () => {
		const offered = stepOf(created(), { kind: "offer" }, LEAD);
		expect(offered.offeredAt).toBe(NOW);
		expect("offeredAt" in stepOf(offered, { kind: "shelve", note: "not now" }, LEAD)).toBe(false);
	});

	test("a parked card is not offered", () => {
		const card = aside();
		expect(refusal(applyOp(card, { kind: "offer" }, LEAD, NOW, boardOf(card)))).toBe(
			"#4 is parked (waiting on pi 1.7); `advance` it first.",
		);
	});

	test("a claim clears the park, because taking the card is the decision", () => {
		expect("waiting" in stepOf(aside(), { kind: "claim" }, CORE)).toBe(false);
	});

	test("unshelve puts it back, and is a no-op when nothing was set aside", () => {
		const back = stepOf(aside(), { kind: "unshelve" }, LEAD);
		expect("waiting" in back).toBe(false);
		expect(back.lane).toBe("backlog");
		expect(accepted(applyOp(back, { kind: "unshelve" }, LEAD, NOW, boardOf(back))).changed).toBe(false);
	});

	test("a hand-edited park on a held card does not survive a return to the pool", () => {
		// A park only ever sits on a pool card, so this record is one this build cannot write in that
		// lane: the write that returns the card clears it rather than leaving the field on somebody's work.
		const stale = { ...claimed(), waiting: { why: "hand-edited", by: LEAD.label, at: NOW } };
		expect("waiting" in stepOf(stale, { kind: "reclaim" }, LEAD)).toBe(false);
	});

	test("a parked pool card rides at the bottom of the pool it stays in", () => {
		const aside = { why: "not now", by: LEAD.label, at: NOW };
		const idle = { ...created(), id: "5", title: "Later" };
		const shelf = { ...created(), id: "6", title: "Much later", waiting: aside };
		// The pool's order is the store's: lane, then the park, then priority and id.
		expect(sortForLane([shelf, idle]).map((card) => card.id)).toEqual(["5", "6"]);
	});
});
