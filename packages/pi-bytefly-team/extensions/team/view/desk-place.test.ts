/**
 * The desk's place — the reader's, in both columns.
 *
 * Two claims no case that counts rows can make:
 *
 * - **The list keeps its place.** A frame that lands a peer's message rebuilds the list, and emptying a
 *   scroll box clamps its scroll to nothing — so a reader twenty rows down an inbox was sent back to the
 *   first one, with the thread they were on below the fold. The anchor is the selected row rather than the
 *   pixel: a message arriving above it moves the pixels, not the reader.
 * - **The pane keeps its place for the same thread, and not for another.** A settling reply repaints the
 *   thread a reader is in, and must not send them back to its first line; a thread they moved to starts at
 *   the top, which is where a reader who moved expects to land.
 *
 * The list's own filter is `desk-query.test.ts`, and the geometry both panes hold is `desk-pane.test.ts`;
 * this suite shares their bus fixture so the same mail proves all three.
 *
 * The cases need a browser and skip without one, naming `PI_CHROME`, like the suites beside them.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright-core";
import {
	BOARD_CHROME as CHROME,
	BOARD_PAINT_MS as PAINT_MS,
	type BoardBrowser,
	awaitFrame,
	frames,
	openBoardBrowser,
} from "../../../../../test/helpers/board-browser.ts";
import { CORE, LEAD, seedWorkingBoard } from "../../../../../test/helpers/board-fixture.ts";
import { filedAt, openDesk as desk } from "../../../../../test/helpers/board-desk.ts";
import { landMessage, writeBusRecord } from "../../../../../test/helpers/bus.ts";
import { makeClock } from "../../../../../test/helpers/clock.ts";

/** A fixed clock: the list is ordered by arrival, and a wall clock would reorder it under the case. */
const clock = makeClock(1_760_000_000_000);

/** How long a case that boots a page over a real bus may take. */
const CASE_MS = 30_000;

/** The id a session is filed under on the bus; `Actor.id` is optional only for the person. */
const idOf = (actor: { id?: string; label: string }): string => actor.id ?? actor.label;

/** The messages no card names: enough of them that the list is taller than the column it scrolls in. */
const FILL = 24;

/** A body taller than the pane it is read in, so a case can scroll it and watch the scroll survive a frame. */
const LONG = Array.from({ length: 40 }, (_, line) => `the retry loop kept the queue full on pass ${line + 1}`).join(
	"\n",
);

/** A node's box — the sliver a predicate serialized into the page may name. */
interface Box {
	top: number;
}

/** The sliver of the DOM these cases reach, declared because this project's TypeScript has no DOM lib. */
interface Boxed {
	getBoundingClientRect(): Box;
	scrollTop: number;
}

interface Document {
	getElementById(id: string): Boxed | null;
	querySelector(selector: string): Boxed | null;
}

/** Where one thread sits in the list's own box, and where the list's scroll is. */
async function listPlace(page: Page, key: string): Promise<{ offset: number; scroll: number }> {
	return page.evaluate((wanted) => {
		const scope = (globalThis as unknown as { document: Document }).document;
		const list = scope.getElementById("board-desk-list");
		if (list === null) throw new Error("the desk drew no list to measure");
		const row = scope.querySelector(`#board-desk-list [data-thread="${wanted}"]`);
		if (row === null) throw new Error(`the list drew no row for ${wanted}`);
		return {
			offset: Math.round(row.getBoundingClientRect().top - list.getBoundingClientRect().top),
			scroll: Math.round(list.scrollTop),
		};
	}, key);
}

/** The pane's scroll, which is the reader's place in the thread they are reading. */
async function paneScroll(page: Page): Promise<number> {
	return page.evaluate(() => {
		const read = (globalThis as unknown as { document: Document }).document.getElementById("board-desk-read");
		return read === null ? -1 : Math.round(read.scrollTop);
	});
}

let board: BoardBrowser;
let bus = "";

describe.skipIf(CHROME === undefined)("the desk's place, over a real bus", () => {
	beforeAll(async () => {
		bus = mkdtempSync(join(tmpdir(), "pi-board-desk-place-"));
		const now = clock.now();
		for (const session of [LEAD, CORE]) {
			writeBusRecord(bus, { id: idOf(session), label: session.label, lastSeen: now });
		}
		// One card with two messages: the first is taller than the pane, so the pane has a scroll to keep.
		await landMessage(
			bus,
			filedAt(now, {
				id: "m-about",
				to: idOf(CORE),
				toLabel: CORE.label,
				kind: "ask",
				key: "about",
				about: "#3",
				text: LONG,
			}),
			now - 30_000,
		);
		await landMessage(
			bus,
			filedAt(now, {
				id: "m-about-2",
				to: idOf(CORE),
				toLabel: CORE.label,
				kind: "event",
				about: "#3",
				text: "routes wired",
			}),
			now - 28_000,
		);
		// The uncarded mail, oldest first, so the bucket sits at the bottom of the list and the list scrolls.
		for (let index = 0; index < FILL; index += 1) {
			await landMessage(
				bus,
				filedAt(now, {
					id: `m-fill-${String(index).padStart(2, "0")}`,
					to: idOf(CORE),
					toLabel: CORE.label,
					text: "the gateway dropped three connections in a row and the retry loop kept the queue full",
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
		"keeps the thread the reader is on when a peer writes",
		async () => {
			const page = await desk(await board.reuse());
			// The uncarded bucket is the last row, so selecting it puts the reader at the bottom of the list.
			await page.click('#board-desk-list [data-thread="none"]');
			const before = await listPlace(page, "none");
			expect(before.offset).toBeGreaterThan(0);
			// A peer's message lands above it: the pixels below move, and the row the reader is on does not.
			const at = await frames(page);
			await landMessage(
				bus,
				filedAt(clock.now(), {
					id: "m-later",
					to: idOf(LEAD),
					toLabel: LEAD.label,
					kind: "event",
					about: "#3",
					text: "the drain is wired, and the queue empties on the first pass",
				}),
				clock.now(),
			);
			await awaitFrame(page, { after: at });
			const after = await listPlace(page, "none");
			expect(Math.abs(after.offset - before.offset)).toBeLessThan(2);
		},
		CASE_MS,
	);

	test(
		"keeps the pane's scroll for the thread it is on, and starts the next one at the top",
		async () => {
			const page = await desk(await board.reuse());
			await page.click('#board-desk-list [data-thread="3"]');
			await page.waitForSelector("#board-desk-read .board-desk__said", { timeout: PAINT_MS });
			await page.evaluate(() => {
				const read = (globalThis as unknown as { document: Document }).document.getElementById("board-desk-read");
				if (read !== null) read.scrollTop = 200;
			});
			const held = await paneScroll(page);
			expect(held).toBeGreaterThan(0);
			// A frame that redraws the same thread — a settling reply — leaves the reader where they were.
			const at = await frames(page);
			await landMessage(
				bus,
				filedAt(clock.now(), {
					id: "m-reply",
					to: idOf(LEAD),
					toLabel: LEAD.label,
					kind: "event",
					about: "#3",
					text: "answered: the refusal runs first",
				}),
				clock.now(),
			);
			await awaitFrame(page, { after: at });
			expect(await paneScroll(page)).toBe(held);
			// A thread the reader moved to is a new place, and a new place starts at the top — a local repaint,
			// so the fact is waited for rather than a frame.
			await page.click('#board-desk-list [data-thread="none"]');
			await page.waitForFunction(
				() => {
					const read = (globalThis as unknown as { document: Document }).document.getElementById("board-desk-read");
					return read !== null && Math.round(read.scrollTop) === 0;
				},
				undefined,
				{ timeout: PAINT_MS },
			);
			expect(await paneScroll(page)).toBe(0);
		},
		CASE_MS,
	);
});
