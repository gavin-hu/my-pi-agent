/**
 * What the Team tab's two mail numbers count, over a real bus.
 *
 * The Agents column counts each session's untold files and the Waiting pane counts the debts another
 * session still owes — two nouns, so a case here drives the shipped page over mail files rather than
 * over rows a stub hands it. A stub cannot show that a delivered event stays news while an unanswered
 * ask becomes a row, and only the files can.
 *
 * The seats: the bus's records name the page's lead, so the column's first card is the page.
 *
 * Nothing here registers `session-bus`: the records and inboxes are files its peers wrote, which
 * is the state a repository is in with the extension switched off, and the tab counts them
 * anyway because the roster reads them as files. `dependencies.test.ts` holds the graph half of
 * that fact — no entry but the bus's own reaches `lib/record/session/layout.ts` — so a static import put
 * back would fail there rather than only costing a start.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright-core";
import { makeClock } from "../../../../../test/helpers/clock.ts";
import { CORE, LEAD, seedWorkingBoard } from "../../../../../test/helpers/board-fixture.ts";
import { landMessage, writeBusRecord } from "../../../../../test/helpers/bus.ts";
import {
	awaitFrame,
	BOARD_CHROME as CHROME,
	BOARD_PAINT_MS as PAINT_MS,
	type BoardBrowser,
	frames,
	openBoardBrowser,
} from "../../../../../test/helpers/board-browser.ts";
import type { BusMessage } from "@gavin-hu/pi-bytefly/lib/record/session/mail.ts";
import { storedName } from "@gavin-hu/pi-bytefly/lib/record/session/layout.ts";

/** A fixed clock: the queue is ordered by arrival, and a wall clock would reorder it. */
const clock = makeClock(1_760_000_000_000);

/** How long a case that boots a page over a real bus may take. */
const CASE_MS = 30_000;

const PEER = { id: "s-peer", label: "billing-peer" } as const;

/** The id a session is filed under on the bus; `Actor.id` is optional only for the person. */
const idOf = (actor: { id?: string; label: string }): string => actor.id ?? actor.label;

/** The session the file names a recipient for, when the file and the inbox disagree. */
const message = (fields: Partial<BusMessage> & { id: string; to: string; toLabel: string }): BusMessage => ({
	...fields,
	from: fields.from ?? idOf(LEAD),
	fromLabel: fields.fromLabel ?? LEAD.label,
	kind: fields.kind ?? "message",
	text: fields.text ?? "hello",
	at: fields.at ?? clock.now() - 60_000,
});

/** The running total on a card's mail chip, or 0 when the card carries none. */
async function cardMail(page: Page, label: string): Promise<number> {
	const text = await page.textContent(
		`#board-fleet .board-agent:has(.board-agent__name:text-is("${label}")) .board-agent__mail`,
	);
	const counted = /^(\d+)/.exec(text ?? "");
	return counted === null ? 0 : Number(counted[1]);
}

/** The word on a card's unreadable-file chip, or "" when the card carries none. */
async function cardRefused(page: Page, label: string): Promise<string> {
	const chips =
		(await page.textContent(
			`#board-fleet .board-agent:has(.board-agent__name:text-is("${label}")) .board-agent__chips`,
		)) ?? "";
	const refused = /(\d+ unreadable files?)/.exec(chips);
	return refused === null ? "" : refused[1];
}

/** The line the Waiting pane prints for the mail files this build cannot parse. */
async function refusedLine(page: Page): Promise<string> {
	return ((await page.textContent("#board-team [data-pane=waiting] .board-team__empty")) ?? "").trim();
}

/** Every sentence the Waiting pane prints under its rows: the refused files, and the mail nobody holds. */
async function paneLines(page: Page): Promise<string[]> {
	return page.$$eval("#board-team [data-pane=waiting] .board-team__empty", (nodes) =>
		Array.from(nodes as ArrayLike<{ textContent: string | null }>, (node) => (node.textContent ?? "").trim()),
	);
}

/** The number in one column's or pane's caption, as the page paints it. */
async function headCount(page: Page, selector: string): Promise<string> {
	return (await page.textContent(`${selector} .bf-section__count`)) ?? "";
}

/** The recipients the Waiting pane names, in the order it draws them. */
async function waitingTo(page: Page): Promise<string[]> {
	return page.$$eval("#board-team [data-pane=waiting] .board-mail__to", (nodes) =>
		Array.from(nodes as ArrayLike<{ textContent: string | null }>, (node) => node.textContent ?? ""),
	);
}

let board: BoardBrowser;
let bus = "";

describe.skipIf(CHROME === undefined)("the Team tab's mail, over a real bus", () => {
	beforeAll(async () => {
		bus = mkdtempSync(join(tmpdir(), "pi-board-mail-"));
		const now = clock.now();
		writeBusRecord(bus, { id: idOf(LEAD), label: LEAD.label, lastSeen: now });
		writeBusRecord(bus, { id: idOf(CORE), label: CORE.label, lastSeen: now });
		writeBusRecord(bus, { id: PEER.id, label: PEER.label, lastSeen: now });
		// One broadcast to all three — one file per inbox, one id — and one handoff to one session.
		for (const session of [LEAD, CORE, PEER]) {
			await landMessage(
				bus,
				message({
					id: "m-bcast",
					to: idOf(session),
					toLabel: session.label,
					kind: "event",
					text: "the gateway is back",
				}),
				now - 60_000,
			);
		}
		await landMessage(
			bus,
			message({ id: "m-hand", to: idOf(CORE), toLabel: CORE.label, kind: "handoff" }),
			now - 30_000,
		);
		board = await openBoardBrowser({ now: clock.now, seed: seedWorkingBoard, bus });
	}, CASE_MS);

	afterAll(async () => {
		await board?.close();
		rmSync(bus, { recursive: true, force: true });
	}, CASE_MS);

	test(
		"counts every untold file on its card and draws only what is owed in the queue",
		async () => {
			const page = await board.reuse();
			// Each card counts what waits for it: the broadcast copy plus, for the handoff's recipient, one more.
			expect(await cardMail(page, LEAD.label)).toBe(1);
			expect(await cardMail(page, CORE.label)).toBe(2);
			expect(await cardMail(page, PEER.label)).toBe(1);
			// The broadcast was delivered to three readers who still answer, so it is news and no row;
			// the handoff is a debt, and it names the one session that owes it.
			expect(await headCount(page, "#board-team [data-pane=waiting] .bf-section__cap")).toBe("1");
			expect(await waitingTo(page)).toEqual([CORE.label]);
		},
		CASE_MS,
	);

	test(
		"counts only the mail the queue can read",
		async () => {
			// A file this build cannot read is mail for a newer build: `session inbox` names it rather
			// than deleting it, and the queue skips it. A card that counted it would promise its reader
			// mail that no row explains and no read clears.
			writeFileSync(join(bus, "mail", storedName(PEER.id), "1799999999999-unreadable.json"), "{ this is not a message");
			const page = await board.reuse();
			expect(await cardMail(page, PEER.label)).toBe(1);
		},
		CASE_MS,
	);

	test(
		"says the file exists, without counting it as mail",
		async () => {
			// The half #605 left: the count is right, and nothing on the page said the file was
			// there. The chip names no number of messages, the line under the queue names the file,
			// and both sit beside a count that still says one.
			writeFileSync(
				join(bus, "mail", storedName(idOf(LEAD)), "1799999999997-unreadable.json"),
				"{ and neither is this",
			);
			const page = await board.reuse();
			expect(await cardMail(page, PEER.label)).toBe(1);
			expect(await cardRefused(page, PEER.label)).toBe("1 unreadable file");
			expect(await refusedLine(page)).toContain("1799999999997-unreadable.json");
		},
		CASE_MS,
	);

	test(
		"names the inbox's owner rather than the label the file carries",
		async () => {
			// An inbox belongs to one session id, and a row is resolved by the recipient's id; a pane that
			// believed the file's own `toLabel` would name somebody the card does not count, so one debt
			// would read as waiting for a session holding nothing.
			await landMessage(
				bus,
				message({ id: "m-drift", kind: "ask", key: "drift", to: idOf(CORE), toLabel: PEER.label }),
				clock.now() - 10_000,
			);
			const page = await board.reuse();
			expect(await waitingTo(page)).toContain(CORE.label);
			expect(await waitingTo(page)).not.toContain(PEER.label);
		},
		CASE_MS,
	);

	test(
		"leaves a copy nobody holds out of the queue, and names it under the rows",
		async () => {
			// An inbox whose record the bus pruned: the file is still on disk and no session can read it
			// again. The pane drew it as a `nobody to read` row that spent one of its six slots, and the
			// bus's own `Unheld` scope is where a person ends it (#1491).
			await landMessage(
				bus,
				message({ id: "m-pruned", to: "s-pruned", toLabel: "ops-pruned", kind: "ask" }),
				clock.now() - 15_000,
			);
			const page = await board.reuse();
			expect(await waitingTo(page)).not.toContain("ops-pruned");
			// The caption counts the rows the pane drew, and the row that is not drawn is not one of them.
			const rows = await page.$$eval("#board-team [data-pane=waiting] .bf-row", (nodes) => nodes.length);
			expect(Number(await headCount(page, "#board-team [data-pane=waiting] .bf-section__cap"))).toBe(rows);
			expect(await paneLines(page)).toContain("1 message in an inbox nobody holds \u2014 /mails \u00b7 Unheld ends it");
		},
		CASE_MS,
	);

	test(
		"settles a debt when a reply names the ask, by its key or by its id",
		async () => {
			// The bus's own rule, drawn: an answer names the ask it answers, so the row leaves the pane
			// without anybody deleting a file — the file stays, and it is news on the recipient's card.
			const asked = message({ id: "m-ask", kind: "ask", key: "ask-key", to: idOf(CORE), toLabel: CORE.label });
			await landMessage(bus, asked, clock.now() - 20_000);
			const before = await board.reuse();
			expect(await waitingTo(before)).toContain(CORE.label);
			const head = await headCount(before, "#board-team [data-pane=waiting] .bf-section__cap");
			await landMessage(
				bus,
				message({ id: "m-reply", to: idOf(CORE), toLabel: CORE.label, replyTo: "ask-key" }),
				clock.now() - 5_000,
			);
			const after = await board.reuse();
			expect(Number(await headCount(after, "#board-team [data-pane=waiting] .bf-section__cap"))).toBe(Number(head) - 1);
		},
		CASE_MS,
	);

	test(
		"a row a reader presses opens its message where they are, and a frame leaves it open",
		async () => {
			const page = await board.reuse();
			// The tab the rows live on: the queue is drawn in the mails column, and a press needs it visible.
			await page.click("#board-view-mails");
			await page.waitForSelector("#board-team [data-pane=waiting] .board-mail", { timeout: PAINT_MS });
			const id = await page.getAttribute("#board-team [data-pane=waiting] .board-mail", "data-mail");
			expect(id).toBeTruthy();
			const row = `#board-team [data-mail="${String(id)}"]`;
			// The row the reader pressed is the row that opens: the whole body lands under it, not in a dialog.
			await page.click(row);
			await page.waitForSelector(`${row} .board-mail__open`, { timeout: PAINT_MS });
			expect(await page.getAttribute(row, "aria-expanded")).toBe("true");
			// A frame that rebuilds the pane re-opens it: the open id is the board's, not a class the paint eats.
			await landMessage(
				bus,
				message({ id: "m-while-open", to: idOf(CORE), toLabel: CORE.label, kind: "handoff" }),
				clock.now() - 1_000,
			);
			await awaitFrame(page, { after: (await frames(page)) - 1 });
			await page.waitForSelector(`${row} .board-mail__open`, { timeout: PAINT_MS });
			// And a second press folds it.
			await page.click(row);
			await page.waitForFunction(
				(selector) =>
					(globalThis as unknown as { document: { querySelector(s: string): unknown } }).document.querySelector(
						selector,
					) === null,
				`${row} .board-mail__open`,
				{ timeout: PAINT_MS },
			);
		},
		CASE_MS,
	);
});
