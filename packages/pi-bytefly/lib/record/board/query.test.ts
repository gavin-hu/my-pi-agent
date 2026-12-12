/**
 * What a query names on a card: the one body the page's palette, the lanes behind it, and
 * `board read`'s `query` all ask.
 *
 * Split from `card.test.ts` with the rank that joined it (#1216): the record's shape and the
 * question a reader asks of it are two capabilities, and the suite that held both had grown past
 * the bar. `matchRank` answers how strongly and `matchesQuery` is that answer read as a boolean,
 * so the cases here hold the two together rather than restating one rule twice.
 */

import { describe, expect, test } from "bun:test";
import { type Card, matchesQuery, MATCH_RANK_JS, matchRank } from "./card.ts";
// A card that passes, so each case changes exactly one field.
import { billingCard as card } from "../../../../../test/helpers/fixtures/board-cards.ts";

describe("matchesQuery", () => {
	test("matches a title, a path hint, or the holder, case-insensitively", () => {
		expect(matchesQuery(card(), "WEBHOOK")).toBe(true);
		expect(matchesQuery(card(), "src/bill")).toBe(true);
		expect(matchesQuery(card({ lane: "execute", owner: { label: "billing-core" } }), "CORE")).toBe(true);
	});

	test("matches the plan, which is the file a reader is holding", () => {
		const planned = card({ planPath: "~/.pi/agent/plans/8872d3adda0e/2026-10-26-1008-the-query.md" });
		expect(matchesQuery(planned, "2026-10-26-1008")).toBe(true);
	});

	test("matches a note's text, which is where a card's reasoning lives", () => {
		const noted = card({
			notes: [
				{ by: "billing-lead", at: 2_000, text: "routes wired; tests next" },
				{ by: "billing-core", at: 3_000, text: "waiting on the CHANGELOG entry" },
			],
		});
		expect(matchesQuery(noted, "changelog")).toBe(true);
		expect(matchesQuery(noted, "routes")).toBe(true);
	});

	test("matches the card's own number, in every spelling a reference is written", () => {
		// The id is the handle a transcript line or a peer's message hands a reader, so the
		// spellings `normalizeCardId` accepts for a reference are the ones answered here.
		const numbered = card({ id: "12" });
		expect(matchesQuery(numbered, "12")).toBe(true);
		expect(matchesQuery(numbered, "#12")).toBe(true);
		expect(matchesQuery(numbered, "012")).toBe(true);
	});

	test("matches no other number: the id is exact, not a substring", () => {
		// A `includes` would make `1` name #1, #10–#19 and #100 whatever the reader typed.
		const numbered = card({ id: "12" });
		expect(matchesQuery(numbered, "1")).toBe(false);
		expect(matchesQuery(numbered, "2")).toBe(false);
		expect(matchesQuery(numbered, "#")).toBe(false);
		// And the cards either side of it: one digit is not the number twelve.
		expect(matchesQuery(card({ id: "4" }), "12")).toBe(false);
	});

	test("matches everything when the query is blank", () => {
		expect(matchesQuery(card(), "  ")).toBe(true);
	});

	test("does not match a card it does not name", () => {
		expect(matchesQuery(card(), "retry branches")).toBe(false);
	});
});

describe("matchRank", () => {
	test("orders the fields a reader means, from their id down to a note's words", () => {
		// One card can answer several rungs at once, so each case holds the field it is about and
		// the needle misses every rung above it: the number is the answer's weight, not a score.
		const worked = card({
			id: "12",
			title: "Billing webhook accepts orders",
			lane: "execute",
			owner: { label: "billing-core" },
			paths: ["src/billing"],
			planPath: "~/.pi/agent/plans/8872d3adda0e/the-query.md",
			notes: [{ by: "billing-core", at: 2_000, text: "waiting on the gateway" }],
		});
		expect(matchRank(worked, "#12")).toBe(0);
		expect(matchRank(worked, "billing webhook")).toBe(1);
		expect(matchRank(worked, "webhook")).toBe(2);
		expect(matchRank(worked, "CORE")).toBe(3);
		expect(matchRank(worked, "src/bill")).toBe(4);
		expect(matchRank(worked, "8872d3adda0e")).toBe(5);
		expect(matchRank(worked, "gateway")).toBe(6);
	});

	test("names no card it does not match, and names every card equally for a blank query", () => {
		// The undefined is what a lane reads as its filter: a rank that answered a number here
		// would draw a card the tool would not return.
		expect(matchRank(card(), "retry branches")).toBeUndefined();
		expect(matchRank(card(), "")).toBe(0);
	});

	test("agrees with matchesQuery on every field, which is what the lanes and the tool read", () => {
		const worked = card({
			id: "12",
			lane: "execute",
			owner: { label: "billing-core" },
			paths: ["src/billing"],
			planPath: "~/.pi/agent/plans/8872d3adda0e/the-query.md",
			notes: [{ by: "billing-core", at: 2_000, text: "waiting on the gateway" }],
		});
		const queries = [
			"",
			"  ",
			"WEBHOOK",
			"billing webhook",
			"src/bill",
			"CORE",
			"feature",
			"8872d3adda0e",
			"gateway",
			"12",
			"#12",
			"1",
			"retry branches",
		];
		for (const query of queries) {
			expect([query, matchesQuery(worked, query)]).toEqual([query, matchRank(worked, query) !== undefined]);
		}
	});
});

describe("MATCH_RANK_JS", () => {
	test("is the same body, safe to splice into a script", () => {
		expect(MATCH_RANK_JS).toBe(String(matchRank));
	});

	test("answers what the module answers", () => {
		const browserRank = new Function(`return (${MATCH_RANK_JS});`)() as (
			card: Card,
			query: string,
		) => number | undefined;
		const worked = card({
			lane: "execute",
			owner: { label: "billing-core" },
			planPath: "~/.pi/agent/plans/8872d3adda0e/the-query.md",
			notes: [{ by: "billing-core", at: 2_000, text: "waiting on the gateway" }],
		});
		const queries = [
			"",
			"  ",
			"WEBHOOK",
			"billing webhook",
			"src/bill",
			"CORE",
			"8872d3adda0e",
			"gateway",
			"changelog",
			"4",
			"#4",
		];
		for (const query of queries) {
			expect([query, browserRank(worked, query)]).toEqual([query, matchRank(worked, query)]);
		}
	});
});
