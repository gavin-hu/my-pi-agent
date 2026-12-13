/**
 * The desk's geometry, over a real bus: the three heads on one line, the list's one scroll per selection,
 * the rail the message's reference block moves to when the window is wide enough to pay for it, and the
 * cell that fills its column at every width.
 *
 * These are the claims no case that counts rows can make. A head that disagrees with the one beside it by
 * 8px reads as a rendering fault rather than as three columns; a row the key walked to that is below the
 * fold is a row the page did not move; and a measure carried by the pane instead of by the text is
 * invisible at 1280 and a hole at 2560, so the line is the line's and the column is the column's.
 *
 * The column's filter and its counts are `desk-query.test.ts`, on the same bus, and nothing here
 * registers `session-bus`: the records and inboxes are files its peers wrote.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BusMessage } from "@gavin-hu/pi-bytefly/lib/record/session/mail.ts";
import type { Page } from "playwright-core";
import {
	type BoardBrowser,
	BOARD_CHROME as CHROME,
	openBoardBrowser,
	BOARD_PAINT_MS as PAINT_MS,
} from "../../../../../test/helpers/board-browser.ts";
import { CORE, LEAD, seedWorkingBoard } from "../../../../../test/helpers/board-fixture.ts";
import { filedBy, landMessage, writeBusRecord } from "../../../../../test/helpers/bus.ts";
import { makeClock } from "../../../../../test/helpers/clock.ts";

/** A fixed clock: the list is ordered by arrival, and a wall clock would reorder it under the case. */
const clock = makeClock(1_760_000_000_000);

/** How long a case that boots a page over a real bus may take. */
const CASE_MS = 30_000;

/** The id a session is filed under on the bus; `Actor.id` is optional only for the person. */
const idOf = (actor: { id?: string; label: string }): string => actor.id ?? actor.label;

/**
 * One message as this suite files it: from the lead, at the stamp the case names. Every message here
 * names one, because the fill mail under the list is ordered by its own stamps.
 */
const filed = (fields: Parameters<typeof filedBy>[2]): BusMessage => filedBy(LEAD, clock.now(), fields);

/** A body taller than the pane it is read in, so a case can scroll it and watch the scroll survive a frame. */
const LONG = Array.from({ length: 40 }, (_, line) => `the retry loop kept the queue full on pass ${line + 1}`).join(
	"\n",
);

/** The mails tab, with its first frame drawn. */
async function desk(page: Page): Promise<Page> {
	await page.waitForSelector("#board-view-panel-mails:not([hidden]) #board-desk-cards .board-desk__card-row", {
		timeout: PAINT_MS,
	});
	return page;
}

/** The mails tab, opened from the works it lands on. */
async function openDesk(page: Page): Promise<Page> {
	await page.click("#board-view-mails");
	return desk(page);
}

/** The cell's boxes, measured once per viewport: the head's rule *is* the column's edge, so a case asserts
 * about it and the cell it sits in rather than about the pane's contents. */
async function boxes(page: Page) {
	return page.evaluate(() => {
		const document = (globalThis as unknown as { document: { querySelector(selector: string): Boxed | null } })
			.document;
		const of = (selector: string) => {
			const node = document.querySelector(selector);
			if (node === null) throw new Error(`the pane drew no ${selector} to measure`);
			return node.getBoundingClientRect();
		};
		const text = of("#board-desk-read .board-mail__whole");
		// The facts' own box, not the rail's: below 1400 the rail has no box to measure.
		const facts = of("#board-desk-read .board-mail__facts");
		const head = of("#board-desk-read .board-mail__head");
		const cell = of("#board-desk-read");
		const rail = of("#board-desk-read .board-mail__rail");
		const stamp = of("#board-desk-read .board-mail__head .board-stamp");
		return {
			cellTop: Math.round(cell.top),
			railTop: Math.round(rail.top),
			headRight: head.right,
			stampRight: stamp.right,
			textTop: Math.round(text.top),
			textBottom: text.bottom,
			textRight: text.right,
			textWidth: text.width,
			factsLeft: facts.left,
			factsTop: Math.round(facts.top),
			headWidth: head.width,
			cellWidth: cell.width,
		};
	});
}

/** Wait until the register is beside the text or under it, which is the band the window is in. */
async function waitForRegister(page: Page, beside: boolean): Promise<void> {
	await page.waitForFunction(
		(want) => {
			const document = (globalThis as unknown as { document: { querySelector(selector: string): Boxed | null } })
				.document;
			const text = document.querySelector("#board-desk-read .board-mail__whole");
			const facts = document.querySelector("#board-desk-read .board-mail__facts");
			if (text === null || facts === null) return false;
			return want
				? facts.getBoundingClientRect().left > text.getBoundingClientRect().right - 1
				: facts.getBoundingClientRect().top > text.getBoundingClientRect().bottom - 1;
		},
		beside,
		{ timeout: PAINT_MS },
	);
}

let board: BoardBrowser;
let bus = "";

describe.skipIf(CHROME === undefined)("the desk's three columns, over a real bus", () => {
	beforeAll(async () => {
		bus = mkdtempSync(join(tmpdir(), "pi-board-desk-pane-"));
		const now = clock.now();
		for (const session of [LEAD, CORE]) {
			writeBusRecord(bus, { id: idOf(session), label: session.label, lastSeen: now });
		}
		// One ask about a card the fixture seeds, so the message has a record, paths and a card to show;
		// then enough mail that the list is taller than the pane it scrolls in, which is what lets a walk
		// down it leave the selected row out of sight.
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
				text: `does the retry loop drain the queue?\n${LONG}`,
			}),
			now - 20_000,
		);
		// A second message about the same card, so the pane has a thread to draw — and a fence a settling
		// reply is added beside when the record moves under a reader.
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
			now - 18_000,
		);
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
		"scrolls the row j lands on into the list's own box",
		async () => {
			// A row a reader cannot see is a row the key did not walk to: the selection is the address,
			// so the mark moves either way, and only the scroll makes the page say so.
			const page = await openDesk(await board.reuse());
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
		"redraws the pane when the record moves, and keeps the reader's place",
		async () => {
			// The pane is drawn from two records — the message and what came of it — and a frame that lands an
			// answer changes neither the message nor its card: a signature that named only the message would
			// keep the debt line over the answer and never draw the fence (#1713).
			const page = await openDesk(await board.reuse());
			await page.click('#board-desk-list [data-mail="m-about"]');
			await page.waitForSelector("#board-desk-read .board-mail__debt", { timeout: PAINT_MS });
			expect(await page.textContent("#board-desk-read .board-mail__debt")).toContain("owes an answer");
			const fences = () => page.$$eval("#board-desk-read .board-mail__fence", (nodes) => nodes.length);
			expect(await fences()).toBe(1);
			// The reader is part-way down a long message: the place is theirs, and a frame is not a reason to
			// lose it.
			await page.evaluate(() => {
				const pane = (
					globalThis as unknown as { document: { getElementById(id: string): Boxed | null } }
				).document.getElementById("board-desk-read");
				if (pane !== null) pane.scrollTop = 200;
			});
			const scrolled = await page.evaluate(
				() =>
					(globalThis as unknown as { document: { getElementById(id: string): Boxed | null } }).document.getElementById(
						"board-desk-read",
					)?.scrollTop ?? 0,
			);
			expect(scrolled).toBeGreaterThan(0);
			// A reply that names the ask settles it and joins the thread: one message, two facts the pane prints.
			await landMessage(
				bus,
				filed({
					id: "m-settles",
					to: idOf(CORE),
					toLabel: CORE.label,
					replyTo: "about",
					text: "drained, and the loop backs off",
				}),
				clock.now() - 1_000,
			);
			// The frame that carries the reply: the list is where it lands first, so waiting for its row is the
			// proof that a frame arrived — the pane's assertions below are then about the pane, not the wait.
			await page.waitForSelector('#board-desk-list [data-mail="m-settles"]', { timeout: PAINT_MS });
			expect(await fences()).toBe(2);
			expect(await page.$$eval("#board-desk-read .board-mail__debt", (nodes) => nodes.length)).toBe(0);
			const kept = await page.evaluate(
				() =>
					(globalThis as unknown as { document: { getElementById(id: string): Boxed | null } }).document.getElementById(
						"board-desk-read",
					)?.scrollTop ?? 0,
			);
			expect(kept).toBe(scrolled);
		},
		CASE_MS,
	);

	test(
		"puts the three heads on one line, at one height",
		async () => {
			const page = await openDesk(await board.reuse());
			await page.setViewportSize({ width: 1440, height: 900 });
			// A wait for the layout itself: the panes are a grid, so a head only lines up once the new width
			// has been laid out and the cards column is the track it draws at.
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
					cards: of("#board-desk-cards .bf-section__cap"),
					list: of("#board-desk-list .bf-section__cap"),
					read: of("#board-desk-read .board-mail__head"),
				};
			});
			expect(heads.cards.top).toBe(heads.list.top);
			expect(heads.list.top).toBe(heads.read.top);
			expect(heads.read.height).toBe(heads.list.height);
			expect(heads.cards.height).toBe(heads.list.height);
			// The head's rule is the column's edge. The pane used to carry the measure itself, and a grid item
			// narrower than its cell sits at the cell's start — so the rule stopped at 503px and the surplus read
			// as a column that failed to fill: 108px at 1280, 265px at 1440, 840px at 2560.
			for (const width of [1280, 1440, 2560]) {
				await page.setViewportSize({ width, height: 900 });
				const drawn = await boxes(page);
				// A scrollbar is the only thing allowed to narrow the rule; a cap on the pane is not.
				expect(drawn.cellWidth - drawn.headWidth).toBeLessThan(20);
				// And the stamp is the column's other edge: the head spans the cell, so the time it prints sits on
				// the rule's own end instead of trailing the names mid-column.
				expect(drawn.headRight - drawn.stampRight).toBeLessThan(20);
			}
			// The three are the kit's caption and the message's own head, one box each: a page that drew a
			// second kind of head in its place would fail here rather than in a screenshot.
			expect(
				await page.$$eval("#board-desk .bf-section__cap, #board-desk .board-mail__head", (nodes) => nodes.length),
			).toBe(3);
		},
		CASE_MS,
	);

	test(
		"moves the register beside the text from 1400, and back under it below the band",
		async () => {
			// The measure is the text's now, so the surplus is the register's from 1400 up and a gutter below it:
			// in both cases the width of the line never moves, and the cell is never left with a hole.
			const page = await openDesk(await board.reuse());
			await page.click('#board-desk-list [data-mail="m-about"]');
			await page.waitForSelector("#board-desk-read .board-mail__rail", { timeout: PAINT_MS });
			const read = async () => boxes(page);
			// The band edge is 1400: the register must be beside the text at the edge and far above it.
			for (const width of [1400, 2560]) {
				await page.setViewportSize({ width, height: 900 });
				await waitForRegister(page, true);
				const wide = await read();
				expect(wide.factsLeft).toBeGreaterThan(wide.textRight - 1);
				// The measure holds: the register takes the surplus, never the line.
				expect(wide.textWidth).toBeLessThan(700);
			}
			// Below the band the register is the message's footer again, and the line is the same line.
			await page.setViewportSize({ width: 1280, height: 900 });
			await waitForRegister(page, false);
			const narrow = await read();
			expect(narrow.factsTop).toBeGreaterThan(narrow.textBottom - 1);
			expect(narrow.textWidth).toBeLessThan(700);
		},
		CASE_MS,
	);

	test(
		"holds the register still while the message scrolls under it",
		async () => {
			// The reference block is what places the message, so it must not scroll away with it.
			const page = await openDesk(await board.reuse());
			await page.click('#board-desk-list [data-mail="m-about"]');
			await page.waitForSelector("#board-desk-read .board-mail__rail", { timeout: PAINT_MS });
			await page.setViewportSize({ width: 2560, height: 620 });
			await waitForRegister(page, true);
			const before = await boxes(page);
			await page.evaluate(() => {
				const pane = (
					globalThis as unknown as { document: { getElementById(id: string): Boxed | null } }
				).document.getElementById("board-desk-read");
				if (pane !== null) pane.scrollTop = 200;
			});
			const after = await boxes(page);
			// The text travelled, and the rail pinned itself to the cell's own top rather than scrolling out with
			// it: a reference block that left the pane would be a footer with extra steps. The facts travel with
			// the rail — they sit under the thread in it.
			expect(before.textTop - after.textTop).toBeGreaterThan(50);
			expect(after.railTop - after.cellTop).toBeLessThan(6);
			expect(after.railTop).toBeGreaterThanOrEqual(after.cellTop);
		},
		CASE_MS,
	);

	test(
		"opens the card a message is about, from the facts under its text",
		async () => {
			// The card is named as a control rather than printed as text: the record is one press away,
			// and the pane that shows it is the page's own dialog rather than a second reading surface.
			const page = await openDesk(await board.reuse());
			await page.click('#board-desk-list [data-mail="m-about"]');
			await page.waitForSelector("#board-desk-read .board-mail__fact-link", { timeout: PAINT_MS });
			// The card is the head's chip now: three characters, with the record's name on the hover — the
			// register keeps to the facts a chip cannot say.
			expect(await page.textContent("#board-desk-read .board-mail__fact-link")).toBe("#3");
			expect(await page.getAttribute("#board-desk-read .board-mail__fact-link", "title")).toBe(
				"Open #3 Billing webhook accepts orders",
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
