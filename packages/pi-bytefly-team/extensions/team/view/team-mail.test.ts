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

/** One element's text, or "" when the page draws none: `page.textContent` would wait a row out. */
async function drawnText(page: Page, selector: string): Promise<string> {
	return (
		(
			await page.$$eval(selector, (nodes) =>
				Array.from(nodes as ArrayLike<{ textContent: string | null }>, (node) => (node.textContent ?? "").trim()),
			)
		)[0] ?? ""
	);
}

/** The line the desk prints for the mail files this build cannot parse. */
async function refusedLine(page: Page): Promise<string> {
	return drawnText(page, "#board-desk-list .board-team__empty");
}

/** Every sentence the desk prints under its rows: the refused files, the cap, and the mail nobody holds. */
async function paneLines(page: Page): Promise<string[]> {
	return page.$$eval("#board-desk-list .board-team__empty", (nodes) =>
		Array.from(nodes as ArrayLike<{ textContent: string | null }>, (node) => (node.textContent ?? "").trim()),
	);
}

/** The number in one column's or pane's caption, as the page paints it. */
async function headCount(page: Page, selector: string): Promise<string> {
	return (await page.textContent(`${selector} .bf-section__count`)) ?? "";
}

/** The recipients the list names, in the order it draws them. */
async function waitingTo(page: Page): Promise<string[]> {
	return page.$$eval("#board-desk-list .board-mail__to", (nodes) =>
		Array.from(nodes as ArrayLike<{ textContent: string | null }>, (node) => node.textContent ?? ""),
	);
}

/** One row's own debt chip, or "" when it owes nothing. */
async function owedChip(page: Page, id: string): Promise<string> {
	return drawnText(page, `#board-desk-list [data-mail="${id}"] .bf-tag`);
}

/** The message pane's own recipient line: the one place a single-recipient row is named. */
async function readTo(page: Page): Promise<string> {
	return drawnText(page, "#board-desk-read .board-mail__to");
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
		"counts every untold file on its card and lists each send once",
		async () => {
			const page = await board.reuse();
			// Each card counts what waits for it: the broadcast copy plus, for the handoff's recipient, one more.
			expect(await cardMail(page, LEAD.label)).toBe(1);
			expect(await cardMail(page, CORE.label)).toBe(2);
			expect(await cardMail(page, PEER.label)).toBe(1);
			// The desk lists what arrived — news too — newest first: the handoff, then the broadcast, whose
			// three inboxes are one row naming them all.
			expect(await headCount(page, "#board-desk-list .bf-section__cap")).toBe("2");
			// A row names its recipient unless the message is this reader's alone: the desk draws the bus, so the
			// handoff to one session says who, and the broadcast says how many it reached.
			expect(await waitingTo(page)).toEqual([CORE.label, "all (3)"]);
			const rows = await page.$$eval("#board-desk-list .board-mail", (nodes) => nodes.length);
			expect(rows).toBe(2);
		},
		CASE_MS,
	);

	test(
		"walks the column h and l put the reader in, and w opens the roster",
		async () => {
			// The pair the keys sheet promises: h and l move focus between the desk's columns, and j and k
			// must follow the focus rather than always walking the mails. A reader in the cards column walks
			// the cards, and the mails column follows the press.
			const page = await board.reuse();
			await page.click("#board-view-mails");
			await page.waitForSelector("#board-view-panel-mails:not([hidden])", { timeout: PAINT_MS });
			await page.waitForSelector("#board-desk-list .board-mail", { timeout: PAINT_MS });
			// l enters the mails column at the row the desk is on; j moves the selection down it.
			await page.keyboard.press("l");
			const first = await page.getAttribute('#board-desk-list [aria-selected="true"]', "data-mail");
			await page.keyboard.press("j");
			await page.waitForFunction(
				(was: string) => {
					const document = (
						globalThis as unknown as {
							document: { querySelector(selector: string): { getAttribute(name: string): string | null } | null };
						}
					).document;
					const row = document.querySelector('#board-desk-list [aria-selected="true"]');
					return row !== null && row.getAttribute("data-mail") !== was;
				},
				first ?? "",
				{ timeout: PAINT_MS },
			);
			// h goes back to the cards column, where j presses a card and the mails column narrows to it.
			await page.keyboard.press("h");
			const focused = await page.evaluate(() => {
				const active = (globalThis as unknown as { document: { activeElement: { className?: string } | null } })
					.document.activeElement;
				return active === null || active.className === undefined ? "" : active.className;
			});
			expect(focused).toContain("board-desk__who-toggle");
			await page.keyboard.press("j");
			await page.waitForSelector('#board-desk-cards .board-desk__card-row[aria-pressed="true"]', { timeout: PAINT_MS });
			await page.waitForSelector("#board-desk-list .board-mail__group", { timeout: PAINT_MS });
			// The toggle opens the sessions; Esc closes the list it opened rather than the message.
			await page.click("#board-desk-cards .board-desk__who-toggle");
			await page.waitForSelector("#board-desk-cards .board-desk__who-row", { timeout: PAINT_MS });
			await page.keyboard.press("Escape");
			await page.waitForSelector("#board-desk-cards .board-desk__who-row", { state: "detached", timeout: PAINT_MS });
			// w opens the same roster sheet the here button opens, and Esc gives it back.
			await page.keyboard.press("w");
			await page.waitForSelector("#board-roster-sheet:not([hidden])", { timeout: PAINT_MS });
			expect(await page.getAttribute("#board-presence", "aria-expanded")).toBe("true");
			await page.keyboard.press("Escape");
			await page.waitForSelector("#board-roster-sheet", { state: "hidden", timeout: PAINT_MS });
			// Leave the tab as the case found it: every card, and the works in front. `reuse()` reloads the
			// address this tab is on, so a card left pressed would open the next case narrowed to it.
			await page.click('#board-desk-cards .board-desk__card-row[data-card="all"]');
			await page.click("#board-view-works");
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
			// An inbox belongs to one session id, and a row is resolved by the recipient's id; a desk that
			// believed the file's own `toLabel` would name somebody the card does not count, so one message
			// would read as addressed to a session holding nothing.
			await landMessage(
				bus,
				message({ id: "m-drift", kind: "ask", key: "drift", to: idOf(CORE), toLabel: PEER.label }),
				clock.now() - 10_000,
			);
			const page = await board.reuse();
			await page.click("#board-view-mails");
			await page.click('#board-desk-list [data-mail="m-drift"]');
			await page.waitForSelector("#board-desk-read .board-mail__whole", { timeout: PAINT_MS });
			expect(await readTo(page)).toBe(CORE.label);
			expect(await readTo(page)).not.toBe(PEER.label);
		},
		CASE_MS,
	);

	test(
		"leaves a copy nobody holds out of the list, and names it under the rows",
		async () => {
			// An inbox whose record the bus pruned: the file is still on disk and no session can read it
			// again. The desk draws no row for it — nobody can answer it — and the bus's own `Unheld`
			// scope is where a person ends it (#1491).
			await landMessage(
				bus,
				message({ id: "m-pruned", to: "s-pruned", toLabel: "ops-pruned", kind: "ask" }),
				clock.now() - 15_000,
			);
			const page = await board.reuse();
			// A case inherits the address the tab is on, and another may have left a card pressed: read the desk
			// as every card, which is the state this case is about.
			await page.click("#board-view-mails");
			await page.click('#board-desk-cards .board-desk__card-row[data-card="all"]');
			// The prune lands while the tab is booting, and a frame may still be in flight: wait for the foot
			// that names the unheld mail before counting, so the case reads one settled frame.
			await page.waitForFunction(
				() => {
					const document = (globalThis as unknown as { document: { body: { textContent: string | null } | null } })
						.document;
					return (document.body?.textContent ?? "").includes("nobody holds");
				},
				undefined,
				{ timeout: PAINT_MS },
			);
			expect(await waitingTo(page)).not.toContain("ops-pruned");
			// The caption counts the rows the list drew, and the row that is not drawn is not one of them.
			const rows = await page.$$eval("#board-desk-list .board-mail", (nodes) => nodes.length);
			expect(Number(await headCount(page, "#board-desk-list .bf-section__cap"))).toBe(rows);
			expect(await paneLines(page)).toContain("1 message in an inbox nobody holds \u2014 /mails \u00b7 Unheld ends it");
		},
		CASE_MS,
	);

	test(
		"settles a debt when a reply names the ask, by its key or by its id",
		async () => {
			// The bus's own rule, drawn: an answer names the ask it answers, so the row stops owing without
			// anybody deleting a file — the message stays in the list, and its chip is what leaves.
			const asked = message({ id: "m-ask", kind: "ask", key: "ask-key", to: idOf(CORE), toLabel: CORE.label });
			await landMessage(bus, asked, clock.now() - 20_000);
			const before = await board.reuse();
			expect(await owedChip(before, "m-ask")).toBe("owes an answer");
			await landMessage(
				bus,
				message({ id: "m-reply", to: idOf(CORE), toLabel: CORE.label, replyTo: "ask-key" }),
				clock.now() - 5_000,
			);
			const after = await board.reuse();
			expect(await owedChip(after, "m-ask")).toBe("");
		},
		CASE_MS,
	);

	test(
		"a row a reader presses opens its message beside the list, and a frame leaves it open",
		async () => {
			const page = await board.reuse();
			// The tab the rows live on: the desk is the mails panel's whole body, and a press needs it visible.
			await page.click("#board-view-mails");
			await page.waitForSelector("#board-desk-list .board-mail", { timeout: PAINT_MS });
			const id = await page.getAttribute("#board-desk-list .board-mail", "data-mail");
			expect(id).toBeTruthy();
			const row = `#board-desk-list [data-mail="${String(id)}"]`;
			// The row a reader presses is the one the message pane holds: the whole body, at the desk's
			// measure, not in a dialog and not folded under the row.
			await page.click(row);
			await page.waitForSelector("#board-desk-read .board-mail__whole", { timeout: PAINT_MS });
			expect(await page.getAttribute(row, "aria-selected")).toBe("true");
			// The selection is the address, so the message a reader is on is the message a link names.
			expect(new URL(page.url()).searchParams.get("id")).toBe(String(id));
			// A frame rebuilds the list without taking it away: the id is the board's, not a class the paint eats.
			await landMessage(
				bus,
				message({ id: "m-while-open", to: idOf(CORE), toLabel: CORE.label, kind: "handoff" }),
				clock.now() - 1_000,
			);
			await awaitFrame(page, { after: (await frames(page)) - 1 });
			await page.waitForSelector("#board-desk-read .board-mail__whole", { timeout: PAINT_MS });
			expect(await page.getAttribute(row, "aria-selected")).toBe("true");
			// And Escape puts the desk back on its list, which is the one place the narrow layout can go.
			await page.keyboard.press("Escape");
			await page.waitForFunction(
				() => (globalThis as unknown as { location: { search: string } }).location.search.includes("id=") === false,
				undefined,
				{ timeout: PAINT_MS },
			);
		},
		CASE_MS,
	);
});
