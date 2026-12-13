/**
 * The window's address: which tab a link opens on, and how much of the window the Mails tab takes.
 *
 * Both questions are ones no assertion over the served document can answer, which is how they were
 * lost: `transport/router.test.ts` proves the server reads `?view=`, `page.test.ts` proves the markup
 * it renders, and neither can see the client — so a `start()` still written for the tabs the round
 * had before #1607 went on opening the wrong page on every link while both suites stayed green.
 *
 * The cases therefore open the page *through the address a peer would send*, never by clicking the
 * strip first: a click keeps working when the address does not, and the address is the half that broke.
 * The three addresses the window answered to before #1689 are part of the same contract — each still
 * opens the page it named, and the client writes the tab's own name back into the address.
 *
 * The width case is arithmetic the stylesheet cannot be read for — a column left in a grid track it
 * no longer owns is measured in pixels, not read from a rule — so it measures the drawn boxes instead.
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
import { renderBoardPage } from "./page.ts";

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

describe("the keys sheet", () => {
	test("groups its keys by the surface they act on, and names the roster's door", () => {
		// The page's keys have three scopes, and a flat list read as one: a reader scanning for a key needs
		// to know where it acts before what it does (#1712).
		const page = renderBoardPage({ view: "mails", repo: "my-pi-agent", root: "/r", where: "~/.pi/agent/repos/x/team" });
		expect((page.match(/class="board-keys__group"/g) ?? []).length).toBe(3);
		expect(page).toContain(">works</h3>");
		expect(page).toContain(">mails</h3>");
		expect(page).toContain(">anywhere</h3>");
		// Two keys of one row are alternatives, and the sheet draws the word between them.
		expect(page).toContain(
			'<dt><kbd class="bf-kbd">j</kbd> <span class="board-keys__or">/</span> <kbd class="bf-kbd">k</kbd></dt>',
		);
		// w is the roster sheet's door, and the sheet says so rather than leaving the chrome to teach it.
		expect(page).toContain('<dt><kbd class="bf-kbd">w</kbd></dt><dd>Who is here: the roster sheet</dd>');
		// `/` is the page's one filter and both surfaces wear it, so its row names the group it acts in:
		// the works group opens with the walk, and the filter is under `anywhere` (#1716).
		const works = page.slice(page.indexOf(">works</h3>"), page.indexOf(">mails</h3>"));
		const anywhere = page.slice(page.indexOf(">anywhere</h3>"));
		expect(works).not.toContain('<kbd class="bf-kbd">/</kbd>');
		expect(anywhere).toContain('<kbd class="bf-kbd">Ctrl/Cmd+K</kbd>');
	});
});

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

	test("opens the Mails tab a ?view=mail link names, and writes the tab's own name back", async () => {
		const page = await board.tab(`${board.url}&view=mail`);
		// The panel, the strip and the document: the three places a tab is written down. A client that
		// reset the view would leave the address saying one thing and all three saying the works.
		expect(await hidden(page, "#board-view-panel-mails")).toBe(false);
		expect(await hidden(page, "#board-view-panel-works")).toBe(true);
		expect(await selected(page, "board-view-mails")).toBe("true");
		// `mail` was the tab's address before #1689; the tab it names is `mails`, and the client says so
		// in the address a reader copies rather than leaving the old word for the next link to send.
		expect(addressed(page)).toBe("mails");
	});

	test("opens the works with the roster sheet over it for a ?view=roster link", async () => {
		// The alias's page, not the alias's tab: the members were a tab and are a sheet now, so the link
		// that named them opens the works and the sheet that holds them — the page the link asked for.
		const page = await board.tab(`${board.url}&view=roster`);
		expect(await hidden(page, "#board-view-panel-works")).toBe(false);
		expect(await hidden(page, "#board-view-panel-mails")).toBe(true);
		expect(await selected(page, "board-view-works")).toBe("true");
		expect(addressed(page)).toBe("works");
		await page.waitForSelector("#board-roster-sheet:not([hidden]) #board-fleet .board-agent", { timeout: PAINT_MS });
		// The sheet's count and the line that opens it are one fact: this seeded board holds cards but has
		// nobody on the bus, so the line says so and the sheet prints no count beside its title.
		expect((await page.textContent("#board-presence"))?.trim()).toBe("nobody here");
		expect((await page.textContent("#board-roster-count"))?.trim()).toBe("");
	});

	test("opens the works a ?view=cards link named, and rewrites the address to the tab's own name", async () => {
		// `cards` was always the works under a lane-shaped name, so the link still lands where it did and
		// the address is the one the strip now states.
		const page = await board.tab(`${board.url}&view=cards`);
		expect(await hidden(page, "#board-view-panel-works")).toBe(false);
		expect(await hidden(page, "#board-view-panel-mails")).toBe(true);
		expect(await selected(page, "board-view-works")).toBe("true");
		expect(addressed(page)).toBe("works");
	});

	test("answers an address naming no tab with the works", async () => {
		// The server's own normalisation, seen from the client: anything that is not a tab is the works,
		// and the page must agree with the document it was served rather than inventing a third state.
		const page = await board.tab(`${board.url}&view=elsewhere`);
		expect(await hidden(page, "#board-view-panel-works")).toBe(false);
		expect(await hidden(page, "#board-view-panel-mails")).toBe(true);
		expect(await selected(page, "board-view-works")).toBe("true");
		expect(addressed(page)).toBe("works");
	});

	test("writes the tab a reader switches to into the address, so the link they copy opens it", async () => {
		// The other direction of the same contract, and the reason a stale address is not cosmetic: a
		// reader who switches to Mails and sends the address is sending the tab they are looking at.
		const page = await board.reuse();
		// A bare address is written down as the tab it opened, which is the same rule from the other side:
		// the page always says which of its two tabs a reader is looking at.
		expect(addressed(page)).toBe("works");
		await page.click("#board-view-mails");
		await page.waitForSelector("#board-view-panel-mails:not([hidden])", { timeout: PAINT_MS });
		expect(addressed(page)).toBe("mails");
	});

	test("draws the Mails desk as three columns, from its own edge", async () => {
		// The desk is the tab's whole body: left in a track of a three-column grid it stopped 20rem short of
		// the window's edge with a blank band beside it. It states its own tracks now — the cards the mail is
		// about, the mail that names them, and the message — and the first column opens where the desk does.
		const page = await board.reuse();
		await page.click("#board-view-mails");
		await page.waitForSelector("#board-view-panel-mails:not([hidden]) #board-desk-list .bf-section__cap", {
			timeout: PAINT_MS,
		});
		const box = await page.evaluate(() => {
			const document = (globalThis as unknown as { document: Doc }).document;
			const of = (selector: string): { left: number; right: number; width: number } => {
				const node = document.querySelector(selector) as unknown as {
					getBoundingClientRect(): { left: number; right: number; width: number };
				} | null;
				if (node === null) throw new Error(`no ${selector} to measure`);
				const rect = node.getBoundingClientRect();
				return { left: rect.left, right: rect.right, width: rect.width };
			};
			return {
				desk: of("#board-desk"),
				cards: of("#board-desk-cards"),
				list: of("#board-desk-list"),
				read: of("#board-desk-read"),
			};
		});
		// The cards column opens at the desk's own edge, the list follows it, and the message takes the rest.
		expect(Math.abs(box.cards.left - box.desk.left)).toBeLessThan(1);
		expect(box.cards.right).toBeLessThanOrEqual(box.list.left + 1);
		expect(box.list.right).toBeLessThanOrEqual(box.read.left + 1);
		expect(box.read.right).toBeLessThanOrEqual(box.desk.right + 1);
		expect(box.read.width).toBeGreaterThan(box.list.width);
		// The card filter is the page's one filter, and the desk's cards narrow from it: the control is drawn
		// on the mails tab too, which is where a reader filtering the desk has to reach for it (#1716).
		expect(await page.isVisible("#board-quick-open")).toBe(true);
	});
});
