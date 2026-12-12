/**
 * The listing's two bodies: the report a model reads, and the screen a person scans.
 *
 * One capability, because they are one decision: which cards exist is `read()`'s, and what this
 * suite holds is that the screen prints less than the report without printing anything the report
 * would not. Every case reads the drawn text rather than a field, because the text is what both
 * doors hand over — the tool as `content`, the command as a `notify`.
 */

import { describe, expect, test } from "bun:test";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { boardCard } from "../../../../../test/helpers/fixtures/board-cards.ts";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { type ListingNotes, formatBoard, formatBoardScreen, SCREEN_ROWS } from "./row.ts";

/** A listing's notes: nothing hidden, nothing set aside, nothing refused. */
const NOTES: ListingNotes = { hiddenDone: 0, archived: 0, skipped: [] };

/** The rows of a body, which is the list every claim about height is made over. */
function rows(body: string): string[] {
	return body.split("\n");
}

/** One card in a lane, held by `api-core`, with no contract — so its row says what it owes. */
function card(id: string, lane: Card["lane"], overrides: Partial<Card> = {}): Card {
	return boardCard(id, { lane, owner: { label: "api-core", id: "s-peer" }, ...overrides });
}

describe("one heading per lane", () => {
	test("draws the lanes in the order the page, the rollup and the transcript read them", () => {
		const shown = [card("1", "plan"), card("2", "backlog"), card("3", "execute"), card("4", "backlog")];
		const lines = rows(formatBoardScreen(shown, NOTES));
		expect(lines.filter((line) => !line.startsWith("  "))).toEqual(["Backlog · 2", "Plan · 1", "Execute · 1"]);
	});

	test("leaves `done` out, because a finished card is history the report counts", () => {
		const shown = [card("1", "backlog"), card("2", "done"), card("3", "done")];
		const body = formatBoardScreen(shown, NOTES);
		expect(body).not.toContain("Done");
		expect(body).toContain("Backlog · 1");
	});

	test("heads an empty lane with nothing rather than a count of zero", () => {
		const body = formatBoardScreen([card("1", "execute")], NOTES);
		expect(body).not.toContain("Backlog");
		expect(body).not.toContain("Plan");
		expect(body).not.toContain("Blocked");
	});
});

describe("one row per card", () => {
	test("names the id, the holder, what it owes, and then the title", () => {
		const owed = card("4", "plan", { title: "Billing webhook accepts orders" });
		expect(formatBoardScreen([owed], NOTES).split("\n")[1]).toBe(
			"  #4 api-core · no contract · Billing webhook accepts orders",
		);
	});

	test("clips the title rather than wrapping it, so a row is a row", () => {
		const long = card("4", "execute", { title: "Retry branches merge cleanly into main ".repeat(4) });
		const line = formatBoardScreen([long], NOTES).split("\n")[1] ?? "";
		expect(visibleWidth(line)).toBeLessThanOrEqual(78);
		// The clip ends in `…` and re-asserts the terminal's reset after it, so the mark is read off the
		// stripped row rather than the drawn one.
		expect(stripTerminalSequences(line).endsWith("…")).toBe(true);
		// One source line is one row: a wrapped title would start at column 0 and read as a card.
		expect(line).not.toContain("\n");
	});

	test("collapses a title that carries a newline, because this body reaches a terminal", () => {
		const messy = card("7", "backlog", { title: "first line\nsecond line" });
		const body = formatBoardScreen([messy], NOTES);
		expect(body).toContain("first line second line");
		expect(rows(body).some((line) => line === "second line")).toBe(false);
	});

	test("says a park in a clause, beside the lane that already says it is parked", () => {
		const parked = card("9", "blocked", {
			waiting: { why: "waiting on the API owner", by: "billing-core", at: 1 },
		});
		expect(formatBoardScreen([parked], NOTES)).toContain("blocked: waiting on the API owner");
	});
});

describe("one fold", () => {
	test("keeps the whole body inside the budget and says where the rest is drawn", () => {
		const shown = Array.from({ length: 40 }, (_, index) => card(String(index + 1), "backlog"));
		const lines = rows(formatBoardScreen(shown, NOTES));
		expect(lines.length).toBe(SCREEN_ROWS);
		expect(lines.at(-1)).toBe("… 30 cards more — /board open draws the whole board");
	});

	test("keeps every row inside a notify's width, at every lane mix", () => {
		const shown = [
			card("1", "backlog"),
			card("2", "plan", { title: "x".repeat(200) }),
			card("3", "execute"),
			card("4", "blocked", { waiting: { why: "y".repeat(200), by: "api-core", at: 1 } }),
		];
		for (const line of rows(formatBoardScreen(shown, NOTES)).slice(0, -1)) {
			expect(visibleWidth(line)).toBeLessThanOrEqual(78);
		}
	});

	test("draws a board that fits without a fold line at all", () => {
		const shown = [card("1", "backlog"), card("2", "execute")];
		expect(formatBoardScreen(shown, NOTES)).not.toContain("more — /board open");
	});
});

describe("the footnotes a person can act on", () => {
	test("names this door's remedy rather than a tool field", () => {
		const body = formatBoardScreen([card("1", "backlog")], { hiddenDone: 9, archived: 3, skipped: [] });
		expect(body).toContain("9 done cards hidden — /board open draws them too.");
		expect(body).toContain("3 cards set aside in the archive — /board open reads it.");
	});

	test("keeps the four empty-board sentences the report already words", () => {
		expect(formatBoardScreen([], NOTES)).toBe("The board is empty.");
		expect(formatBoardScreen([], { hiddenDone: 2, archived: 0, skipped: [] })).toStartWith("No open cards.");
		expect(formatBoardScreen([], { ...NOTES, narrowed: true })).toBe("No cards match.");
		// The sentence and its footnote: a narrowed read that hid finished cards says so, the way the
		// report does, because both bodies account for every omission.
		expect(formatBoardScreen([], { hiddenDone: 2, archived: 0, skipped: [], narrowed: true })).toStartWith(
			"No open cards match.",
		);
	});
});

describe("the report is the model's, and stays exactly what it was", () => {
	test("still prints one line per card with its lane, its title and its holder", () => {
		const shown = [card("4", "plan", { title: "Billing webhook accepts orders" })];
		expect(formatBoard([shown[0] as Card], NOTES)).toBe(
			"#4 plan · Billing webhook accepts orders · api-core · no contract",
		);
	});

	test("still speaks a tool field, because the model is the reader", () => {
		expect(formatBoard([card("1", "backlog")], { hiddenDone: 2, archived: 0, skipped: [] })).toContain(
			'pass lane: "done" to read them',
		);
	});
});
