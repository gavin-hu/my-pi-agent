/**
 * The board's quick open palette, driven the way a reader drives it in headless Chrome.
 *
 * Carries the retired browser suite
 * `packages/pi-bytefly-team/extensions/team/view/filter-behaviour.test.ts`: the bar's prompt line
 * opens the palette, `/` and Ctrl/Cmd+K open it, a query narrows the lanes and ranks the list, Enter
 * opens a card in a hidden or folded lane, Esc keeps the query and clears it on the next press, and
 * the same query filters the desk on the mails tab. Each case gets a fresh seeded board and session;
 * the browser is shared by the file.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "bun:test";
import { expect, type Browser } from "@playwright/test";
import { seedWorkingBoard } from "../../fixtures/board-fixture.ts";
import { type TeamBoardSession, openTeamBoard } from "../../fixtures/board.ts";
import { drawn } from "../../fixtures/dom.ts";
import { findChrome, launchChrome } from "../../fixtures/chrome.ts";
import { HOOK_TIMEOUT_MS } from "../../playwright.config.ts";

const chrome = findChrome();

/** A fixed clock: the page prints ages, and a test that read the wall clock would drift. */
const NOW = 1_760_000_000_000;
const clock = { now: () => NOW };

const WHERE = "~/.pi/agent/board/filter";
const ROOT = "/Users/someone/my-pi-agent";
const REPO = "my-pi-agent";

/** Open the quick open and type into it, leaving the palette up for the list a case reads. */
async function filterTo(board: TeamBoardSession["page"], text: string): Promise<void> {
	await board.quickOpen().click();
	await board.filterInput().fill(text);
}

describe.skipIf(chrome === undefined)("the quick open", () => {
	let browser: Browser;
	let session: TeamBoardSession;

	beforeAll(async () => {
		browser = await launchChrome(chrome ?? "");
	}, HOOK_TIMEOUT_MS);

	afterAll(async () => {
		await browser?.close();
	}, HOOK_TIMEOUT_MS);

	beforeEach(async () => {
		session = await openTeamBoard(browser, {
			now: clock.now,
			seed: seedWorkingBoard,
			display: { repo: REPO, root: ROOT, where: WHERE },
		});
	}, HOOK_TIMEOUT_MS);

	afterEach(async () => {
		await session?.close();
	}, HOOK_TIMEOUT_MS);

	test("opens on the bar's prompt line", async () => {
		const board = session.page;
		// The bar's prompt line is a sheet trigger, so it reports the sheet's state: `false` before the
		// click, `true` while the palette is up, and `false` again once Esc has closed it.
		await expect(board.quickOpen()).toHaveAttribute("aria-expanded", "false");
		await board.quickOpen().click();
		await expect(board.filterDialog()).toBeVisible();
		await expect(board.quickOpen()).toHaveAttribute("aria-expanded", "true");
		// The field, not the panel: a palette that opens without the keyboard in it is one a
		// reader has to click into before typing.
		await expect(board.filterInput()).toBeFocused();
		await board.page.keyboard.press("Escape");
		await expect(board.filterDialog()).toBeHidden();
		await expect(board.quickOpen()).toHaveAttribute("aria-expanded", "false");
	});

	test("opens on /, and on Ctrl/Cmd+K", async () => {
		const board = session.page;
		for (const key of ["/", "Control+k"]) {
			await board.page.keyboard.press(key);
			await expect(board.filterDialog(), key).toBeVisible();
			await expect(board.filterInput(), key).toBeFocused();
			await board.page.keyboard.press("Escape");
			await expect(board.filterDialog(), key).toBeHidden();
		}
	});

	test("finds a card by the number a transcript line printed", async () => {
		const board = session.page;
		// `#1` is the ref the row prints and a note quotes; no other field on that card spells it,
		// so a row here is the id being read and nothing else.
		await board.filter("#1");
		await expect(board.lane("backlog").locator(".bf-row")).toHaveCount(1);
		await expect(board.lane("execute").locator(".bf-row")).toHaveCount(0);
		await expect(board.lane("backlog").locator(".bf-row__title")).toHaveText(["Export orders as CSV"]);
	});

	test("narrows the lanes behind it, and ranks the list by the field a reader meant", async () => {
		const board = session.page;
		await filterTo(board, "invoice");
		// The board behind is the board the query chose: one card in each lane that holds one.
		await expect(board.lane("backlog").locator(".bf-row")).toHaveCount(1);
		await expect(board.lane("plan").locator(".bf-row")).toHaveCount(1);
		await expect(board.lane("execute").locator(".bf-row")).toHaveCount(0);
		// A title that opens with the query outranks one that merely holds it, which is the rank
		// the spliced body answers with rather than a second order invented for the list.
		await expect(board.page.locator("#board-filter-list .bf-option .bf-option__ref")).toHaveText(["#2", "#4"]);
		await expect(board.filterStatus()).toHaveText("2 matches");

		// Arrows walk the list and wrap, and the last row is where the keyboard says it is.
		await board.page.keyboard.press("ArrowDown");
		await expect(board.page.locator("#board-match-1")).toHaveAttribute("aria-selected", "true");
		await board.page.keyboard.press("ArrowDown");
		await expect(board.page.locator("#board-match-0")).toHaveAttribute("aria-selected", "true");
	});

	test("opens the card under the cursor, from a lane the narrow layout is hiding", async () => {
		const board = session.page;
		await board.page.setViewportSize({ width: 860, height: 900 });
		await drawn(board.page);
		// One lane at a time below the picker's width, and the board opens on Backlog: the card
		// this query names is drawn nowhere until the reveal puts its lane in front of the reader.
		await filterTo(board, "webhook");
		await expect(board.page.locator("#board-filter-list .bf-option .bf-option__ref")).toHaveText(["#3"]);
		await board.page.keyboard.press("Enter");
		await expect(board.dialog()).toBeVisible();
		await expect(board.dialogTitle()).toHaveText("Billing webhook accepts orders");
		await expect(board.pickerButton("execute")).toHaveAttribute("aria-pressed", "true");
	});

	test("unfolds a finished lane to open the card it names", async () => {
		const board = session.page;
		// Done is folded at its threshold, so its rows are in the document and drawn nowhere: the
		// dialog counts its position over what a reader sees, and this is what makes it count one.
		await expect(board.lane("done")).toBeHidden();
		await filterTo(board, "Shipped change 4");
		await expect(board.page.locator("#board-filter-list .bf-option .bf-option__ref")).toHaveText(["#9"]);
		await board.page.keyboard.press("Enter");
		await expect(board.dialog()).toBeVisible();
		await expect(board.dialogTitle()).toHaveText("Shipped change 4");
		await expect(board.lane("done")).toBeVisible();
	});

	test("keeps the query when the palette closes, and clears it on the page's next Esc", async () => {
		const board = session.page;
		await filterTo(board, "invoice");
		await board.page.keyboard.press("Escape");
		await expect(board.filterDialog()).toBeHidden();
		// The board behind is already narrowed and the bar says so, so a close is not an undo.
		await expect(board.lane("backlog").locator(".bf-row")).toHaveCount(1);
		await expect(board.filterInput()).toHaveValue("invoice");
		await expect(board.page.locator("#board-filter-label")).toHaveText("filter: invoice");
		// The next Esc is the page's own, and it is the clear the sheet has always named.
		await board.page.keyboard.press("Escape");
		await expect(board.lane("backlog").locator(".bf-row")).toHaveCount(2);
		await expect(board.filterInput()).toHaveValue("");
		await expect(board.page.locator("#board-filter-label")).toHaveText("filter cards");
	});

	test("clears from the × in the bar while the palette is shut", async () => {
		const board = session.page;
		// The query outlives the palette, so the closed bar carries the only way back for a mouse.
		await expect(board.filterClear()).toBeHidden();
		await board.filter("invoice");
		await expect(board.filterClear()).toBeVisible();
		await board.clearFilter();
		await expect(board.lane("backlog").locator(".bf-row")).toHaveCount(2);
		await expect(board.page.locator("#board-filter-label")).toHaveText("filter cards");
		await expect(board.filterClear()).toBeHidden();
	});

	test("says when a query matches nothing, and gives the way back", async () => {
		const board = session.page;
		// The palette is shut with the query applied, which is the state the empty block is for: a
		// modal's own status line is the other half, for a reader still typing in it.
		await board.filter("zzzznomatch");
		await expect(board.page.locator("#board-no-cards")).toBeVisible();
		// One statement instead of five empty trays, naming the reader's own words.
		await expect(board.page.locator("#board-no-cards-title")).toHaveText("No card matches \u201czzzznomatch\u201d");
		await expect(board.page.locator("#board-lanes")).toBeHidden();

		// The way back is one click, and it is also the way to keep typing: the palette reopens on
		// an empty field, so a reader who cleared to rethink is already where they type next.
		await board.page.locator("#board-no-match-clear").click();
		await expect(board.lane("backlog").locator(".bf-row")).toHaveCount(2);
		await expect(board.filterInput()).toHaveValue("");
		await expect(board.page.locator("#board-lanes")).toBeVisible();
		await expect(board.filterInput()).toBeFocused();
		await expect(board.filterDialog()).toBeVisible();
	});

	test("says what it found, and what it did not", async () => {
		const board = session.page;
		await filterTo(board, "zzzznomatch");
		await expect(board.page.locator("#board-filter-list .bf-option .bf-option__ref")).toHaveCount(0);
		await expect(board.filterStatus()).toHaveText("nothing matches \u201czzzznomatch\u201d");
		// An empty field is not an empty answer: it says what the palette needs and how much there is.
		await board.filterInput().fill("");
		await expect(board.filterStatus()).toHaveText(/^\d+ cards? \u2014 type to filter$/);
	});

	test("filters the desk from the mails tab too, because the filter is the page's own", async () => {
		// The desk's cards narrow from the same query the works' lanes do, so the control is drawn on both
		// tabs and `/` opens it wherever a reader is — the Works-only refusal retired with the session
		// scope (#1716).
		const board = session.page;
		await board.switchView("mails");
		await expect(board.viewPanel("mails")).toBeVisible();
		await expect(board.quickOpen()).toBeVisible();
		for (const key of ["/", "Control+k"]) {
			await board.page.keyboard.press(key);
			await expect(board.filterDialog(), key).toBeVisible();
			await expect(board.filterInput(), key).toBeFocused();
			await board.page.keyboard.press("Escape");
			await expect(board.filterDialog(), key).toBeHidden();
		}
		// The query is the desk's filter as well, and the list states the set it drew: this board carries no
		// mail, so the list says so whether or not a card matches.
		await filterTo(board, "invoice");
		await expect(board.page.locator("#board-filter-label")).toHaveText("filter: invoice");
		await board.page.keyboard.press("Escape");
		await expect(board.page.locator("#board-desk-list")).toContainText("no mail yet");
	});
});
