/**
 * The desk's place — the reader's, in both panes — and the rank of what it draws there.
 *
 * Three claims no case that counts rows can make:
 *
 * - **The list keeps the reader's place.** The message pane already does (#1713, `board.deskRead`), and the
 *   list is the other track with a scroll: a frame that lands a peer's message rebuilds it, and emptying a
 *   scroll box clamps its scroll to nothing — so a reader twenty rows down a twenty-six-row inbox was sent
 *   back to the first one, with the row they were on below the fold.
 * - **A section ranks below the column's caption.** A card's head over its mail wore the caption's box, at
 *   the caption's height, sticky at the same offset — two heads a reader could not tell apart in one column,
 *   one of them travelling over the other.
 * - **The cards' refs share one column.** `all`, `#3` and `no card` are three lengths, so a ref that sized
 *   itself put three left edges for the titles beside it in one list.
 *
 * The chrome's own half — the bar's meter, which stated the works' record on the mails desk — is
 * `chrome.test.ts`. The geometry the desk already held is `desk-pane.test.ts`; this suite is the place and
 * the rank, and it shares that suite's bus fixture so the same mail proves both.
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
	openBoardBrowser,
} from "../../../../../test/helpers/board-browser.ts";
import { CORE, LEAD, seedWorkingBoard } from "../../../../../test/helpers/board-fixture.ts";
import { filedAt, openDesk } from "../../../../../test/helpers/board-desk.ts";
import { landMessage, writeBusRecord } from "../../../../../test/helpers/bus.ts";
import { makeClock } from "../../../../../test/helpers/clock.ts";

/** A fixed clock: the list is ordered by arrival, and a wall clock would reorder it under the case. */
const clock = makeClock(1_760_000_000_000);

/** How long a case that boots a page over a real bus may take. */
const CASE_MS = 30_000;

/** The id a session is filed under on the bus; `Actor.id` is optional only for the person. */
const idOf = (actor: { id?: string; label: string }): string => actor.id ?? actor.label;

/** The mail no card names: enough rows that the list is taller than the pane it scrolls in. */
const FILL = 24;

/** One node's box — the sliver a predicate serialized into the page may name. */
interface Box {
	top: number;
	left: number;
	width: number;
	height: number;
}

/** The sliver of the DOM these cases reach, declared because this project's TypeScript has no DOM lib. */
interface Boxed {
	getAttribute(name: string): string | null;
	getBoundingClientRect(): Box;
	scrollTop: number;
}

interface Document {
	getElementById(id: string): Boxed | null;
	querySelector(selector: string): Boxed | null;
	querySelectorAll(selector: string): ArrayLike<Boxed>;
}

/** Where one row sits in the list's own box, and where the list's scroll is. */
async function placeOf(page: Page, id: string): Promise<{ offset: number; scroll: number }> {
	return page.evaluate((wanted) => {
		const scope = (globalThis as unknown as { document: Document }).document;
		const list = scope.getElementById("board-desk-list");
		if (list === null) throw new Error("the desk drew no list to measure");
		const row = scope.querySelector(`#board-desk-list [data-mail="${wanted}"]`);
		if (row === null) throw new Error(`the list drew no row for ${wanted}`);
		return {
			offset: Math.round(row.getBoundingClientRect().top - list.getBoundingClientRect().top),
			scroll: Math.round(list.scrollTop),
		};
	}, id);
}

/** The mails tab, opened from the works it lands on, with the desk's first frame drawn. */
let board: BoardBrowser;
let bus = "";

describe.skipIf(CHROME === undefined)("the desk's place, over a real bus", () => {
	beforeAll(async () => {
		bus = mkdtempSync(join(tmpdir(), "pi-board-desk-place-"));
		const now = clock.now();
		for (const session of [LEAD, CORE]) {
			writeBusRecord(bus, { id: idOf(session), label: session.label, lastSeen: now });
		}
		// One card with two messages, so the list draws a section over its own group and names a record the
		// fixture seeds. The uncarded mail below is the `no card` ref, and enough of it that the list scrolls.
		await landMessage(
			bus,
			filedAt(clock.now(), {
				id: "m-about",
				to: idOf(CORE),
				toLabel: CORE.label,
				kind: "ask",
				key: "about",
				about: "#3",
				text: "does the retry loop drain the queue?",
			}),
			now - 20_000,
		);
		await landMessage(
			bus,
			filedAt(clock.now(), {
				id: "m-about-2",
				to: idOf(CORE),
				toLabel: CORE.label,
				kind: "event",
				about: "#3",
				text: "routes wired",
			}),
			now - 18_000,
		);
		for (let index = 0; index < FILL; index += 1) {
			await landMessage(
				bus,
				filedAt(clock.now(), {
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
		"keeps the row the reader is on when a peer writes",
		async () => {
			// The list's scroll is the reader's place as much as the pane's, and the anchor is the selected
			// row rather than the pixel: a message arriving above it moves the pixels, not the reader.
			const page = await openDesk(await board.reuse());
			await page.click('#board-desk-list [data-mail="m-fill-05"]');
			await page.waitForSelector("#board-desk-read .board-mail__head", { timeout: PAINT_MS });
			await page.evaluate(() => {
				const scope = (
					globalThis as unknown as {
						document: {
							getElementById(id: string): { getBoundingClientRect(): Box; scrollTop: number } | null;
							querySelector(selector: string): Boxed | null;
						};
					}
				).document;
				const list = scope.getElementById("board-desk-list");
				const row = scope.querySelector('#board-desk-list [aria-selected="true"]');
				if (list === null || row === null) return;
				// The walk put the row in view; this lifts it to the place a reader would leave it at, with the
				// list part-way down and the row they are on still on screen.
				list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - 40;
			});
			const before = await placeOf(page, "m-fill-05");
			expect(before.offset, "the row sits 40px under the pane's top").toBeGreaterThan(30);
			expect(before.offset).toBeLessThan(60);
			expect(before.scroll).toBeGreaterThan(0);
			// A peer's message that names no card, so it lands above the row the reader is on.
			await landMessage(
				bus,
				filedAt(clock.now(), {
					id: "m-arrives",
					to: idOf(CORE),
					toLabel: CORE.label,
					text: "the queue drained on its own",
				}),
				clock.now() - 500,
			);
			// The frame that carries it: waiting for its row is the proof a frame arrived, so what follows is
			// about the list rather than about the wait.
			await page.waitForSelector('#board-desk-list [data-mail="m-arrives"]', { timeout: PAINT_MS });
			const after = await placeOf(page, "m-fill-05");
			expect(after.offset, "the row the reader was on moved in its pane").toBe(before.offset);
			expect(after.scroll, "the list went back to its first row").toBeGreaterThan(0);
		},
		CASE_MS,
	);

	test(
		"draws a section below the caption, not beside it",
		async () => {
			// One column, one head: the caption is sticky and carries the 2px rule, and a section over its
			// group is ink and space — so a reader can tell which one the column is.
			const page = await openDesk(await board.reuse());
			const heads = await page.evaluate(() => {
				const scope = globalThis as unknown as {
					document: Document;
					getComputedStyle(node: Boxed): { position: string; borderBottomWidth: string };
				};
				const grab = (selector: string): Boxed => {
					const node = scope.document.querySelector(selector);
					if (node === null) throw new Error(`the desk drew no ${selector} to measure`);
					return node;
				};
				const caption = grab("#board-desk-list .bf-section__cap");
				const section = grab("#board-desk-list .board-mail__group");
				let sticky = 0;
				const inside = scope.document.querySelectorAll("#board-desk-list, #board-desk-list *");
				for (let index = 0; index < inside.length; index += 1) {
					const node = inside[index];
					if (node !== undefined && scope.getComputedStyle(node).position === "sticky") sticky += 1;
				}
				return {
					caption: Math.round(caption.getBoundingClientRect().height),
					section: Math.round(section.getBoundingClientRect().height),
					sectionRule: scope.getComputedStyle(section).borderBottomWidth,
					sectionPosition: scope.getComputedStyle(section).position,
					sticky,
				};
			});
			expect(heads.sectionPosition, "a section pinned itself over the caption").toBe("static");
			expect(heads.sectionRule, "a section drew the caption's 2px rule").toBe("0px");
			expect(heads.section, "a section is as tall as a caption").toBeLessThan(heads.caption);
			expect(heads.sticky, "one column, one head that sticks").toBe(1);
		},
		CASE_MS,
	);

	test(
		"lines the cards' refs up in one column",
		async () => {
			// `all`, `#3` and `no card` are three lengths, and a ref that sizes itself to its words starts
			// three title columns in one list. The width is the widest ref the render draws, so it is one.
			const page = await openDesk(await board.reuse());
			const rows = await page.evaluate(() => {
				const scope = globalThis as unknown as { document: Document };
				const drawn = scope.document.querySelectorAll("#board-desk-cards .board-desk__card-row");
				const out: { key: string; left: number }[] = [];
				for (let index = 0; index < drawn.length; index += 1) {
					const row = drawn[index];
					if (row === undefined) continue;
					const title = scope.document.querySelector(
						`#board-desk-cards .board-desk__card-row[data-card="${row.getAttribute("data-card") ?? ""}"] .board-desk__card-title`,
					);
					if (title === null) throw new Error("a card row drew no title to measure");
					out.push({ key: row.getAttribute("data-card") ?? "", left: Math.round(title.getBoundingClientRect().left) });
				}
				return out;
			});
			expect(rows.length, "the desk drew no cards to line up").toBeGreaterThan(2);
			// The aggregate is the row the card says was left unmeasured: `all` is the shortest ref in the list.
			expect(rows.map((row) => row.key)).toContain("all");
			expect(rows.map((row) => row.key)).toContain("none");
			const lefts = [...new Set(rows.map((row) => row.left))];
			expect(lefts, `the titles start at ${lefts.join(", ")}`).toHaveLength(1);
		},
		CASE_MS,
	);
});
