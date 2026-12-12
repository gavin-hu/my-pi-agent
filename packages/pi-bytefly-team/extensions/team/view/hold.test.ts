/**
 * What a frame must not take from a reader.
 *
 * A frame is a whole snapshot pushed on a write and on every 5 s sweep, so the page has one job
 * between frames: leave everything the reader is holding alone. This suite is that job, case by
 * case — a holder's word that no card file carries, a selection and a hover on a neighbour of the
 * card a peer wrote, a quiet sweep, the open record, and the rail. Every case waits on the page's
 * own condition rather than on a sleep, and the page's two clocks are the shipped ones: what a
 * reader sees is what this reads.
 *
 * It needs a browser; where the machine has none it skips, naming `PI_CHROME`.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Page } from "playwright-core";
import type { RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { makeClock } from "../../../../../test/helpers/clock.ts";
import {
	awaitFrame,
	BOARD_CHROME,
	BOARD_PAINT_MS as PAINT_MS,
	type BoardBrowser,
	FRAME_MS,
	frames,
	openBoardBrowser,
} from "../../../../../test/helpers/board-browser.ts";
import { advance } from "../../../../../test/helpers/board-flow.ts";
import { CORE, LEAD, seedWorkingBoard } from "../../../../../test/helpers/board-fixture.ts";

/** A fixed clock: the page prints ages, and a case that read the wall clock would drift. */
const clock = makeClock(1_760_000_000_000);

/** How long a case that boots a tab and waits for two frames may take. */
const CASE_MS = 30_000;

/** The board, its browser, and the team's words for the bus's records — a case renames one. */
let board: BoardBrowser;
const names = new Map<string, string>();

/** The card the fixture leaves in `execute`, held by `billing-core`. */
const HELD = '[data-card="3"]';

/** The two sessions this page's bus holds, named through `names` rather than by their labels. */
function roster(now: number): RosterSession[] {
	return [
		{ id: LEAD.id ?? LEAD.label, label: LEAD.label, mode: "tui", lastSeen: now, mail: 0 },
		{ id: CORE.id ?? CORE.label, label: CORE.label, mode: "tui", lastSeen: now, mail: 0 },
	];
}

/** The browser's document, as much of it as this suite reads: a query, the selection, and a flag. */
interface HoldDoc {
	querySelector(selector: string): HoldNode | null;
	querySelectorAll(selector: string): ArrayLike<HoldNode>;
	getSelection(): HoldSelection | null;
	createRange(): { selectNodeContents(node: HoldNode): void };
}

/** One drawn node, with the flag a case uses to ask whether it is the same object it marked. */
interface HoldNode {
	__held?: boolean;
	textContent: string | null;
	getAttribute(name: string): string | null;
	querySelector(selector: string): HoldNode | null;
}

/** The selection, as far as a case needs it: what it reads, and the two calls that set it. */
interface HoldSelection {
	toString(): string;
	removeAllRanges(): void;
	addRange(range: unknown): void;
}

/** Mark every drawn card's title, so a later read can ask whether the node is the one it marked. */
async function markTitles(page: Page): Promise<void> {
	await page.evaluate(() => {
		const doc = (globalThis as unknown as { document: HoldDoc }).document;
		const titles = doc.querySelectorAll(".board-row .bf-row__title");
		for (let index = 0; index < titles.length; index += 1) titles[index].__held = true;
	});
}

/** Whether the title the case marked on one card is still the node drawn under that card. */
async function heldTitle(page: Page, id: string): Promise<boolean> {
	return page.evaluate((card) => {
		const doc = (globalThis as unknown as { document: HoldDoc }).document;
		return doc.querySelector(`[data-card="${card}"] .bf-row__title`)?.__held === true;
	}, id);
}

/** Select one card's title, the way a reader copies it. */
async function selectTitle(page: Page, id: string): Promise<void> {
	await page.evaluate((card) => {
		const doc = (globalThis as unknown as { document: HoldDoc }).document;
		const title = doc.querySelector(`[data-card="${card}"] .bf-row__title`);
		const selection = doc.getSelection();
		if (title === null || selection === null) throw new Error("no title to select");
		const range = doc.createRange();
		range.selectNodeContents(title);
		selection.removeAllRanges();
		selection.addRange(range);
	}, id);
}

/** What the reader's selection reads now. */
async function selectedText(page: Page): Promise<string> {
	return page.evaluate(() => {
		const doc = (globalThis as unknown as { document: HoldDoc }).document;
		return doc.getSelection()?.toString() ?? "";
	});
}

/** Whether the rail button the reader focused is still the node it was. */
async function railHeld(page: Page): Promise<boolean> {
	return page.evaluate(() => {
		const doc = (globalThis as unknown as { document: { activeElement: HoldNode | null } }).document;
		return doc.activeElement?.__held === true;
	});
}

/** The place the focused rail button names, or null when the focus is somewhere else. */
async function railFocus(page: Page): Promise<string | null> {
	return page.evaluate(() => {
		const doc = (globalThis as unknown as { document: { activeElement: HoldNode | null } }).document;
		return doc.activeElement?.getAttribute("data-value") ?? null;
	});
}

/** Whether the contract line the open record drew is still the node the case marked. */
async function dialogHeld(page: Page): Promise<boolean> {
	return page.evaluate(() => {
		const doc = (globalThis as unknown as { document: HoldDoc }).document;
		return doc.querySelector("#card-dialog-goal")?.__held === true;
	});
}

/** The word the held card draws for its holder. */
async function holder(page: Page): Promise<string | null> {
	return page.textContent(`${HELD} .board-row__owner`);
}

beforeAll(async () => {
	names.set(CORE.label, "kate");
	board = await openBoardBrowser({ now: clock.now, seed: seedWorkingBoard, roster, names });
}, CASE_MS);

afterAll(async () => {
	await board?.close();
}, CASE_MS);

describe.skipIf(BOARD_CHROME === undefined)("what a frame leaves alone", () => {
	test(
		"repaints a renamed holder's word with no write to the card",
		async () => {
			const page = await board.reuse();
			expect(await holder(page)).toBe("kate");
			// The team's record is renamed on the bus. No card file moves, so the roster is the whole of
			// what the next frame carries that this face prints.
			names.set(CORE.label, "katherine");
			// A write in another lane is what makes that frame land: the card this case watches is untouched.
			await board.store.create({ title: "A card nobody holds", paths: [] }, LEAD, clock.now() + 1_000);
			await page.waitForFunction(
				(selector) => {
					const dom = globalThis as unknown as {
						document: { querySelector(by: string): { textContent: string | null } | null };
					};
					return dom.document.querySelector(selector)?.textContent === "katherine";
				},
				`${HELD} .board-row__owner`,
				{ timeout: PAINT_MS },
			);
			expect(await holder(page)).toBe("katherine");
			// The shared map outlives the document: put the word back for the case after this one.
			names.set(CORE.label, "kate");
		},
		CASE_MS,
	);

	test(
		"leaves a neighbour's node and selection where a peer writes",
		async () => {
			const page = await board.reuse();
			// The pool's two cards are siblings: a write to one is the neighbour's frame, not its own.
			await markTitles(page);
			await selectTitle(page, "2");
			const before = await selectedText(page);
			expect(before.length).toBeGreaterThan(0);
			// The card's face is read before the write, because the fixture seeds card 1 with a note: an
			// absolute "1 note" is a count no write can reach, and waiting for it passed only while the read
			// raced ahead of the frame and saw the document as it was before the write — vacuous alone, a
			// permanent miss once the frame landed first (2026-12-11: 25s twice under `bun run check`).
			const notesBefore = await page.textContent('[data-card="1"] .board-row__notes');
			await board.store.mutate("1", { kind: "note", text: "read by a peer" }, LEAD, clock.now() + 2_000);
			// The written card's own face says the frame landed: its note count moved.
			await page.waitForFunction(
				({ card, was }) => {
					const doc = globalThis as unknown as { document: HoldDoc };
					const notes = doc.document.querySelector(`[data-card="${card}"] .board-row__notes`);
					return notes?.textContent !== was;
				},
				{ card: "1", was: notesBefore },
				{ timeout: PAINT_MS },
			);
			// The neighbour is the node it was, and the reader's selection is still on it.
			expect(await heldTitle(page, "2")).toBe(true);
			expect(await selectedText(page)).toBe(before);
		},
		CASE_MS,
	);

	test(
		"moves a card out of a lane without redrawing the one it leaves",
		async () => {
			const page = await board.reuse();
			await markTitles(page);
			await selectTitle(page, "2");
			const before = await selectedText(page);
			// A card leaves the pool for `plan`: the frame removes one node and inserts another, and the
			// pool's other card is not the frame's business.
			await advance(board.store, "1", "plan", { owner: LEAD }, clock.now() + 3_000);
			await page.waitForSelector('#lane-plan .board-row[data-card="1"]', { timeout: PAINT_MS });
			expect(await page.$('#lane-backlog .board-row[data-card="1"]')).toBeNull();
			expect(await heldTitle(page, "2")).toBe(true);
			expect(await selectedText(page)).toBe(before);
		},
		CASE_MS,
	);

	test(
		"keeps the rail's focus across a frame at the width that shows it",
		async () => {
			const page = await board.reuse();
			// The rail is the narrow layout's only way to change lane, so this is the width where a
			// reader's focus lives on it.
			await page.setViewportSize({ width: 760, height: 900 });
			await page.waitForSelector('#board-picker [data-value="execute"]', { timeout: PAINT_MS });
			await page.focus('#board-picker [data-value="execute"]');
			await page.evaluate(() => {
				const doc = (globalThis as unknown as { document: { activeElement: HoldNode | null } }).document;
				if (doc.activeElement !== null) doc.activeElement.__held = true;
			});
			// A note in another lane moves no count on the rail: the rail is not rebuilt, so the button
			// the reader is on is the node it was. The count is read before the write, because the fixture
			// seeds every card with a note: an absolute "1 note" is a count no write can reach, which is what
			// this case spent 25 s waiting for (#1607's raise, `1b06d6f0e`'s lesson — the neighbour case was
			// fixed then and this one was not).
			const notesBefore = await page.textContent('[data-card="2"] .board-row__notes');
			await board.store.mutate("2", { kind: "note", text: "read by a peer" }, LEAD, clock.now() + 4_000);
			await page.waitForFunction(
				({ card, was }) => {
					const doc = globalThis as unknown as { document: HoldDoc };
					const notes = doc.document.querySelector(`[data-card="${card}"] .board-row__notes`);
					return notes?.textContent !== was;
				},
				{ card: "2", was: notesBefore },
				{ timeout: PAINT_MS },
			);
			expect(await railHeld(page)).toBe(true);
			// A card arrives in the pool: the count moves, the rail is rebuilt, and the focus comes back
			// to the place the reader was on rather than to the top of the page.
			await board.store.create({ title: "One more to do", paths: [] }, LEAD, clock.now() + 5_000);
			await page.waitForFunction(
				() => {
					const doc = globalThis as unknown as { document: HoldDoc };
					const backlog = doc.document.querySelector('#board-picker [data-value="backlog"]');
					return backlog?.querySelector(".bf-tabs__count")?.textContent === "3";
				},
				undefined,
				{ timeout: PAINT_MS },
			);
			expect(await railFocus(page)).toBe("execute");
		},
		CASE_MS,
	);

	test(
		"keeps the open record's selection, and follows a write to its own card",
		async () => {
			const page = await board.reuse();
			await page.click('[data-card="3"] .bf-row__title');
			await page.waitForSelector("#board-card-dialog:not([hidden])", { timeout: PAINT_MS });
			await page.waitForSelector("#card-dialog-goal:not([hidden])", { timeout: PAINT_MS });
			// The contract's first line is prose a reader copies, so the panel must not be rewritten
			// under them while the frame carries somebody else's news.
			const before = await page.evaluate(() => {
				const doc = (globalThis as unknown as { document: HoldDoc }).document;
				const goal = doc.querySelector("#card-dialog-goal");
				const selection = doc.getSelection();
				if (goal === null || selection === null) throw new Error("no contract line to select");
				goal.__held = true;
				const range = doc.createRange();
				range.selectNodeContents(goal);
				selection.removeAllRanges();
				selection.addRange(range);
				return selection.toString();
			});
			expect(before.length).toBeGreaterThan(0);
			// A note on another card is the board's news, not this record's. The store is the suite's, so
			// the count is read before the write rather than assumed: an earlier case may have written here.
			const notesBefore = await page.textContent('[data-card="1"] .board-row__notes');
			await board.store.mutate("1", { kind: "note", text: "read by a peer" }, LEAD, clock.now() + 6_000);
			await page.waitForFunction(
				(was) => {
					const doc = globalThis as unknown as { document: HoldDoc };
					return doc.document.querySelector('[data-card="1"] .board-row__notes')?.textContent !== was;
				},
				notesBefore,
				{ timeout: PAINT_MS },
			);
			expect(await dialogHeld(page)).toBe(true);
			expect(await selectedText(page)).toBe(before);
			// A note on the open card is the record's own: the panel follows it.
			await board.store.mutate("3", { kind: "note", text: "the record follows its card" }, CORE, clock.now() + 7_000);
			await page.waitForFunction(
				() => {
					const doc = globalThis as unknown as { document: HoldDoc };
					return (
						doc.document.querySelector("#card-dialog-notes")?.textContent?.includes("the record follows its card") ===
						true
					);
				},
				undefined,
				{ timeout: PAINT_MS },
			);
		},
		CASE_MS,
	);

	test(
		"a frame that never comes reds on the frame's own count, not on the paint budget",
		async () => {
			const page = await board.reuse();
			// The page counts the frames it applies, so a case that means *a frame landed* can wait for that and
			// nothing else. A write is what makes one arrive: read the count, write, and the wait ends on the frame
			// that write pushed — milliseconds, not a budget.
			const before = await frames(page);
			await board.store.mutate("2", { kind: "note", text: "a frame for the count" }, LEAD, clock.now() + 8_000);
			const after = await awaitFrame(page, { after: before });
			expect(after).toBeGreaterThan(before);

			// The detector is the other half: ask for a frame past one that will never be painted and it reds naming
			// the counts — not "timed out", and at its own budget rather than the paint budget. Timing is asserted
			// as the constant it is, not by reading a clock: a suite may not read one (the conventions law), and the
			// size of the bound is what makes the red cheap.
			const wanted = after + 1_000_000;
			const refusal = await awaitFrame(page, { after: wanted }).catch((error: Error) => error.message);
			expect(String(refusal)).toContain("no frame in");
			expect(String(refusal)).toContain(String(wanted));
			expect(FRAME_MS).toBe(2_000);
			expect(FRAME_MS).toBeLessThan(PAINT_MS);
		},
		CASE_MS,
	);
});
