/**
 * The dependency graph: what a card waits for, who waits on it, and the links that
 * must never be written.
 *
 * The refusals are asserted by their sentence, because that sentence is the whole
 * answer a caller shows — the tool's error line and the page's banner are the same
 * words.
 */

import { describe, expect, test } from "bun:test";
import { MAX_DEPENDS, type Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import {
	blockersOf,
	cardRefs,
	dependentIndexOf,
	dependentsIn,
	dependentsOf,
	dependedOn,
	indexOf,
	lanesText,
	normalizeDepends,
	openDependentsIn,
	openDependentsOf,
	readiedBy,
	waitingOn,
	wouldCycle,
} from "./links.ts";

// A card that passes, so each case changes one field.
import { numberedCard as card } from "../../../../../test/helpers/fixtures/board-cards.ts";

/** A card somebody holds, which is the only way one leaves the pool. */
function held(id: string, lane: "execute" | "blocked" | "done" = "execute", overrides: Partial<Card> = {}): Card {
	return card(id, { lane, owner: { label: "billing-core" }, ...overrides });
}

describe("blockersOf", () => {
	test("names the dependencies that are not finished, in the order the card lists them", () => {
		const board = indexOf([card("1"), held("2"), held("3", "done"), card("4", { dependsOn: ["3", "2", "1"] })]);
		const blockers = blockersOf(board.get("4") as Card, board);
		expect(blockers.map((entry) => entry.id)).toEqual(["2", "1"]);
	});

	test("a card with no links waits on nothing", () => {
		const board = indexOf([card("1")]);
		expect(blockersOf(board.get("1") as Card, board)).toEqual([]);
	});
});

describe("lanesText", () => {
	test("names each card with the lane that makes it a decision", () => {
		const board = indexOf([held("2"), held("3", "blocked")]);
		expect(lanesText(blockersOf(board.get("2") as Card, board))).toBe("");
		expect(lanesText([board.get("3") as Card, board.get("2") as Card])).toBe("#3 (blocked), #2 (execute)");
	});

	test("adds the card's title when the reader is the page's card face", () => {
		// The page has the room and the reader has to know which card it is; a refusal
		// sentence stays ids and lanes, so the same list still reads short in a row.
		const board = indexOf([held("2"), held("3", "blocked")]);
		const cards = [board.get("3") as Card, board.get("2") as Card];
		expect(lanesText(cards, { titles: true })).toBe("#3 (blocked) feature 3, #2 (execute) feature 2");
		expect(lanesText(cards)).toBe(lanesText(cards, { titles: false }));
	});

	test("says nothing for an empty list", () => {
		expect(lanesText([])).toBe("");
		expect(lanesText([], { titles: true })).toBe("");
	});
});

describe("cardRefs", () => {
	test("names a list of ids without the lane every one of them shares", () => {
		expect(cardRefs(["2", "3"])).toBe("#2, #3");
		expect(cardRefs([])).toBe("");
	});

	test("is the spelling under the drop refusal, so one list reads one way", () => {
		const board = indexOf([card("1"), card("5", { dependsOn: ["1"] })]);
		expect(dependedOn("1", board)).toBe("#1 is waited on by #5; drop that card first.");
	});
});

describe("waitingOn", () => {
	test("says which card waits and what it waits on, lane and all", () => {
		const board = indexOf([held("2"), card("4", { dependsOn: ["2"] })]);
		expect(waitingOn(board.get("4") as Card, board)).toBe("#4 waits on #2 (execute).");
	});

	test("lists every open blocker", () => {
		const board = indexOf([card("1"), held("2"), card("4", { dependsOn: ["1", "2"] })]);
		expect(waitingOn(board.get("4") as Card, board)).toBe("#4 waits on #1 (backlog), #2 (execute).");
	});

	test("says nothing once every dependency is done", () => {
		const board = indexOf([held("2", "done"), card("4", { dependsOn: ["2"] })]);
		expect(waitingOn(board.get("4") as Card, board)).toBeUndefined();
	});
});

describe("readiedBy", () => {
	test("names every dependency once the last of them is finished", () => {
		const board = indexOf([held("2", "done"), held("3", "done"), card("4", { dependsOn: ["3", "2"] })]);
		// The order the card names them, and all of them: a card that waited on two is owed both
		// names, so the singular reading of the sentence cannot be the whole truth.
		expect(readiedBy(board.get("4") as Card, board)).toBe("#3, #2");
	});

	test("says nothing while one is open, and nothing for a card that recorded none", () => {
		const board = indexOf([held("2", "done"), held("3"), card("4", { dependsOn: ["2", "3"] }), card("5")]);
		expect(readiedBy(board.get("4") as Card, board)).toBeUndefined();
		// A card that never waited was always takeable: there is no transition to announce.
		expect(readiedBy(board.get("5") as Card, board)).toBeUndefined();
	});

	test("names a link whose card left the board, because that link cannot block", () => {
		// `blockersOf` filters a card that is not on the board, which is what `claim` allows —
		// so the reader is given the list it waited on rather than the leftovers of it.
		const board = indexOf([card("4", { dependsOn: ["9"] })]);
		expect(readiedBy(board.get("4") as Card, board)).toBe("#9");
	});
});

describe("dependentsOf and dependedOn", () => {
	test("finds the cards that name one, in id order", () => {
		const board = indexOf([card("1"), card("5", { dependsOn: ["1"] }), card("3", { dependsOn: ["1", "5"] })]);
		expect(dependentsOf("1", board).map((entry) => entry.id)).toEqual(["3", "5"]);
	});

	test("refuses a drop in the words the caller shows", () => {
		const board = indexOf([card("1"), card("5", { dependsOn: ["1"] })]);
		expect(dependedOn("1", board)).toBe("#1 is waited on by #5; drop that card first.");
	});

	test("says nothing when nothing waits on it", () => {
		const board = indexOf([card("1"), card("5")]);
		expect(dependedOn("1", board)).toBeUndefined();
	});

	test("a drop is refused by a finished card too: the link would be stranded either way", () => {
		// The drop question is about the edge, not the work, which is why the refusal reads
		// `dependentsOf` and not `openDependentsOf`.
		const board = indexOf([card("1"), held("5", "done", { dependsOn: ["1"] })]);
		expect(dependedOn("1", board)).toBe("#1 is waited on by #5; drop that card first.");
		expect(openDependentsOf("1", board)).toEqual([]);
	});
});

describe("openDependentsOf", () => {
	test("names what the card is holding up, and forgets what stopped waiting", () => {
		const board = indexOf([
			card("1"),
			card("5", { dependsOn: ["1"] }),
			held("3", "execute", { dependsOn: ["1", "5"] }),
			held("4", "done", { dependsOn: ["1"] }),
		]);
		// Open, in id order: #3 and #5, not the finished #4.
		expect(openDependentsOf("1", board).map((entry) => entry.id)).toEqual(["3", "5"]);
		expect(openDependentsOf("5", board).map((entry) => entry.id)).toEqual(["3"]);
		// A card nothing waits on, and a card whose only dependents are finished, read alike.
		expect(openDependentsOf("3", board)).toEqual([]);
	});
});

describe("dependentIndexOf", () => {
	// The whole-board answer the page reads instead of one scan per card: it must say what
	// the one-card question says, or the page and the refusal would disagree.
	const cards = [
		card("1"),
		card("5", { dependsOn: ["1"] }),
		held("3", "execute", { dependsOn: ["1", "5"] }),
		held("4", "done", { dependsOn: ["1"] }),
	];

	test("builds every bucket in the id order the one-card scan prints", () => {
		const index = dependentIndexOf(cards);
		expect(dependentsIn(index, "1").map((entry) => entry.id)).toEqual(["3", "4", "5"]);
		expect(dependentsIn(index, "5").map((entry) => entry.id)).toEqual(["3"]);
		// An id nothing waits on is absent rather than an empty bucket.
		expect(dependentsIn(index, "3")).toEqual([]);
	});

	test("drops a finished dependent where the open filter asks it to", () => {
		const index = dependentIndexOf(cards);
		expect(openDependentsIn(index, "1").map((entry) => entry.id)).toEqual(["3", "5"]);
		expect(openDependentsIn(index, "4")).toEqual([]);
	});

	test("names a card once for one edge, even when its file repeats the id", () => {
		const index = dependentIndexOf([card("5", { dependsOn: ["1", "1"] })]);
		expect(dependentsIn(index, "1").map((entry) => entry.id)).toEqual(["5"]);
	});
});

describe("wouldCycle", () => {
	test("refuses the direct loop", () => {
		const board = indexOf([card("2", { dependsOn: ["4"] }), card("4")]);
		expect(wouldCycle("4", ["2"], board)).toBe("#4 cannot wait on #2: that would make a loop.");
	});

	test("refuses a loop through a chain", () => {
		const board = indexOf([card("2", { dependsOn: ["3"] }), card("3", { dependsOn: ["4"] }), card("4")]);
		expect(wouldCycle("4", ["2"], board)).toBe("#4 cannot wait on #2: that would make a loop.");
	});

	test("allows a diamond, which is an order and not a loop", () => {
		const board = indexOf([card("1"), card("2", { dependsOn: ["1"] }), card("3", { dependsOn: ["1"] }), card("4")]);
		expect(wouldCycle("4", ["2", "3"], board)).toBeUndefined();
	});
});

describe("normalizeDepends", () => {
	test("keeps existing ids, deduplicated and canonical", () => {
		const board = indexOf([card("2"), card("3"), card("4")]);
		expect(normalizeDepends(["2", "#03", "2"], card("4"), board)).toEqual({ dependsOn: ["2", "3"] });
	});

	test("an empty list is legal: it removes every link", () => {
		expect(normalizeDepends([], card("4"), indexOf([card("4")]))).toEqual({ dependsOn: [] });
	});

	test("refuses what is not a list at all", () => {
		expect(normalizeDepends("2", card("4"), indexOf([card("4")]))).toEqual({
			error: "dependsOn must be a list of card ids.",
		});
	});

	test("refuses an entry that is not a card id", () => {
		const board = indexOf([card("4")]);
		expect(normalizeDepends(["two"], card("4"), board)).toEqual({ error: '"two" is not a card id.' });
	});

	test("refuses the card itself", () => {
		const board = indexOf([card("4")]);
		expect(normalizeDepends(["4"], card("4"), board)).toEqual({ error: "#4 cannot wait on itself." });
	});

	test("refuses a new link to an id the board does not hold", () => {
		const board = indexOf([card("4")]);
		expect(normalizeDepends(["7"], card("4"), board)).toEqual({ error: "#7 does not exist." });
	});

	test("keeps a link the card already carries when its card has left the board", () => {
		// `archive` moves a finished card's file, so an id can be off the board and still be
		// what this card says it waits for; the link is inert, and refusing it would make
		// `edit` unable to reproduce the record it was given.
		const board = indexOf([card("4", { dependsOn: ["7"] })]);
		expect(normalizeDepends(["7"], card("4", { dependsOn: ["7"] }), board)).toEqual({ dependsOn: ["7"] });
	});

	test("refuses more links than a card may carry", () => {
		const ids = Array.from({ length: MAX_DEPENDS + 1 }, (_, at) => String(at + 1));
		const board = indexOf([card("20"), ...ids.map((id) => card(id))]);
		expect(normalizeDepends(ids, card("20"), board)).toEqual({
			error: `at most ${MAX_DEPENDS} dependencies are allowed.`,
		});
	});
});
