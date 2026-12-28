/**
 * `laneDebt`'s own case: the four scopes, the clock on its own, and the age nobody recorded.
 *
 * A unit case and not a browser one, because every question here is about arithmetic over cards —
 * the page's only job with this function is to print what it returns.
 */

import { describe, expect, test } from "bun:test";
import { type DebtCard, laneDebt } from "./debt.ts";

const NOW = 1_000_000_000;
const UNTOUCHED_MS = 30 * 60 * 1_000;
const IN_FLIGHT = ["plan", "execute"] as const;

/** A card, as this rule reads it, with only the fields a case cares about. */
function card(fields: Partial<DebtCard> & Pick<DebtCard, "lane">): DebtCard {
	return { updatedAt: NOW, ...fields } as DebtCard;
}

describe("what is wrong with a lane", () => {
	test("counts a claimed card that has gone untouched, and not one being worked on", () => {
		const debt = laneDebt(
			[
				card({ lane: "execute", owner: "tom", updatedAt: NOW - UNTOUCHED_MS - 1 }),
				card({ lane: "execute", owner: "tom", updatedAt: NOW - UNTOUCHED_MS + 1 }),
			],
			NOW,
			UNTOUCHED_MS,
			IN_FLIGHT,
		);
		expect(debt.stranded).toBe(1);
	});

	test("moves only with the clock: stranded changes, the age it was given does not", () => {
		const cards = [card({ lane: "execute", owner: "tom", since: NOW - 26 * 60 * 60 * 1_000 })];
		const early = laneDebt(cards, NOW, UNTOUCHED_MS, IN_FLIGHT);
		const late = laneDebt(cards, NOW + UNTOUCHED_MS * 4, UNTOUCHED_MS, IN_FLIGHT);
		expect(early.stranded).toBe(0);
		expect(late.stranded).toBe(1);
		expect(late.oldest).toBe(early.oldest);
	});

	test("a backlog of untouched, unowned cards is a backlog, not a fault", () => {
		const pool = Array.from({ length: 20 }, (_, index) =>
			card({ lane: "backlog", updatedAt: NOW - UNTOUCHED_MS * 10 - index }),
		);
		expect(laneDebt(pool, NOW, UNTOUCHED_MS, IN_FLIGHT)).toEqual({ stranded: 0, unclaimed: 0 });
	});

	test("a parked card is a decision, so blocked draws nothing", () => {
		const parked = [card({ lane: "blocked", owner: "lilly", updatedAt: NOW - UNTOUCHED_MS * 20 })];
		expect(laneDebt(parked, NOW, UNTOUCHED_MS, IN_FLIGHT)).toEqual({ stranded: 0, unclaimed: 0 });
	});

	test("an unclaimed card in flight is the anomaly, and it is not also stranded", () => {
		const debt = laneDebt([card({ lane: "plan", updatedAt: NOW - UNTOUCHED_MS * 5 })], NOW, UNTOUCHED_MS, IN_FLIGHT);
		expect(debt).toEqual({ stranded: 0, unclaimed: 1 });
	});

	test("the earliest entry is the oldest, whichever order the cards arrive in", () => {
		// `oldest` is a moment, and the age printed from it is how long the longest-sitting card has
		// been here — so the moment is the smallest one. A single-card case cannot tell min from max.
		const early = NOW - 3 * 60 * 60 * 1_000;
		const late = NOW - 60_000;
		const both = (first: number, second: number) =>
			laneDebt(
				[card({ lane: "execute", owner: "tom", since: first }), card({ lane: "execute", owner: "tom", since: second })],
				NOW,
				UNTOUCHED_MS,
				IN_FLIGHT,
			);
		expect(both(early, late).oldest).toBe(early);
		expect(both(late, early).oldest).toBe(early);
	});

	test("the age nobody recorded is absent, never a guess from the last write", () => {
		const debt = laneDebt([card({ lane: "execute", owner: "tom" })], NOW, UNTOUCHED_MS, IN_FLIGHT);
		expect(debt.oldest).toBeUndefined();
		expect(
			laneDebt([card({ lane: "execute", owner: "tom", since: NOW - 60_000 })], NOW, UNTOUCHED_MS, IN_FLIGHT).oldest,
		).toBe(NOW - 60_000);
	});
});
