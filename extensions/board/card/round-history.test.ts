/**
 * The round's history line and the two budgets: what a screen prints once a queue is one line.
 *
 * Split out of `round-text.test.ts` (#1179) rather than grown there: that suite is 364 lines against
 * the 400 bar, and these are rules of their own — the history is a count on one line and the one list
 * a cap would otherwise hide, and a queue's refs are bounded by a number rather than by a column.
 *
 * The two surfaces share every sentence and differ in one argument, `refs`, so each case asks the same
 * body twice where it matters: the read keeps every id and `/team` keeps `SCREEN_REFS` of them.
 */

import { describe, expect, test } from "bun:test";
import { minuteOldCards } from "../../../test/helpers/fixtures/board-cards.ts";
import { buildRound } from "../../../lib/record/board/round.ts";
import { formatDecisions, historyLines, SCREEN_REFS } from "./round-text.ts";

const NOW = 1_760_000_000_000;

// A card a minute old, as the store would have written it.
const card = minuteOldCards(NOW);

/** A finished card, which owes nobody a signature and needs no id on a line. */
const closed = (id: string) => card(id, { lane: "done" });

/** A card the note cap and the lane cap took text from. */
const capped = (id: string) => card(id, { notesDropped: 3, logDropped: 2 });

describe("the history", () => {
	test("is a count on the done line, and never an id", () => {
		const cards = [closed("1"), closed("2")];
		const line = historyLines(cards, buildRound(cards, NOW));
		expect(line).toBe("2 done, 2 archivable");
		// A finished card has a surface of its own — `board read lane: done`, the page — so the ids are
		// the one thing this line does not need, and a census is not a queue.
		expect(line).not.toContain("#");
	});

	test("names the cards that lost text, and elides past the budget", () => {
		const cards = ["1", "2", "3", "4", "5", "6", "7", "8", "9"].map(capped);
		expect(historyLines(cards, buildRound(cards, NOW), SCREEN_REFS)).toBe(
			"dropped history: #1, #2, #3, #4, #5, #6, #7, #8, +1 more",
		);
		// The read keeps every ref, and the sentence that says why the refs are worth printing: a screen
		// has a width, and that clause is the whole of what an elided line has left.
		expect(historyLines(cards, buildRound(cards, NOW))).toBe(
			"dropped history: #1, #2, #3, #4, #5, #6, #7, #8, #9 — the card keeps the count, not the text",
		);
	});

	test("is nothing at all on a board with no history", () => {
		expect(historyLines([], buildRound([], NOW))).toBe("");
		expect(historyLines([card("1")], buildRound([card("1")], NOW))).toBe("");
	});
});

describe("the queues", () => {
	test("print bare ids where the heading already names the lane", () => {
		const cards = [card("1"), card("2"), card("3", { waiting: { why: "later", by: "gavin", at: NOW } })];
		expect(formatDecisions(buildRound(cards, NOW))).toBe("unassigned (2): #1, #2\nshelved (1): #3");
	});

	test("keep the lane on each ref where the group mixes them", () => {
		// The one group a card reaches from two lanes. Handed a round directly, because the rule is the
		// printer's: a fixture that faked the sign evidence `untold` reads would test the gate instead.
		const round = {
			...buildRound([], NOW),
			untold: [card("1", { lane: "plan" }), card("2", { lane: "execute", planPath: "p.md" })],
		};
		expect(formatDecisions(round)).toBe("untold (2): #1 plan, #2 execute");
	});

	test("end in one count past the budget, and a blocked card names the block it waits on", () => {
		const pool = Array.from({ length: 10 }, (_, index) => card(String(index + 1)));
		const blocked = card("11", {
			lane: "blocked",
			owner: { label: "billing-core" },
			waiting: { why: "gateway", by: "billing-core", at: NOW },
			notes: [{ by: "x", at: NOW, text: "gateway" }],
		});
		const lines = formatDecisions(buildRound([...pool, blocked], NOW), SCREEN_REFS).split("\n");
		expect(lines[0]).toBe("unassigned (10): #1, #2, #3, #4, #5, #6, #7, #8 +2 more");
		expect(lines[1]).toBe("blocked (1): #11 — held by billing-core (a session): gateway");
	});

	test("print a blocked card's record, never its note", () => {
		// The failure the rule exists for (#1327): one blocked card's 3,000-character note landed
		// verbatim in a seven-line round. The record bounds the sentence and a screen bounds it again,
		// while the read prints the record whole and still reads no history.
		const note = "prose about the fixture ".repeat(140);
		const why = "the gateway owner has not answered the retry question, and the fixture cannot be pinned until they do";
		const blocked = card("11", {
			lane: "blocked",
			owner: { label: "gavin", id: "s-gavin" },
			waiting: { why, by: "gavin", at: NOW, person: true },
			notes: [{ by: "gavin", at: NOW, text: note }],
		});
		const round = buildRound([blocked], NOW);
		const [screen] = formatDecisions(round, SCREEN_REFS).split("\n");
		const held = "blocked (1): #11 — held by gavin (a person): ";
		expect(screen?.startsWith(held)).toBe(true);
		expect(screen?.endsWith("…")).toBe(true);
		expect(screen?.length).toBeLessThan(held.length + 60);
		expect(screen).not.toContain(note);
		const read = formatDecisions(round).split("\n")[0];
		expect(read).toBe(held + why);
		expect(read).not.toContain(note);
	});
});
