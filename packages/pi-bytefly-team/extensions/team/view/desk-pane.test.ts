/**
 * The desk's geometry, over a real bus: two columns, the reading one wider, and a message that is one row.
 *
 * These are the claims no case that counts rows can make, and the ones the approved mock states:
 *
 * - **The pane is the wider column.** The list is one card column, two on a wide screen and never three, so
 *   the reading column always has more room than the index it sits beside. A tab that inverted that would
 *   be an index with a footnote.
 * - **The heads sit on one line.** The list's section cap and the pane's `thread #ref` head are the page's
 *   one caption box — the same 30px, the same 2px rule — so a frame or a scroll never moves one against the
 *   other.
 * - **A message is one row.** The text takes the pane's whole width, and the message's own register — the
 *   files it named, who it reached, the command that answers it — is drawn *under* the text, one fact a
 *   line. A path is never counted into a `+N`: the room is there, and a hidden fact is a fact the pane did
 *   not print.
 *
 * The list's filter is `desk-query.test.ts` and the reader's place is `desk-place.test.ts`, on the same bus.
 *
 * The cases need a browser and skip without one, naming `PI_CHROME`, like the suites beside them.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright-core";
import { openDesk as desk } from "../../../../../test/helpers/board-desk.ts";
import { filedAt } from "../../../../../test/helpers/board-desk.ts";
import { makeClock } from "../../../../../test/helpers/clock.ts";
import { CORE, LEAD, seedWorkingBoard } from "../../../../../test/helpers/board-fixture.ts";
import { landMessage, writeBusRecord } from "../../../../../test/helpers/bus.ts";
import {
	BOARD_CHROME as CHROME,
	type BoardBrowser,
	openBoardBrowser,
} from "../../../../../test/helpers/board-browser.ts";

/** A fixed clock: the list is ordered by arrival, and a wall clock would reorder it under the case. */
const clock = makeClock(1_760_000_000_000);

/** How long a case that boots a page over a real bus may take. */
const CASE_MS = 30_000;

/** The id a session is filed under on the bus; `Actor.id` is optional only for the person. */
const idOf = (actor: { id?: string; label: string }): string => actor.id ?? actor.label;

/** The three files a message names, so the register has more than one line to draw. */
const FILES = [
	"packages/pi-bytefly/lib/record/session/ledger.ts",
	"packages/pi-bytefly/lib/record/session/ledger.test.ts",
	"packages/pi-bytefly/lib/record/session/mail.ts",
];

/** A node's box — the sliver a predicate serialized into the page may name. */
interface Box {
	top: number;
	bottom: number;
	left: number;
	right: number;
	width: number;
	height: number;
}

/** The sliver of the DOM these cases reach, declared because this project's TypeScript has no DOM lib. */
interface Boxed {
	getBoundingClientRect(): Box;
}

interface Document {
	getElementById(id: string): Boxed | null;
	querySelector(selector: string): Boxed | null;
	querySelectorAll(selector: string): ArrayLike<Boxed>;
}

/** The boxes this suite measures, in one round trip: the two columns, the two heads, and one message. */
async function boxes(
	page: Page,
): Promise<{ list: Box; read: Box; cap: Box; head: Box; body: Box; facts: Box; paths: number }> {
	return page.evaluate(() => {
		const scope = (globalThis as unknown as { document: Document }).document;
		const of = (selector: string): Box => {
			const node = scope.querySelector(selector);
			if (node === null) throw new Error(`the desk drew no ${selector} to measure`);
			return node.getBoundingClientRect();
		};
		const list = scope.getElementById("board-desk-list");
		const read = scope.getElementById("board-desk-read");
		if (list === null || read === null) throw new Error("the desk drew no columns to measure");
		return {
			list: list.getBoundingClientRect(),
			read: read.getBoundingClientRect(),
			cap: of("#board-desk-list .bf-section__cap"),
			head: of("#board-desk-read .board-desk__head"),
			body: of("#board-desk-read .board-desk__said .board-mail__whole"),
			facts: of("#board-desk-read .board-desk__said .board-desk__facts"),
			paths: scope.querySelectorAll("#board-desk-read .board-desk__paths li").length,
		};
	});
}

let board: BoardBrowser;
let bus = "";

describe.skipIf(CHROME === undefined)("the desk's geometry, over a real bus", () => {
	beforeAll(async () => {
		bus = mkdtempSync(join(tmpdir(), "pi-board-desk-pane-"));
		const now = clock.now();
		for (const session of [LEAD, CORE]) {
			writeBusRecord(bus, { id: idOf(session), label: session.label, lastSeen: now });
		}
		// One ask about a card the fixture seeds, naming three files, so the pane has a body and a register.
		await landMessage(
			bus,
			filedAt(now, {
				id: "m-about",
				to: idOf(CORE),
				toLabel: CORE.label,
				kind: "ask",
				key: "about",
				about: "#3",
				paths: FILES,
				text: "does the retry loop drain the queue before the removal path runs?",
			}),
			now - 20_000,
		);
		// A second message about the same card, so the thread holds two rows.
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
			now - 18_000,
		);
		// The uncarded mail: a second row, and the one the list must draw beside the first on a wide screen.
		for (let index = 0; index < 2; index += 1) {
			await landMessage(
				bus,
				filedAt(now, {
					id: `m-fill-${String(index).padStart(2, "0")}`,
					to: idOf(CORE),
					toLabel: CORE.label,
					text: "the gateway dropped three connections in a row",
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
		"draws two columns, and the reading one is the wider",
		async () => {
			const page = await desk(await board.reuse());
			const box = await boxes(page);
			expect(box.read.width).toBeGreaterThan(box.list.width);
			// The list opens at the desk's own edge and the pane takes the rest of it.
			expect(box.list.right).toBeLessThanOrEqual(box.read.left + 1);
		},
		CASE_MS,
	);

	test(
		"puts the list's cap and the pane's head on one line",
		async () => {
			const page = await desk(await board.reuse());
			const box = await boxes(page);
			// One caption box, so a frame or a scroll cannot move one head against the other.
			expect(Math.abs(box.cap.top - box.head.top)).toBeLessThan(1);
			expect(Math.abs(box.cap.height - box.head.height)).toBeLessThan(1);
		},
		CASE_MS,
	);

	test(
		"draws a message as one row, with its register under the text",
		async () => {
			const page = await desk(await board.reuse());
			const box = await boxes(page);
			// The text takes the pane's whole width: no measure caps it, which is the person's ruling.
			expect(box.body.width).toBeGreaterThan(box.read.width * 0.6);
			// The register is under the text rather than beside it, and every file it named is printed.
			expect(box.facts.top).toBeGreaterThanOrEqual(box.body.bottom - 1);
			expect(box.paths).toBe(3);
			expect(await page.textContent("#board-desk-read .board-desk__facts")).not.toContain("+2");
		},
		CASE_MS,
	);

	test(
		"gives a wide screen a second card column, and never a third",
		async () => {
			const page = await desk(await board.reuse());
			// The list's own width is the breakpoint's other face: 22rem of one card column, 44rem of two, and
			// never a third however wide the window gets — the pane beside it must stay the wider column.
			const listWidth = async (): Promise<number> =>
				page.evaluate(() => {
					const list = (globalThis as unknown as { document: Document }).document.getElementById("board-desk-list");
					return list === null ? -1 : Math.round(list.getBoundingClientRect().width);
				});
			const narrow = await listWidth();
			expect(narrow).toBeGreaterThan(300);
			expect(narrow).toBeLessThan(400);
			// The width is the measure, not a clock: the viewport grows, and the list's own box follows it.
			await page.setViewportSize({ width: 1700, height: 900 });
			await page.waitForFunction(
				(was: number) => {
					const list = (globalThis as unknown as { document: Document }).document.getElementById("board-desk-list");
					return list !== null && Math.round(list.getBoundingClientRect().width) > was + 100;
				},
				narrow,
				{ timeout: 10_000 },
			);
			const wide = await listWidth();
			expect(wide).toBeGreaterThan(650);
			expect(wide).toBeLessThan(760);
			await page.setViewportSize({ width: 2400, height: 900 });
			await page.waitForFunction(
				() => {
					const list = (globalThis as unknown as { document: Document }).document.getElementById("board-desk-list");
					return list !== null && Math.round(list.getBoundingClientRect().width) === 704;
				},
				undefined,
				{ timeout: 10_000 },
			);
			// A third card column would take the list past 44rem, and the index would outgrow its pane.
			expect(await listWidth()).toBe(wide);
		},
		CASE_MS,
	);
});
