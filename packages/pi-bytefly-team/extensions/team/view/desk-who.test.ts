/**
 * The desk's three columns, over a real bus: the cards index, the mail that names them, and the
 * message it opened. The claim this suite exists for is the filter's honesty condition: the number
 * printed beside a session is the messages the mails column will draw under it, because a filter that
 * says three and shows five is a filter a reader stops believing. Both are computed by one function,
 * so what is checked here is that the page uses it — `filteredBy` for the options and the count, and
 * the same selection for the address.
 *
 * The other half is the three heads. They share one line at the width that draws three columns, so
 * their rules must land on one y: three heads that disagree by 8px read as a rendering fault rather
 * than as three columns, and no case that only counts rows would ever say so.
 *
 * The sessions are the filter over the mail now, so its list is opened before a row is read: a filter
 * is one control and one decision, not a column of rows that narrows what is beside it while unasked.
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
import { busMessage, landMessage, writeBusRecord } from "../../../../../test/helpers/bus.ts";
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

const PEER = { id: "s-peer", label: "billing-peer" } as const;

/** The id a session is filed under on the bus; `Actor.id` is optional only for the person. */
const idOf = (actor: { id?: string; label: string }): string => actor.id ?? actor.label;

/** One message as this suite files it: from the lead, stamped, and overridable field by field. */
const filed = (fields: Partial<BusMessage> & { id: string; to: string; toLabel: string }): BusMessage => ({
	...busMessage(fields.id, fields.to, fields.at ?? clock.now() - 60_000),
	from: idOf(LEAD),
	fromLabel: LEAD.label,
	...fields,
});

/** One node's own text, as a drawn row or count reads it. */
interface Drawn {
	getAttribute(name: string): string | null;
	querySelector(selector: string): { textContent: string | null } | null;
	textContent: string | null;
}

/** Every option of the session filter, in the order it draws them: what it selects and the number it prints. */
async function whoRows(page: Page): Promise<{ id: string; count: number; pressed: boolean }[]> {
	const open = await page.$("#board-desk-cards .board-desk__who-row");
	if (open === null) {
		await page.click("#board-desk-cards .board-desk__who-toggle");
		await page.waitForSelector("#board-desk-cards .board-desk__who-row", { timeout: PAINT_MS });
	}
	return page.$$eval("#board-desk-cards .board-desk__who-row[data-value]", (nodes) =>
		Array.from(nodes as ArrayLike<Drawn>, (node) => ({
			id: node.getAttribute("data-value") ?? "",
			count: Number(node.querySelector(".board-desk__who-count")?.textContent ?? "-1"),
			pressed: node.getAttribute("aria-pressed") === "true",
		})),
	);
}

/** The ids of the rows the list drew, newest first. */
async function rowIds(page: Page): Promise<string[]> {
	return page.$$eval("#board-desk-list .board-mail", (nodes) =>
		Array.from(nodes as ArrayLike<Drawn>, (node) => node.getAttribute("data-mail") ?? ""),
	);
}

/** One class's own boxes inside a row: how many the row draws, and what it says. */
async function inside(page: Page, selector: string): Promise<string[]> {
	return page.$$eval(`${selector}`, (nodes) =>
		Array.from(nodes as ArrayLike<Drawn>, (node) => (node.textContent ?? "").trim()),
	);
}

/** Press one session in the filter and wait for the column to say it is the scope in force. */
async function narrow(page: Page, id: string): Promise<void> {
	const open = await page.$("#board-desk-cards .board-desk__who-row");
	if (open === null) {
		await page.click("#board-desk-cards .board-desk__who-toggle");
		await page.waitForSelector("#board-desk-cards .board-desk__who-row", { timeout: PAINT_MS });
	}
	await page.click(`#board-desk-cards .board-desk__who-row[data-value="${id}"]`);
	await page.waitForFunction(
		(wanted: string) =>
			(globalThis as unknown as { document: { querySelector(selector: string): Drawn | null } }).document
				.querySelector("#board-desk-cards .board-desk__who-toggle")
				?.getAttribute("data-scope") === wanted,
		id,
		{ timeout: PAINT_MS },
	);
}

/** The mails tab, with its first frame drawn. */
async function desk(page: Page): Promise<Page> {
	await page.click("#board-view-mails");
	await page.waitForSelector("#board-view-panel-mails:not([hidden]) #board-desk-list .bf-section__cap", {
		timeout: PAINT_MS,
	});
	return page;
}

let board: BoardBrowser;
let bus = "";

describe.skipIf(CHROME === undefined)("the desk's cards column, over a real bus", () => {
	beforeAll(async () => {
		bus = mkdtempSync(join(tmpdir(), "pi-board-desk-who-"));
		const now = clock.now();
		for (const session of [LEAD, CORE, PEER]) {
			writeBusRecord(bus, { id: idOf(session), label: session.label, lastSeen: now });
		}
		// One broadcast to all three, one handoff to one session, and one message about a card the
		// fixture seeds — the three shapes the facts block knows how to place.
		for (const session of [LEAD, CORE, PEER]) {
			await landMessage(
				bus,
				filed({
					id: "m-bcast",
					to: idOf(session),
					toLabel: session.label,
					kind: "event",
					text: "the gateway is back",
				}),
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
		// Enough mail that the list is taller than the pane it scrolls in, so a walk down it can leave
		// the selected row out of sight — which is the case the one scroll per selection exists for.
		for (let index = 0; index < 24; index += 1) {
			await landMessage(
				bus,
				filed({
					id: `m-fill-${String(index).padStart(2, "0")}`,
					to: idOf(CORE),
					toLabel: CORE.label,
					text: "the gateway dropped three connections in a row and the retry loop kept the queue full",
					at: now - 90_000 - index * 1_000,
				}),
				now - 90_000 - index * 1_000,
			);
		}
		board = await openBoardBrowser({ now: clock.now, seed: seedWorkingBoard, bus });
	}, CASE_MS);

	afterAll(async () => {
		await board?.close();
		rmSync(bus, { recursive: true, force: true });
	}, CASE_MS);

	test(
		"prints on every who row the rows the list will draw under it",
		async () => {
			const page = await desk(await board.reuse());
			const rows = await whoRows(page);
			// `everyone` leads and states the whole desk; a session's is its own share of the same list.
			expect(rows[0]?.id).toBe("all");
			expect(rows.length).toBeGreaterThan(3);
			for (const row of rows) {
				await narrow(page, row.id);
				expect(await rowIds(page), row.id).toHaveLength(row.count);
			}
			// And the number is not a copy of the caption: the one session the desk holds a single send for
			// says one, and the list beside it draws one.
			await narrow(page, "all");
			expect(await rowIds(page)).toHaveLength(rows[0]?.count ?? -1);
			expect(rows.find((row) => row.id === idOf(PEER))?.count).toBe(1);
		},
		CASE_MS,
	);

	test(
		"prints one end of a row while a session is the filter, and both under everyone",
		async () => {
			// The whole reason the who pane earns its width: a column of rows that all end in the same
			// name is a column of rows saying nothing.
			const page = await desk(await board.reuse());
			await narrow(page, "all");
			const row = '#board-desk-list [data-mail="m-hand"]';
			expect(await inside(page, `${row} .board-mail__from`)).toEqual([LEAD.label]);
			expect(await inside(page, `${row} .board-mail__to`)).toEqual([CORE.label]);
			// Filtered to the recipient, the row keeps who sent it and drops the end the filter states.
			await narrow(page, idOf(CORE));
			expect(await inside(page, `${row} .board-mail__from`)).toEqual([LEAD.label]);
			expect(await inside(page, `${row} .board-mail__to`)).toEqual([]);
		},
		CASE_MS,
	);

	test(
		"keeps the filter in the address, so a reload lands on the same three panes",
		async () => {
			const page = await desk(await board.reuse());
			await narrow(page, idOf(CORE));
			expect(new URL(page.url()).searchParams.get("who")).toBe(idOf(CORE));
			const before = await rowIds(page);
			await page.reload();
			await desk(page);
			expect(new URL(page.url()).searchParams.get("who")).toBe(idOf(CORE));
			expect(await page.getAttribute("#board-desk-cards .board-desk__who-toggle", "data-scope")).toBe(idOf(CORE));
			expect(await rowIds(page)).toEqual(before);
		},
		CASE_MS,
	);

	test(
		"scrolls the row j lands on into the list's own box",
		async () => {
			// A row a reader cannot see is a row the key did not walk to: the selection is the address,
			// so the mark moves either way, and only the scroll makes the page say so.
			const page = await desk(await board.reuse());
			// Twelve rows down a list longer than its pane: the walk is what puts the selection below the fold.
			for (let step = 0; step < 20; step += 1) await page.keyboard.press("j");
			const seen = await page.evaluate(() => {
				const document = (globalThis as unknown as { document: { querySelector(selector: string): Boxed | null } })
					.document;
				const list = document.querySelector("#board-desk-list");
				const row = document.querySelector('#board-desk-list [aria-selected="true"]');
				if (list === null || row === null) throw new Error("the desk drew no selected row to measure");
				const pane = list.getBoundingClientRect();
				const box = row.getBoundingClientRect();
				return { paneTop: pane.top, paneBottom: pane.bottom, top: box.top, bottom: box.bottom, scroll: list.scrollTop };
			});
			expect(seen.scroll).toBeGreaterThan(0);
			expect(seen.top).toBeGreaterThanOrEqual(seen.paneTop - 1);
			expect(seen.bottom).toBeLessThanOrEqual(seen.paneBottom + 1);
		},
		CASE_MS,
	);

	test(
		"puts the three heads on one line, at one height",
		async () => {
			const page = await desk(await board.reuse());
			await page.setViewportSize({ width: 1440, height: 900 });
			// A wait for the layout itself: the panes are a grid, so a head only lines up once the new width
			// has been laid out and the who pane is the column it draws at.
			await page.waitForFunction(
				() => {
					const document = (globalThis as unknown as { document: { querySelector(selector: string): Boxed | null } })
						.document;
					const cards = document.querySelector("#board-desk-cards");
					return cards !== null && Math.round(cards.getBoundingClientRect().width) >= 280;
				},
				undefined,
				{ timeout: PAINT_MS },
			);
			const heads = await page.evaluate(() => {
				const document = (globalThis as unknown as { document: { querySelector(selector: string): Boxed | null } })
					.document;
				const of = (selector: string): { top: number; bottom: number; height: number } => {
					const node = document.querySelector(selector);
					if (node === null) throw new Error(`no ${selector} to measure`);
					const rect = node.getBoundingClientRect();
					return { top: Math.round(rect.top), bottom: Math.round(rect.bottom), height: Math.round(rect.height) };
				};
				return {
					cards: of("#board-desk-cards .board-desk__cards-head"),
					list: of("#board-desk-list .bf-section__cap"),
					read: of("#board-desk-read .board-mail__head"),
				};
			});
			expect(heads.cards.top).toBe(heads.list.top);
			expect(heads.list.top).toBe(heads.read.top);
			expect(heads.read.height).toBe(heads.list.height);
			expect(heads.cards.height).toBe(heads.list.height);
			// The rule under each is the same weight, which is what makes the three one line.
			expect(
				await page.$$eval(
					"#board-desk .bf-section__cap, #board-desk .board-mail__head, #board-desk .board-desk__cards-head",
					(nodes) => nodes.length,
				),
			).toBe(3);
		},
		CASE_MS,
	);

	test(
		"moves the facts to a rail beside the text at 2K, and back under it below the band",
		async () => {
			// The 68ch cap was invisible at 1280 and dominant at 2560: the rail spends the surplus on structure,
			// and the width of the text never moves.
			const page = await desk(await board.reuse());
			// The newest message names no card and no path, and the facts block is what the rail holds: open the one
			// that does, so the case measures the same block at both widths.
			await page.click('#board-desk-list [data-mail="m-about"]');
			await page.waitForSelector("#board-desk-read .board-mail__facts", { timeout: PAINT_MS });
			const read = async () =>
				page.evaluate(() => {
					const document = (globalThis as unknown as { document: { querySelector(selector: string): Boxed | null } })
						.document;
					const text = document.querySelector("#board-desk-read .board-mail__whole");
					const facts = document.querySelector("#board-desk-read .board-mail__facts");
					if (text === null || facts === null) throw new Error("the message drew no text or facts to measure");
					const t = text.getBoundingClientRect();
					const f = facts.getBoundingClientRect();
					return { textRight: t.right, textWidth: t.width, factsLeft: f.left, factsTop: f.top, textBottom: t.bottom };
				});
			await page.setViewportSize({ width: 2560, height: 1440 });
			await page.waitForFunction(
				() => {
					const document = (globalThis as unknown as { document: { querySelector(selector: string): Boxed | null } })
						.document;
					const text = document.querySelector("#board-desk-read .board-mail__whole");
					const facts = document.querySelector("#board-desk-read .board-mail__facts");
					if (text === null || facts === null) return false;
					return facts.getBoundingClientRect().left > text.getBoundingClientRect().right - 1;
				},
				undefined,
				{ timeout: PAINT_MS },
			);
			const wide = await read();
			expect(wide.factsLeft).toBeGreaterThan(wide.textRight - 1);
			// The measure holds: the rail takes the surplus, never the line.
			expect(wide.textWidth).toBeLessThan(700);
			await page.setViewportSize({ width: 1440, height: 900 });
			await page.waitForFunction(
				() => {
					const document = (globalThis as unknown as { document: { querySelector(selector: string): Boxed | null } })
						.document;
					const text = document.querySelector("#board-desk-read .board-mail__whole");
					const facts = document.querySelector("#board-desk-read .board-mail__facts");
					if (text === null || facts === null) return false;
					return facts.getBoundingClientRect().top > text.getBoundingClientRect().bottom - 1;
				},
				undefined,
				{ timeout: PAINT_MS },
			);
			const narrow = await read();
			expect(narrow.factsTop).toBeGreaterThan(narrow.textBottom - 1);
		},
		CASE_MS,
	);

	test(
		"opens the card a message is about, from the facts under its text",
		async () => {
			// The card is named as a control rather than printed as text: the record is one press away,
			// and the pane that shows it is the page's own dialog rather than a second reading surface.
			const page = await desk(await board.reuse());
			await narrow(page, idOf(CORE));
			await page.click('#board-desk-list [data-mail="m-about"]');
			await page.waitForSelector("#board-desk-read .board-mail__fact-link", { timeout: PAINT_MS });
			expect(await page.textContent("#board-desk-read .board-mail__fact-link")).toBe(
				"#3 Billing webhook accepts orders",
			);
			await page.click("#board-desk-read .board-mail__fact-link");
			await page.waitForSelector("#board-card-dialog:not([hidden])", { timeout: PAINT_MS });
			expect(await page.textContent("#card-dialog-title")).toBe("Billing webhook accepts orders");
			// The paths the message named are beside it, which is the fact the rail used to hold alone.
			expect(await page.textContent("#board-desk-read .board-mail__facts")).toContain("src/billing");
		},
		CASE_MS,
	);
});

/** A node the page reads a box from, as these cases declare the sliver they touch. */
interface Boxed {
	getBoundingClientRect(): { top: number; bottom: number; left: number; right: number; width: number; height: number };
	scrollTop: number;
}
