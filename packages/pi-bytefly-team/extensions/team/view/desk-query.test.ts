/**
 * The desk's cards column, over a real bus: one row per card the mail names, narrowed by the page's
 * one filter.
 *
 * The claim this suite exists for is the column's honesty condition: the number printed on a card row
 * is the messages the mails column will draw under it, because a filter that says three and shows five
 * is a filter a reader stops believing. Both are computed by one function, so what is checked here is
 * that the page uses it — one group per card, the list drawn from those groups, and the same set
 * counted.
 *
 * The other half is that one filter. `/` opens the chrome's `filter cards` on this tab as well as on
 * the works, and the query is what narrows the desk: a card the query does not name is not a row, the
 * mail sections under it go with it, and the message's chain is read from what is drawn. The session
 * scope this column used to carry is gone (#1716), so a card row is the only narrowing and the
 * address's `who` is a word the page no longer reads.
 *
 * The pane's own geometry — the three heads on one line, the scroll, the rail at 2K — is
 * `desk-pane.test.ts`, on the same bus.
 *
 * Nothing here registers `session-bus`: the records and inboxes are files its peers wrote, which is the
 * state a repository is in with the extension switched off.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright-core";
import { makeClock } from "../../../../../test/helpers/clock.ts";
import { CORE, LEAD, seedWorkingBoard } from "../../../../../test/helpers/board-fixture.ts";
import { filedBy, landMessage, writeBusRecord } from "../../../../../test/helpers/bus.ts";
import {
	BOARD_CHROME as CHROME,
	BOARD_PAINT_MS as PAINT_MS,
	type BoardBrowser,
	openBoardBrowser,
} from "../../../../../test/helpers/board-browser.ts";
import type { BusMessage } from "@gavin-hu/pi-bytefly/lib/record/session/mail.ts";

/** A fixed clock: the list is ordered by arrival, and a wall clock would reorder it under the case. */
const clock = makeClock(1_760_000_000_000);

/** How long a case that boots a page over a real bus may take. */
const CASE_MS = 30_000;

/** The id a session is filed under on the bus; `Actor.id` is optional only for the person. */
const idOf = (actor: { id?: string; label: string }): string => actor.id ?? actor.label;

/** One message as this suite files it: from the lead, a minute old, and overridable field by field. */
const filed = (fields: Parameters<typeof filedBy>[2]): BusMessage => filedBy(LEAD, clock.now() - 60_000, fields);

/** One node's own text, as a drawn row or count reads it. */
interface Drawn {
	getAttribute(name: string): string | null;
	querySelector(selector: string): { textContent: string | null } | null;
	textContent: string | null;
}

/** Every card row the column draws, in its order: the key it selects and the count it prints. */
async function cardRows(page: Page): Promise<{ key: string; count: number; pressed: boolean }[]> {
	return page.$$eval("#board-desk-cards .board-desk__card-row", (nodes) =>
		Array.from(nodes as ArrayLike<Drawn>, (node) => ({
			key: node.getAttribute("data-card") ?? "",
			count: Number(node.querySelector(".board-desk__card-count")?.textContent ?? "-1"),
			pressed: node.getAttribute("aria-pressed") === "true",
		})),
	);
}

/** The caption's own count: one number, or `n/m` under a filter. */
async function headPill(page: Page): Promise<string> {
	return (await page.textContent("#board-desk-cards .bf-section__cap .bf-section__count")) ?? "";
}

/** The ids of the rows the list drew, in the order it drew them. */
async function rowIds(page: Page): Promise<string[]> {
	return page.$$eval("#board-desk-list .board-mail", (nodes) =>
		Array.from(nodes as ArrayLike<Drawn>, (node) => node.getAttribute("data-mail") ?? ""),
	);
}

/** The keys of the mail sections the list drew: the cards it is asking to be read by. */
async function sectionKeys(page: Page): Promise<string[]> {
	return page.$$eval("#board-desk-list .board-mail__group", (nodes) =>
		Array.from(nodes as ArrayLike<Drawn>, (node) => node.getAttribute("data-card") ?? ""),
	);
}

/** One class's own boxes inside a row: how many the row draws, and what it says. */
async function inside(page: Page, selector: string): Promise<string[]> {
	return page.$$eval(`${selector}`, (nodes) =>
		Array.from(nodes as ArrayLike<Drawn>, (node) => (node.textContent ?? "").trim()),
	);
}

/**
 * Narrow the desk from the chrome's filter, the way a reader does: the key the page advertises, the
 * query, then Esc — which closes the palette and leaves the query in force, exactly as on the works.
 */
async function filterDesk(page: Page, text: string): Promise<void> {
	await page.keyboard.press("/");
	await page.waitForSelector("#board-filter-dialog:not([hidden])", { timeout: PAINT_MS });
	// The input event applies the query and repaints the desk behind the palette in the same tick.
	await page.fill("#board-filter", text);
	await page.keyboard.press("Escape");
	await page.waitForSelector("#board-filter-dialog", { state: "hidden", timeout: PAINT_MS });
}

/** The mails tab, with its first frame drawn. */
async function desk(page: Page): Promise<Page> {
	await page.click("#board-view-mails");
	await page.waitForSelector("#board-view-panel-mails:not([hidden]) #board-desk-cards .board-desk__card-row", {
		timeout: PAINT_MS,
	});
	return page;
}

let board: BoardBrowser;
let bus = "";

describe.skipIf(CHROME === undefined)("the desk's cards column, over a real bus", () => {
	beforeAll(async () => {
		bus = mkdtempSync(join(tmpdir(), "pi-board-desk-query-"));
		const now = clock.now();
		for (const session of [LEAD, CORE]) {
			writeBusRecord(bus, { id: idOf(session), label: session.label, lastSeen: now });
		}
		// One broadcast, one handoff with no card, and an ask about a card the fixture seeds: the three
		// shapes the facts block knows how to place.
		for (const session of [LEAD, CORE]) {
			await landMessage(
				bus,
				filed({ id: "m-bcast", to: idOf(session), toLabel: session.label, kind: "event", text: "the gateway is back" }),
				now - 60_000,
			);
		}
		await landMessage(bus, filed({ id: "m-hand", to: idOf(CORE), toLabel: CORE.label, kind: "handoff" }), now - 30_000);
		await landMessage(
			bus,
			filed({
				id: "m-about",
				to: idOf(CORE),
				toLabel: CORE.label,
				kind: "ask",
				key: "about",
				about: "#3",
				paths: ["src/billing"],
			}),
			now - 20_000,
		);
		// A second message about #3, so that card is a section rather than a row; and a reply to the ask
		// that names no card, which is the message a filter can hide and its chain must not fence.
		await landMessage(
			bus,
			filed({
				id: "m-about-3b",
				to: idOf(CORE),
				toLabel: CORE.label,
				kind: "event",
				about: "#3",
				text: "routes wired",
			}),
			now - 12_000,
		);
		await landMessage(
			bus,
			filed({ id: "m-answer", to: idOf(CORE), toLabel: CORE.label, replyTo: "m-about", text: "stored once" }),
			now - 8_000,
		);
		// Mail about three more cards, so the column has a set to narrow: cards the works board also
		// holds, and one it does not — mail outlives the card it names.
		await landMessage(bus, filed({ id: "m-about-1", to: idOf(CORE), toLabel: CORE.label, about: "#1" }), now - 50_000);
		await landMessage(
			bus,
			filed({ id: "m-about-4", to: idOf(CORE), toLabel: CORE.label, kind: "ask", key: "k4", about: "#4" }),
			now - 15_000,
		);
		await landMessage(bus, filed({ id: "m-about-5", to: idOf(CORE), toLabel: CORE.label, about: "#5" }), now - 45_000);
		await landMessage(bus, filed({ id: "m-lost", to: idOf(CORE), toLabel: CORE.label, about: "#77" }), now - 25_000);
		board = await openBoardBrowser({ now: clock.now, seed: seedWorkingBoard, bus });
	}, CASE_MS);

	afterAll(async () => {
		await board?.close();
		rmSync(bus, { recursive: true, force: true });
	}, CASE_MS);

	test(
		"draws a row per card the mail names, and narrows them from the chrome's filter",
		async () => {
			const page = await desk(await board.reuse());
			// The aggregate leads, then the cards newest first, and a card the board no longer holds
			// keeps its row — its mail is still mail.
			expect((await cardRows(page)).map((row) => row.key)).toEqual(["all", "3", "4", "77", "5", "1", "none"]);
			expect(await headPill(page)).toBe("6");

			// The query the works board uses narrows this column too, and the caption says what it hid.
			await filterDesk(page, "webhook");
			expect((await cardRows(page)).map((row) => row.key)).toEqual(["all", "3"]);
			expect(await headPill(page)).toBe("1/6");
			expect(await rowIds(page)).toHaveLength(2);

			// A card the board no longer holds has no title to match, so its id is what a query names.
			await filterDesk(page, "#77");
			expect((await cardRows(page)).map((row) => row.key)).toEqual(["all", "77"]);
			expect(await inside(page, "#board-desk-cards .board-desk__card-facts")).toContain("the board no longer holds it");

			// Nothing matches: the column says so in the reader's own words rather than drawing no rows.
			await filterDesk(page, "zzzznomatch");
			expect(await headPill(page)).toBe("0/6");
			expect(await page.textContent("#board-desk-cards .board-team__empty")).toContain("zzzznomatch");
		},
		CASE_MS,
	);

	test(
		"draws no card the desk holds no mail for, whatever the query names",
		async () => {
			// "invoice" is two cards on the works board — #2 and #4 — and the desk holds mail for one of
			// them: a row for the other would promise a mail section that does not exist.
			const page = await desk(await board.reuse());
			await filterDesk(page, "invoice");
			expect((await cardRows(page)).map((row) => row.key)).toEqual(["all", "4"]);
			// One message is a row wearing its card's ref rather than a section with a head of its own.
			expect(await rowIds(page)).toEqual(["m-about-4"]);
			expect(await inside(page, "#board-desk-list .board-mail__card")).toEqual(["#4"]);
		},
		CASE_MS,
	);

	test(
		"prints on every card row the rows the list will draw under it",
		async () => {
			const page = await desk(await board.reuse());
			const rows = await cardRows(page);
			// The aggregate states the whole desk, and each card states its own share of the same list.
			expect(rows[0]?.key).toBe("all");
			expect(await rowIds(page)).toHaveLength(rows[0]?.count ?? -1);
			for (const row of rows.slice(1)) {
				await page.click(`#board-desk-cards .board-desk__card-row[data-card="${row.key}"]`);
				await page.waitForFunction(
					(wanted: string) =>
						(globalThis as unknown as { document: { querySelector(selector: string): Drawn | null } }).document
							.querySelector(`#board-desk-cards .board-desk__card-row[data-card="${wanted}"]`)
							?.getAttribute("aria-pressed") === "true",
					row.key,
					{ timeout: PAINT_MS },
				);
				expect(await rowIds(page), row.key).toHaveLength(row.count);
			}
		},
		CASE_MS,
	);

	test(
		"filters the mail sections with the cards, and reads the chain off what is drawn",
		async () => {
			// The cards and the sections under them are one set: a card the query hid cannot leave a
			// section behind, which is the question a reader asks when they type.
			const page = await desk(await board.reuse());
			await filterDesk(page, "webhook");
			expect(await sectionKeys(page)).toEqual(["3"]);
			expect(await rowIds(page)).toEqual(["m-about-3b", "m-about"]);
			// The ask's reply names no card, so the filter hides it — and the message's chain reads the
			// visible set, so the pane cannot fence a message the list is not drawing (#1713).
			await page.click('#board-desk-list [data-mail="m-about"]');
			await page.waitForSelector("#board-desk-read .board-mail__whole", { timeout: PAINT_MS });
			expect(await page.$$eval("#board-desk-read .board-mail__fence", (nodes) => nodes.length)).toBe(1);
			expect(await inside(page, "#board-desk-read .board-mail__fence-text")).toEqual(["routes wired"]);
		},
		CASE_MS,
	);

	test(
		"draws both ends of a row, because no filter states one for it",
		async () => {
			// The session filter used to drop the end it named; the query never names an end, so a row
			// says who sent it to whom however the desk is narrowed.
			const page = await desk(await board.reuse());
			const row = '#board-desk-list [data-mail="m-hand"]';
			expect(await inside(page, `${row} .board-mail__from`)).toEqual([LEAD.label]);
			expect(await inside(page, `${row} .board-mail__to`)).toEqual([CORE.label]);
			// And a query that hides the row takes it with it, rather than leaving one end behind.
			await filterDesk(page, "webhook");
			expect(await inside(page, `${row} .board-mail__from`)).toEqual([]);
		},
		CASE_MS,
	);

	test(
		"keeps the card in the address, and drops the session scope a link still carries",
		async () => {
			const page = await desk(await board.reuse());
			await page.click('#board-desk-cards .board-desk__card-row[data-card="3"]');
			await page.waitForFunction(
				() => (globalThis as unknown as { location: { search: string } }).location.search.includes("card=3"),
				undefined,
				{ timeout: PAINT_MS },
			);
			// The one writing in the address is the card and the message: `who` is a word this page no
			// longer reads, and it is deleted rather than copied on.
			await page.click('#board-desk-list [data-mail="m-about"]');
			await page.waitForFunction(
				() => (globalThis as unknown as { location: { search: string } }).location.search.includes("id="),
				undefined,
				{ timeout: PAINT_MS },
			);
			const address = new URL(page.url()).searchParams;
			expect(address.get("card")).toBe("3");
			expect(address.get("who")).toBe(null);
			// A reload lands on the same three panes: the card is the desk's own state.
			await page.reload();
			await desk(page);
			expect((await cardRows(page)).find((row) => row.pressed)?.key).toBe("3");
			// Leave the tab as the case found it: every card, and no card in the address. The next case
			// reloads the address this tab is on, so a card left pressed would open it narrowed.
			await page.click('#board-desk-cards .board-desk__card-row[data-card="all"]');
			await page.waitForFunction(
				() => (globalThis as unknown as { location: { search: string } }).location.search.includes("card=") === false,
				undefined,
				{ timeout: PAINT_MS },
			);
		},
		CASE_MS,
	);

	test(
		"ignores an old link's who, and opens the desk it names",
		async () => {
			// The session scope is gone, so a link from before it is not refused and not half-read: the
			// desk is whole, and the card the link also named is the one it opens on.
			const page = await board.reuse();
			const before = new URL(page.url());
			// The link a reader pastes carries only what the page still reads, and a stale one carries more.
			before.searchParams.delete("card");
			before.searchParams.delete("id");
			before.searchParams.set("who", idOf(CORE));
			before.searchParams.set("view", "mails");
			await page.goto(before.toString());
			await desk(page);
			const rows = await cardRows(page);
			expect(rows.map((row) => row.key)).toEqual(["all", "3", "4", "77", "5", "1", "none"]);
			expect(await rowIds(page)).toHaveLength(rows[0]?.count ?? -1);
		},
		CASE_MS,
	);
});
