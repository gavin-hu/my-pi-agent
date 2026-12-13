/**
 * One rule, three surfaces: a session is named, never addressed.
 *
 * The frame carries two words for every session — the team's `name` from the board's `standings/`,
 * and the bus record's `label` — and a page that printed whichever word a fragment happened to hold
 * named one session `kate` on a card and `billing-core` in the mail beside it. The Agents column had
 * already settled it (#1059); this suite holds the lane row, the card dialog and the mail rows to the
 * same rule, with the address one hover away because that is what a peer sends to.
 *
 * The fixture states the two words apart, which is the whole of the case: `seedWorkingBoard` writes
 * cards whose owner is an address, and `names` gives that address a team name the way a `standings/`
 * slot would. Nothing here writes a standing: the mapping is what the snapshot would have read.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeClock } from "../../../../../test/helpers/clock.ts";
import { CORE, LEAD, seedWorkingBoard } from "../../../../../test/helpers/board-fixture.ts";
import { landMessage, writeBusRecord } from "../../../../../test/helpers/bus.ts";
import { BOARD_CHROME, type BoardBrowser, openBoardBrowser } from "../../../../../test/helpers/board-browser.ts";
import type { BusMessage } from "@gavin-hu/pi-bytefly/lib/record/session/mail.ts";

/** A fixed clock: the queue is ordered by arrival, and a wall clock would reorder it. */
const clock = makeClock(1_760_000_000_000);

/** How long a case that boots a page over a real bus may take. */
const CASE_MS = 30_000;

/** The name the team calls the session the fixture's cards belong to. */
const NAME = "kate";

/** The address the bus holds for that session, which its cards recorded when they were claimed. */
const ADDRESS = CORE.label;

let board: BoardBrowser;
let bus = "";
/** The card claimed by the team's word alone, with no id, which the hover case below reads. */
let heldByName = "";

describe.skipIf(BOARD_CHROME === undefined)("a session's name, on every surface that prints one", () => {
	beforeAll(async () => {
		bus = mkdtempSync(join(tmpdir(), "pi-board-names-"));
		const now = clock.now();
		writeBusRecord(bus, { id: LEAD.id ?? LEAD.label, label: LEAD.label, lastSeen: now });
		writeBusRecord(bus, { id: CORE.id ?? CORE.label, label: ADDRESS, lastSeen: now });
		const message: BusMessage = {
			id: "m-hand",
			to: CORE.id ?? ADDRESS,
			toLabel: ADDRESS,
			from: LEAD.id ?? LEAD.label,
			fromLabel: LEAD.label,
			kind: "handoff",
			text: "the gateway is yours",
			at: now - 60_000,
		};
		await landMessage(bus, message, now - 60_000);
		board = await openBoardBrowser({
			now: clock.now,
			seed: async (store, at) => {
				await seedWorkingBoard(store, at);
				// One card claimed by the team's word alone, and no id: the shape the page cannot resolve by
				// identity, so its own word is the name and the address lives only on the row (#1085).
				const card = await store.create({ title: "Claimed by name", paths: ["src/named"] }, LEAD, at);
				const claimed = await store.mutate(card.id, { kind: "claim" }, { label: NAME }, at);
				if (!claimed.ok) throw new Error(claimed.error);
				heldByName = card.id;
			},
			roster: () => [
				{ id: LEAD.id ?? LEAD.label, label: LEAD.label, mode: "tui", lastSeen: now, mail: 0 },
				{ id: CORE.id ?? ADDRESS, label: ADDRESS, mode: "tui", lastSeen: now, mail: 1 },
			],
			names: new Map([[ADDRESS, NAME]]),
			bus,
		});
	}, CASE_MS);

	afterAll(async () => {
		await board?.close();
		rmSync(bus, { recursive: true, force: true });
	}, CASE_MS);

	test(
		"draws the lane row's holder by the team's name, with the address on the hover",
		async () => {
			const page = await board.reuse();
			await page.waitForSelector("#lane-execute .bf-row .board-row__owner", { timeout: CASE_MS });
			expect(await page.textContent("#lane-execute .bf-row .board-row__owner")).toBe(NAME);
			expect(await page.getAttribute("#lane-execute .bf-row .board-row__owner", "title")).toBe(
				`Addressed as ${ADDRESS} on the bus.`,
			);
		},
		CASE_MS,
	);

	test(
		"keeps the address on the hover when the card recorded the team's word alone",
		async () => {
			// The same two words, on a card that recorded only the name and no id: the comparison is the
			// one `nameOf` and `addressOf` make on the row, not on the card.
			const page = await board.reuse();
			const owner = `[data-card="${heldByName}"] .board-row__owner`;
			await page.waitForSelector(owner, { timeout: CASE_MS });
			expect(await page.textContent(owner)).toBe(NAME);
			expect(await page.getAttribute(owner, "title")).toBe(`Addressed as ${ADDRESS} on the bus.`);
		},
		CASE_MS,
	);

	test(
		"draws the card dialog's holder the same way",
		async () => {
			const page = await board.reuse();
			await page.waitForSelector("#lane-execute .bf-row__title", { timeout: CASE_MS });
			await page.click("#lane-execute .bf-row__title");
			await page.waitForSelector("#board-card-dialog:not([hidden])", { timeout: CASE_MS });
			expect(await page.textContent("#card-dialog-owner")).toContain(NAME);
			expect(await page.textContent("#card-dialog-owner")).not.toContain(ADDRESS);
			// The address is not lost, it is the hover: the chip is one line and nowrap by design.
			expect(await page.getAttribute("#card-dialog-owner [title]", "title")).toContain(ADDRESS);
			await page.keyboard.press("Escape");
		},
		CASE_MS,
	);

	test(
		"names the mail's recipient by the team's name, and keeps the address on its hover",
		async () => {
			const page = await board.reuse();
			// The desk is inside the hidden Mails tab, so its rows are on the document and not visible: a node
			// that waits for visibility waits forever on the Works tab. The message names no card, so its row is
			// the uncarded thread — `data-thread` is the hook the redesign gave the list, and this bus holds the
			// one message, so the pane's first recipient line is its own.
			await page.waitForSelector('#board-desk-list [data-thread="none"]', { state: "attached", timeout: CASE_MS });
			await page.click("#board-view-mails");
			await page.click('#board-desk-list [data-thread="none"]');
			await page.waitForSelector("#board-desk-read .board-mail__to", { timeout: CASE_MS });
			expect((await page.textContent("#board-desk-read .board-mail__to"))?.trim()).toBe(NAME);
			expect(await page.getAttribute("#board-desk-read .board-mail__to", "title")).toBe(
				`Addressed to ${NAME} (${ADDRESS}).`,
			);
			// The sender has no slot in this fixture, so it keeps the word its record carries: a name is
			// not invented for a session the board's standings say nothing about.
			expect((await page.textContent("#board-desk-read .board-mail__from"))?.trim()).toBe(LEAD.label);
		},
		CASE_MS,
	);
});
