/**
 * The window's address: which tab a link opens on, and how much of the window the Mails tab takes.
 *
 * Both questions are ones no assertion over the served document can answer, which is how they were
 * lost: `transport/router.test.ts` proves the server reads `?view=`, `page.test.ts` proves the markup
 * it renders, and neither can see the client — so a `start()` still written for the two tabs the round
 * had before #1607 went on opening Cards on every link while both suites stayed green.
 *
 * The cases therefore open the page *through the address a peer would send*, never by clicking the
 * strip first: a click keeps working when the address does not, and the address is the half that broke.
 *
 * The width case is arithmetic the stylesheet cannot be read for — the grid keeps its three tracks
 * whatever the renderer hides — so it measures the drawn boxes instead.
 *
 * It needs a browser; where the machine has none the suite skips, naming `PI_CHROME`.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "playwright-core";
import {
	BOARD_CHROME as CHROME,
	BOARD_PAINT_MS as PAINT_MS,
	type BoardBrowser,
	openBoardBrowser,
} from "../../../../../test/helpers/board-browser.ts";
import { type Doc, hidden } from "../../../../../test/helpers/board-dom.ts";
import { seedWorkingBoard } from "../../../../../test/helpers/board-fixture.ts";
import { makeClock } from "../../../../../test/helpers/clock.ts";

/** A fixed clock: the page prints ages, and a test that read the wall clock would drift. */
const clock = makeClock(1_760_000_000_000);

/** How long this suite's hooks may take: a boot, and a teardown that closes the browser. */
const HOOK_MS = 30_000;

/** The tab the document says is showing, as the strip states it. */
async function selected(page: Page, id: string): Promise<string | null> {
	return page.$eval(`#${id}`, (node) =>
		(node as unknown as { getAttribute(name: string): string | null }).getAttribute("aria-selected"),
	);
}

/** The `view` the address carries, which is what a reader copies and sends. */
function addressed(page: Page): string | null {
	return new URL(page.url()).searchParams.get("view");
}

/** One drawn box, in the page's own coordinates. */
interface Box {
	left: number;
	right: number;
	width: number;
}

/** The grid a tab shows and the last column standing in it, measured in one paint. */
async function widths(page: Page, panel: string, column: string): Promise<{ grid: Box; column: Box }> {
	return page.evaluate(
		([panel, name]) => {
			const document = (globalThis as unknown as { document: Doc }).document;
			const of = (selector: string): Box => {
				const node = document.querySelector(selector) as unknown as {
					getBoundingClientRect(): { left: number; right: number; width: number };
				} | null;
				if (node === null) throw new Error(`no ${selector} to measure`);
				const rect = node.getBoundingClientRect();
				return { left: rect.left, right: rect.right, width: rect.width };
			};
			return {
				grid: of(`${panel} .board-team__grid`),
				column: of(`${panel} .board-team__column[data-column="${name}"]`),
			};
		},
		[panel, column] as const,
	);
}

describe.skipIf(CHROME === undefined)("the window's address", () => {
	let board: BoardBrowser;

	beforeAll(async () => {
		board = await openBoardBrowser({
			now: clock.now,
			seed: seedWorkingBoard,
			display: { repo: "my-pi-agent", root: "/Users/someone/my-pi-agent", where: "~/.pi/agent/repos/abc123/team" },
		});
	}, HOOK_MS);

	afterAll(async () => {
		await board?.close();
	}, HOOK_MS);

	test("opens the Mails tab a ?view=mail link names, and leaves the address alone", async () => {
		const page = await board.tab(`${board.url}&view=mail`);
		// The panel, the strip and the document: the three places a tab is written down. A client that
		// reset the view would leave the address saying one thing and all three saying cards.
		expect(await hidden(page, "#board-view-panel-mail")).toBe(false);
		expect(await hidden(page, "#board-view-panel-cards")).toBe(true);
		expect(await selected(page, "board-view-mail")).toBe("true");
		expect(addressed(page)).toBe("mail");
	});

	test("opens the Members tab a ?view=roster link names", async () => {
		const page = await board.tab(`${board.url}&view=roster`);
		expect(await hidden(page, "#board-view-panel-roster")).toBe(false);
		expect(await hidden(page, "#board-view-panel-mail")).toBe(true);
		expect(await selected(page, "board-view-roster")).toBe("true");
		await page.waitForSelector("#board-view-panel-roster .board-agent", { timeout: PAINT_MS });
	});

	test("answers an address naming no tab with the cards", async () => {
		// The server's own normalisation, seen from the client: anything that is not a tab is the cards,
		// and the page must agree with the document it was served rather than inventing a fourth state.
		const page = await board.tab(`${board.url}&view=elsewhere`);
		expect(await hidden(page, "#board-view-panel-cards")).toBe(false);
		expect(await hidden(page, "#board-view-panel-mail")).toBe(true);
		expect(await selected(page, "board-view-cards")).toBe("true");
	});

	test("writes the tab a reader switches to into the address, so the link they copy opens it", async () => {
		// The other direction of the same contract, and the reason a stale address is not cosmetic: a
		// reader who switches to Mail and sends the address is sending the tab they are looking at.
		const page = await board.reuse();
		// A bare address is written down as the tab it opened, which is the same rule from the other side:
		// the page always says which of its three tabs a reader is looking at.
		expect(addressed(page)).toBe("cards");
		await page.click("#board-view-mail");
		await page.waitForSelector("#board-view-panel-mail:not([hidden])", { timeout: PAINT_MS });
		expect(addressed(page)).toBe("mail");
	});

	test("draws the Mails tab as wide as the window, not in the grid's first track", async () => {
		// The renderer hides the agents and the queue for this tab; the grid still states three tracks, so
		// a column left in the first of them is 18rem of mail with the rest of the window empty.
		const page = await board.reuse();
		await page.click("#board-view-mail");
		await page.waitForSelector('#board-view-panel-mail:not([hidden]) .board-team__column[data-column="activity"]', {
			timeout: PAINT_MS,
		});
		expect(await hidden(page, '#board-view-panel-mail .board-team__column[data-column="agents"]')).toBe(true);
		expect(await hidden(page, '#board-view-panel-mail .board-team__column[data-column="active"]')).toBe(true);
		const { grid, column } = await widths(page, "#board-view-panel-mail", "activity");
		// The one visible column ends where the grid ends, and takes most of it: the gap is the grid's own
		// and a single track has no gap to spend, so both facts are the same statement twice.
		expect(Math.abs(column.right - grid.right)).toBeLessThan(1);
		expect(column.width).toBeGreaterThan(grid.width * 0.75);
	});

	test("draws the Members tab to the window's edge, with no rail standing empty", async () => {
		// Two columns and a third track the tab hides: the queue stopped 20rem short of the window's edge
		// with a blank band beside it, which is the Mails tab's defect one column over (#1655).
		const page = await board.reuse();
		await page.click("#board-view-roster");
		await page.waitForSelector('#board-view-panel-roster:not([hidden]) .board-team__column[data-column="active"]', {
			timeout: PAINT_MS,
		});
		expect(await hidden(page, '#board-view-panel-roster .board-team__column[data-column="activity"]')).toBe(true);
		const { grid, column } = await widths(page, "#board-view-panel-roster", "active");
		expect(Math.abs(column.right - grid.right)).toBeLessThan(1);
	});
});
