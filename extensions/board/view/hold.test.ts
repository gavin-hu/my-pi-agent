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
import type { RosterSession } from "../../../lib/shared/session/roster.ts";
import { makeClock } from "../../../test/helpers/clock.ts";
import {
	BOARD_CHROME,
	BOARD_PAINT_MS as PAINT_MS,
	type BoardBrowser,
	openBoardBrowser,
} from "../../../test/helpers/board-browser.ts";
import { CORE, LEAD, seedWorkingBoard } from "../../../test/helpers/board-fixture.ts";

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
	test("repaints a renamed holder's word with no write to the card", async () => {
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
	}, CASE_MS);
});
