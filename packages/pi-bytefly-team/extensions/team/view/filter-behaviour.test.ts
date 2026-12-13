/**
 * The filter as a quick open: the bar's prompt line, the palette it opens, and the one state the
 * two share.
 *
 * Split from `behaviour.test.ts`, which is at its line budget: what a query answers is its own
 * question. The page runs `MATCH_RANK_JS`, the spliced body of `matchRank` — so the case that a
 * number in a note finds its card is that the field reaches that body, not that the rule spells
 * itself a second time here — and the list a reader scrolls is ranked by the same body.
 *
 * It needs a browser; where the machine has none it skips, naming `PI_CHROME`.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "playwright-core";
import {
	BOARD_CHROME as CHROME,
	BOARD_PAINT_MS as PAINT_MS,
	type BoardBrowser,
	drawn,
	openBoardBrowser,
	typeFilter,
} from "../../../../../test/helpers/board-browser.ts";
import { type Doc, type ElementLike } from "../../../../../test/helpers/board-dom.ts";
import { seedWorkingBoard } from "../../../../../test/helpers/board-fixture.ts";
import { makeClock } from "../../../../../test/helpers/clock.ts";

/** A fixed clock: the page prints ages, and a test that read the wall clock would drift. */
const clock = makeClock(1_760_000_000_000);

/** The board the suite reads. */
let board: BoardBrowser;

/** The suite's one tab, its document reloaded for each case. */
const openPage = (): Promise<Page> => board.reuse();

/** Whether the palette is showing. */
function paletteOpen(page: Page): Promise<boolean> {
	return page.evaluate(
		() =>
			(
				globalThis as unknown as { document: { getElementById(id: string): { hidden: boolean } | null } }
			).document.getElementById("board-filter-dialog")?.hidden === false,
	);
}

/** The refs the list is offering, in the order it offers them. */
function listed(page: Page): Promise<string[]> {
	return page.$$eval("#board-filter-list .board-match .board-match__ref", (nodes) =>
		Array.from(nodes as ArrayLike<ElementLike>, (node) => node.textContent ?? ""),
	);
}

/** Open the quick open and type into it: the state a case about the list reads. */
async function filterTo(page: Page, text: string): Promise<void> {
	await page.click("#board-quick-open");
	await page.fill("#board-filter", text);
	await drawn(page);
}

/** How many rows one lane is drawing. */
async function rowCount(page: Page, lane: string, count: number): Promise<void> {
	await page.waitForFunction(
		(argument: { lane: string; count: number }) =>
			(globalThis as unknown as { document: Doc }).document.querySelectorAll(`#lane-${argument.lane} .board-row`)
				.length === argument.count,
		{ lane, count },
		{ timeout: PAINT_MS },
	);
}

/** The id of the field the page has the keyboard on. */
function focused(page: Page): Promise<string | undefined> {
	return page.evaluate(
		() =>
			(
				globalThis as unknown as { document: { activeElement: ElementLike | null } }
			).document.activeElement?.getAttribute("id") ?? undefined,
	);
}

/** The title the card dialog is showing. */
function opened(page: Page): Promise<string> {
	return page.evaluate(() => {
		const document = (globalThis as unknown as { document: Doc }).document;
		const dialog = document.getElementById("board-card-dialog");
		if (dialog === null || dialog.getAttribute("hidden") !== null) return "";
		return document.getElementById("card-dialog-title")?.textContent ?? "";
	});
}

describe.skipIf(CHROME === undefined)("the quick open", () => {
	beforeAll(async () => {
		board = await openBoardBrowser({
			now: clock.now,
			seed: seedWorkingBoard,
			display: { repo: "my-pi-agent", root: "/Users/someone/my-pi-agent", where: "~/.pi/agent/board/filter" },
		});
	}, 30_000);

	afterAll(async () => {
		await board?.close();
	}, 30_000);

	test("opens on the bar's prompt line", async () => {
		const page = await openPage();
		// The bar's prompt line is a sheet trigger, so it reports the sheet's state: `false` before the
		// click, `true` while the palette is up, and `false` again once Esc has closed it.
		expect(await page.getAttribute("#board-quick-open", "aria-expanded")).toBe("false");
		await page.click("#board-quick-open");
		await drawn(page);
		expect(await paletteOpen(page)).toBe(true);
		expect(await page.getAttribute("#board-quick-open", "aria-expanded")).toBe("true");
		// The field, not the panel: a palette that opens without the keyboard in it is one a
		// reader has to click into before typing.
		expect(await focused(page)).toBe("board-filter");
		await page.keyboard.press("Escape");
		expect(await paletteOpen(page)).toBe(false);
		expect(await page.getAttribute("#board-quick-open", "aria-expanded")).toBe("false");
	});

	test("opens on /, and on Ctrl/Cmd+K", async () => {
		const page = await openPage();
		for (const key of ["/", "Control+k"]) {
			await page.keyboard.press(key);
			await drawn(page);
			expect(await paletteOpen(page), key).toBe(true);
			expect(await focused(page), key).toBe("board-filter");
			await page.keyboard.press("Escape");
			expect(await paletteOpen(page), key).toBe(false);
		}
	});

	test("finds a card by the number a transcript line printed", async () => {
		const page = await openPage();
		// `#1` is the ref the row prints and a note quotes; no other field on that card spells it,
		// so a row here is the id being read and nothing else.
		await typeFilter(page, "#1");
		await rowCount(page, "backlog", 1);
		await rowCount(page, "execute", 0);
		const titles = await page.$$eval("#lane-backlog .bf-row__title", (nodes) =>
			Array.from(nodes as ArrayLike<ElementLike>, (node) => node.textContent ?? ""),
		);
		expect(titles).toEqual(["Export orders as CSV"]);
	});

	test("narrows the lanes behind it, and ranks the list by the field a reader meant", async () => {
		const page = await openPage();
		await filterTo(page, "invoice");
		// The board behind is the board the query chose: one card in each lane that holds one.
		await rowCount(page, "backlog", 1);
		await rowCount(page, "plan", 1);
		await rowCount(page, "execute", 0);
		// A title that opens with the query outranks one that merely holds it, which is the rank
		// the spliced body answers with rather than a second order invented for the list.
		expect(await listed(page)).toEqual(["#2", "#4"]);
		expect(await page.textContent("#board-filter-status")).toBe("2 matches");

		// Arrows walk the list and wrap, and the last row is where the keyboard says it is.
		await page.keyboard.press("ArrowDown");
		expect(await page.getAttribute("#board-match-1", "aria-selected")).toBe("true");
		await page.keyboard.press("ArrowDown");
		expect(await page.getAttribute("#board-match-0", "aria-selected")).toBe("true");
	});

	test("opens the card under the cursor, from a lane the narrow layout is hiding", async () => {
		const page = await openPage();
		await page.setViewportSize({ width: 860, height: 900 });
		await drawn(page);
		// One lane at a time below the picker's width, and the board opens on Backlog: the card
		// this query names is drawn nowhere until the reveal puts its lane in front of the reader.
		await filterTo(page, "webhook");
		expect(await listed(page)).toEqual(["#3"]);
		await page.keyboard.press("Enter");
		await drawn(page);
		expect(await opened(page)).toBe("Billing webhook accepts orders");
		expect(await page.$eval('#board-picker [data-value="execute"]', (node) => node.getAttribute("aria-pressed"))).toBe(
			"true",
		);
	});

	test("unfolds a finished lane to open the card it names", async () => {
		const page = await openPage();
		// Done is folded at its threshold, so its rows are in the document and drawn nowhere: the
		// dialog counts its position over what a reader sees, and this is what makes it count one.
		expect(await page.$eval("#lane-done", (node) => node.hidden)).toBe(true);
		await filterTo(page, "Shipped change 4");
		expect(await listed(page)).toEqual(["#9"]);
		await page.keyboard.press("Enter");
		await drawn(page);
		expect(await opened(page)).toBe("Shipped change 4");
		expect(await page.$eval("#lane-done", (node) => node.hidden)).toBe(false);
	});

	test("keeps the query when the palette closes, and clears it on the page's next Esc", async () => {
		const page = await openPage();
		await filterTo(page, "invoice");
		await page.keyboard.press("Escape");
		expect(await paletteOpen(page)).toBe(false);
		// The board behind is already narrowed and the bar says so, so a close is not an undo.
		await rowCount(page, "backlog", 1);
		expect(await page.inputValue("#board-filter")).toBe("invoice");
		expect(await page.textContent("#board-filter-label")).toBe("filter: invoice");
		// The next Esc is the page's own, and it is the clear the sheet has always named.
		await page.keyboard.press("Escape");
		await rowCount(page, "backlog", 2);
		expect(await page.inputValue("#board-filter")).toBe("");
		expect(await page.textContent("#board-filter-label")).toBe("filter cards");
	});

	test("clears from the × in the bar while the palette is shut", async () => {
		const page = await openPage();
		// The query outlives the palette, so the closed bar carries the only way back for a mouse.
		expect(await page.$eval("#board-filter-clear", (node) => node.hidden)).toBe(true);
		await typeFilter(page, "invoice");
		expect(await page.$eval("#board-filter-clear", (node) => node.hidden)).toBe(false);
		await page.click("#board-filter-clear");
		await rowCount(page, "backlog", 2);
		expect(await page.textContent("#board-filter-label")).toBe("filter cards");
		expect(await page.$eval("#board-filter-clear", (node) => node.hidden)).toBe(true);
	});

	test("says when a query matches nothing, and gives the way back", async () => {
		const page = await openPage();
		// The palette is shut with the query applied, which is the state the empty block is for: a
		// modal's own status line is the other half, for a reader still typing in it.
		await typeFilter(page, "zzzznomatch");
		await page.waitForFunction(
			() =>
				(globalThis as unknown as { document: Doc }).document
					.getElementById("board-no-cards")
					?.getAttribute("hidden") === null,
			undefined,
			{ timeout: PAINT_MS },
		);
		// One statement instead of five empty trays, naming the reader's own words.
		expect(await page.textContent("#board-no-cards-title")).toBe("No card matches \u201czzzznomatch\u201d");
		expect(await page.$eval("#board-lanes", (node) => node.hidden)).toBe(true);

		// The way back is one click, and it is also the way to keep typing: the palette reopens on
		// an empty field, so a reader who cleared to rethink is already where they type next.
		await page.click("#board-no-match-clear");
		await rowCount(page, "backlog", 2);
		expect(await page.inputValue("#board-filter")).toBe("");
		expect(await page.$eval("#board-lanes", (node) => node.hidden)).toBe(false);
		expect(await focused(page)).toBe("board-filter");
		expect(await paletteOpen(page)).toBe(true);
	});

	test("says what it found, and what it did not", async () => {
		const page = await openPage();
		await filterTo(page, "zzzznomatch");
		expect(await listed(page)).toEqual([]);
		expect(await page.textContent("#board-filter-status")).toBe("nothing matches \u201czzzznomatch\u201d");
		// An empty field is not an empty answer: it says what the palette needs and how much there is.
		await page.fill("#board-filter", "");
		await drawn(page);
		expect(await page.textContent("#board-filter-status")).toMatch(/^\d+ cards? \u2014 type to filter$/);
	});

	test("filters the desk from the mails tab too, because the filter is the page's own", async () => {
		// The desk's cards narrow from the same query the works' lanes do, so the control is drawn on both
		// tabs and `/` opens it wherever a reader is — the Works-only refusal retired with the session
		// scope (#1716).
		const page = await openPage();
		await page.click("#board-view-mails");
		await page.waitForSelector("#board-view-panel-mails:not([hidden])", { timeout: PAINT_MS });
		expect(await page.isVisible("#board-quick-open")).toBe(true);
		for (const key of ["/", "Control+k"]) {
			await page.keyboard.press(key);
			await drawn(page);
			expect(await paletteOpen(page), key).toBe(true);
			expect(await focused(page), key).toBe("board-filter");
			await page.keyboard.press("Escape");
			expect(await paletteOpen(page), key).toBe(false);
		}
		// The query is the desk's filter as well, and the cards column states the set it drew: this board
		// carries no mail, so the caption counts nothing whether or not a card matches.
		await filterTo(page, "invoice");
		expect(await page.textContent("#board-filter-label")).toBe("filter: invoice");
		await page.keyboard.press("Escape");
		expect(await page.textContent("#board-desk-cards .bf-section__count")).toBe("0");
	});
});
