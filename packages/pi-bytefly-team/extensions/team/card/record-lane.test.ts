/**
 * The lane record: the five lanes, the words every surface prints, and the derivation that puts a
 * card in one.
 *
 * A lane table is only worth having if the surfaces cannot spell a lane a second way, so what is
 * pinned here is the table's shape — one word per lane — and {@link laneOf}'s order, which is the
 * whole rule: a landed card is done, a parked owned card is blocked, an approval that still speaks
 * opens execute, an owned card is being planned, and nobody's card is in the pool.
 */

import { describe, expect, test } from "bun:test";
import { CARD_VERSION, type Card as CardRecord } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import {
	isLane,
	LANES,
	laneIndex,
	laneOf,
	OWNERLESS_LANES,
	pulled,
	terminal,
	type Waiting,
} from "@gavin-hu/pi-bytefly/lib/record/board/lane.ts";
import { promiseEvidence } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { LANE_WORDS } from "@gavin-hu/pi-bytefly-team/extensions/team/card/tone.ts";

/** A card whose facts derive `lane`, with only the fields the derivation reads set. */
function facts(overrides: Partial<CardRecord> = {}): CardRecord {
	return {
		v: CARD_VERSION,
		id: "4",
		title: "One",
		lane: "backlog",
		paths: [],
		notes: [],
		notesDropped: 0,
		rev: 1,
		createdAt: 1,
		updatedAt: 1,
		by: "lead",
		...overrides,
	};
}

const WAITING: Waiting = { why: "legal", by: "lead", at: 1 };
const CONTRACT = { goal: "g", acceptance: "a", scopeOut: "s" };
const approvedContract = (base: CardRecord) => ({
	...CONTRACT,
	approved: {
		by: "the person",
		at: 1,
		person: true as const,
		evidence: promiseEvidence({ contract: CONTRACT, planPath: base.planPath }),
	},
});

describe("the lane table", () => {
	test("is the five lanes, in the order every surface reads them", () => {
		expect([...LANES]).toEqual(["backlog", "plan", "execute", "blocked", "done"]);
		expect(laneIndex("backlog")).toBe(0);
		expect(laneIndex("done")).toBe(4);
	});

	test("gives every lane a word, an empty word, and a role", () => {
		for (const lane of LANES) {
			const word = LANE_WORDS[lane];
			expect(word.label, lane).not.toBe("");
			expect(word.empty, lane).not.toBe("");
			expect(["muted", "warn", "accent", "danger", "success"]).toContain(word.role);
		}
	});

	test("has one ownerless lane, one terminal one, and two pulled", () => {
		expect([...OWNERLESS_LANES]).toEqual(["backlog"]);
		expect(LANES.filter(terminal)).toEqual(["done"]);
		expect(LANES.filter(pulled)).toEqual(["plan", "execute"]);
	});

	test("recognizes a lane, and refuses anything else", () => {
		expect(isLane("execute")).toBe(true);
		expect(isLane("doing")).toBe(false);
		expect(isLane(4)).toBe(false);
		expect(isLane(undefined)).toBe(false);
	});
});

describe("laneOf", () => {
	test("puts nobody's card in the pool", () => {
		const card = facts();
		expect(laneOf(card)).toBe("backlog");
		// A park on a pool card is a shelf: it stays in the pool and keeps its reason.
		expect(laneOf({ ...card, waiting: WAITING })).toBe("backlog");
	});

	test("puts an owned card in plan until its approval speaks", () => {
		const owner = { label: "billing-core" };
		expect(laneOf(facts({ owner }))).toBe("plan");
		const card = facts({ owner });
		expect(laneOf({ ...card, contract: approvedContract(card) })).toBe("execute");
	});

	test("puts an owned park in blocked, and keeps the pool a park apart", () => {
		const owner = { label: "billing-core" };
		expect(laneOf(facts({ owner, waiting: WAITING }))).toBe("blocked");
		// A pool card with a park is a shelf, not a blocked card: no lane owns it.
		expect(laneOf(facts({ waiting: WAITING }))).toBe("backlog");
	});

	test("puts a landed card in done, whatever else it carries", () => {
		const owner = { label: "billing-core" };
		const card = facts({ owner, waiting: WAITING });
		expect(laneOf({ ...card, landed: { sha: "abc1234", at: 2 } })).toBe("done");
	});

	test("follows an approval the card has outgrown back to plan", () => {
		const owner = { label: "billing-core" };
		const card = facts({ owner });
		const changed: CardRecord = {
			...card,
			contract: { ...approvedContract(card), goal: "a different promise" },
		};
		expect(laneOf(changed)).toBe("plan");
	});
});
