/**
 * A card's ring: whose session is inside a turn, and what a frame is allowed to redraw.
 *
 * One claim, which only a browser can hold: the executing card's holder is a session inside a turn, so
 * that card wears the ring and no other card does — and a second frame leaves the card's own node in
 * place, because a turn starting is not the record moving. The page's answers are attributes: `marked`
 * writes `data-working` on the node the frame kept, and the words live in the row's description, where a
 * reader who never hovers reaches them.
 *
 * The predicate itself is `card/view-turn.test.ts`'s, without a browser: this file is the drawing.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "playwright-core";
import { makeClock } from "../../../../../test/helpers/clock.ts";
import { CORE, seedWorkingBoard } from "../../../../../test/helpers/board-fixture.ts";
import type { RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import {
	BOARD_CHROME as CHROME,
	BOARD_PAINT_MS as PAINT_MS,
	type BoardBrowser,
	drawn,
	openBoardBrowser,
} from "../../../../../test/helpers/board-browser.ts";

/** A fixed clock: the page prints ages, and a case that read the wall clock would drift. */
const clock = makeClock(1_760_000_000_000);

/** How long the boot and the teardown may take: a browser, and the temp board behind it. */
const HOOK_MS = 30_000;

/** How long before the read the working session's turn began, so the clause an age reads is a duration. */
const TURN_MS = 120_000;

/**
 * The bus's records: the executing card's holder inside a turn, a live session outside one, and a quiet
 * one carrying the stamp a crash leaves behind.
 */
const sessions = (now: number): RosterSession[] => [
	{ id: String(CORE.id), label: CORE.label, mode: "tui", lastSeen: now - 5_000, mail: 0, turnAt: now - TURN_MS },
	{ id: "s-idle", label: "billing-idle", mode: "tui", lastSeen: now - 10_000, mail: 0 },
	{
		id: "s-quiet",
		label: "billing-quiet",
		mode: "tui",
		lastSeen: now - 20 * 60_000,
		mail: 0,
		turnAt: now - 30 * 60_000,
	},
];

/** One card as this suite reads it: its lane, the mark, and the ornament inside it. */
interface Ring {
	lane: string | null;
	working: string | null;
	spin: boolean;
	/** Whether the kit's ring is on, which is the class the sheet draws rather than the row's attribute. */
	on: boolean;
	text: string;
}

let board: BoardBrowser;

describe.skipIf(CHROME === undefined)("a card's ring", () => {
	beforeAll(async () => {
		board = await openBoardBrowser({
			now: clock.now,
			seed: seedWorkingBoard,
			roster: sessions,
			display: { repo: "my-pi-agent", root: "/Users/someone/my-pi-agent", where: "~/.pi/agent/board/card-ring" },
		});
	}, HOOK_MS);

	afterAll(async () => {
		await board?.close();
	}, HOOK_MS);

	/** Every lane's cards, as the page drew them. */
	async function rings(page: Page): Promise<Ring[]> {
		return page.$$eval(".board-row", (nodes) =>
			Array.from(
				nodes as ArrayLike<{
					getAttribute(name: string): string | null;
					querySelector(
						s: string,
					): { textContent: string | null; classList: { contains(name: string): boolean } } | null;
				}>,
			).map((node) => {
				const spin = node.querySelector(".bf-spin");
				return {
					lane: node.getAttribute("data-lane"),
					working: node.getAttribute("data-working"),
					spin: spin !== null,
					// The ring itself is the kit's (`components/turn.ts`): the span is the component and the
					// class is its state, so the case fails if the adoption stops turning the real mark.
					on: spin?.classList.contains("bf-spin--on") === true,
					text: spin?.textContent ?? "",
				};
			}),
		);
	}

	test("turns on the card whose holder is inside a turn, and on nothing else", async () => {
		const page = await board.reuse();
		await page.waitForSelector(".board-row", { timeout: PAINT_MS });
		await drawn(page);
		const marks = await rings(page);
		// The fixture's executing card is held by the session inside a turn, and so is the plan card that
		// session claimed: one turn holding two cards turns both — the imprecision the card states, drawn
		// here so a reader of this file sees it rather than discovering it on the page.
		const turning = marks.filter((ring) => ring.working !== null);
		expect(turning.map((ring) => ring.lane).sort()).toEqual(["execute", "plan"]);
		// The ornament is a mark, never a word: the sentence is the row's description below. And the
		// mark is the kit's ring, on — the class the sheet animates, not a page rule of this page's.
		expect(turning.every((ring) => ring.spin && ring.on && ring.text === "")).toBe(true);
		// Nothing in the pool draws one at all, and no card is inked without a turn.
		expect(marks.filter((ring) => ring.lane === "backlog").every((ring) => !ring.spin)).toBe(true);
		expect(marks.filter((ring) => ring.working === null).every((ring) => !ring.on && ring.text === "")).toBe(true);
	});

	test("says who is working in the row's description, from the column's own words", async () => {
		const page = await board.reuse();
		await page.waitForSelector('[id^="card-working-"]', { timeout: PAINT_MS });
		await drawn(page);
		const clause = await page.$eval('[id^="card-working-"]', (node) => node.textContent ?? "");
		// The name the roster answers to, then the word the Agents column prints for the same row — with
		// the turn's own age, because that is the course the two surfaces share (#1357). The number reads as
		// years here, which is what every age on a fixture page is: the browser's clock against this clock.
		expect(clause).toMatch(/billing-core \u2014 working \d+[a-z]+( ago)?$/);
		// And the row reaches it: the description names the clause, so a keyboard reader hears it.
		const described = await page.$eval(".board-row[data-working]", (node) =>
			(node.querySelector("[aria-describedby]") ?? node).getAttribute("aria-describedby"),
		);
		const ids = (described ?? "").split(" ");
		const id = await page.$eval('[id^="card-working-"]', (node) => node.id);
		expect(ids).toContain(id);
	});
});
