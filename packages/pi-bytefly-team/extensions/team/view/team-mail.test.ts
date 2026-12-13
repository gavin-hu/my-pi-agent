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
			// The rows are the mails panel's, and a case that inherits the works tab cannot see them.
			await page.click("#board-view-mails");
			// Each card counts what waits for it: the broadcast copy plus, for the handoff's recipient, one more.
			expect(await cardMail(page, LEAD.label)).toBe(1);
			expect(await cardMail(page, CORE.label)).toBe(2);
			expect(await cardMail(page, PEER.label)).toBe(1);
			// The desk lists threads, and this bus holds one that no card names: the handoff and the broadcast
			// are two messages of one thread, drawn as one row.
			expect(await headCount(page, "#board-desk-list .bf-section__cap")).toBe("1 thread");
			// A thread drawn is the only one, and the pane under it names each message's recipients: the
			// handoff to one session says who, and the broadcast says how many it reached.
			await page.waitForSelector("#board-desk-read .board-mail__to", { timeout: PAINT_MS });
			expect(await readTo(page)).toContain(CORE.label);
			const rows = await page.$$eval("#board-desk-list .board-desk__thread", (nodes) => nodes.length);
			expect(rows).toBe(1);
		},
		CASE_MS,
	);

	test(
		"walks the column h and l put the reader in, and w opens the roster",
		async () => {
			// The pair the keys sheet promises: h and l move focus between the desk's columns, and j and k
			// must follow the focus rather than always walking the mails. Two threads, so a step has somewhere
			// to go: the carded one this message names, and the uncarded bucket the rest of the bus sits in.
			await landMessage(
				bus,
				message({ id: "m-walk", about: "#3", to: idOf(CORE), toLabel: CORE.label, kind: "event" }),
				clock.now() - 2_000,
			);
			const page = await board.reuse();
			await page.click("#board-view-mails");
			await page.waitForSelector("#board-view-panel-mails:not([hidden])", { timeout: PAINT_MS });
			await page.waitForSelector("#board-desk-list .board-desk__thread", { timeout: PAINT_MS });
			// l enters the reading column; j walks the threads from wherever the focus is, and the pane follows.
			await page.keyboard.press("l");
			const first = await page.getAttribute('#board-desk-list [aria-selected="true"]', "data-thread");
			await page.keyboard.press("j");
			await page.waitForFunction(
				(was: string) => {
					const document = (
						globalThis as unknown as {
							document: { querySelector(selector: string): { getAttribute(name: string): string | null } | null };
						}
					).document;
					const row = document.querySelector('#board-desk-list [aria-selected="true"]');
					return row !== null && row.getAttribute("data-thread") !== was;
				},
				first ?? "",
				{ timeout: PAINT_MS },
			);
			// h goes back to the list, which is entered at the row the reader is on.
			await page.keyboard.press("h");
			const focused = await page.evaluate(() => {
				const active = (globalThis as unknown as { document: { activeElement: { className?: string } | null } })
					.document.activeElement;
				return active === null || active.className === undefined ? "" : active.className;
			});
			expect(focused).toContain("board-desk__thread");
			await page.keyboard.press("j");
			await page.waitForSelector('#board-desk-list .board-desk__thread[aria-selected="true"]', { timeout: PAINT_MS });
			// The pane follows the step: the thread it reads is the row the list selected.
			const walked = await page.getAttribute(
				'#board-desk-list .board-desk__thread[aria-selected="true"]',
				"data-thread",
			);
			// The pane names the thread it reads by the card's ref, and the uncarded thread by its own word.
			expect(await page.textContent("#board-desk-read .board-desk__head")).toContain(
				walked === "none" ? "no card" : "#" + String(walked),
			);
			// w opens the same roster sheet the here button opens, and Esc gives it back.
			await page.keyboard.press("w");
			await page.waitForSelector("#board-roster-sheet:not([hidden])", { timeout: PAINT_MS });
			expect(await page.getAttribute("#board-presence", "aria-expanded")).toBe("true");
			await page.keyboard.press("Escape");
			await page.waitForSelector("#board-roster-sheet", { state: "hidden", timeout: PAINT_MS });
			// Leave the tab as the case found it: no thread pinned, and the works in front. Escape drops the
			// address's card, and `reuse()` reloads the address this tab is on.
			await page.keyboard.press("Escape");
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
			// The message names no card, so it is a row of the uncarded thread: the pane is where its recipient
			// is named, and the id a file claims is not the name the bus resolves it to.
			await page.click('#board-desk-list [data-thread="none"]');
			await page.waitForSelector("#board-desk-read .board-mail__whole", { timeout: PAINT_MS });
			const names = await page.$$eval("#board-desk-read .board-mail__to", (nodes) =>
				Array.from(nodes as ArrayLike<{ textContent: string | null }>, (node) => (node.textContent ?? "").trim()),
			);
			expect(names).toContain(CORE.label);
			expect(names).not.toContain(PEER.label);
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
			// A case inherits the address the tab is on, and another may have left a thread pinned: Escape drops
			// it, which is the state this case is about.
			await page.click("#board-view-mails");
			await page.keyboard.press("Escape");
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
			// The caps count the rows the list drew, section by section, and the row that is not drawn is not one.
			const rows = await page.$$eval("#board-desk-list .board-desk__thread", (nodes) => nodes.length);
			const caps = await page.$$eval("#board-desk-list .bf-section__cap .bf-section__count", (nodes) =>
				nodes.map((node) => node.textContent ?? ""),
			);
			expect(caps.reduce((sum, text) => sum + Number(text.split(" ")[0] ?? 0), 0)).toBe(rows);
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
			// The debt lines the pane prints: the ask's own is one of them.
			const owed = async (page: Page): Promise<number> =>
				page.$$eval("#board-desk-read .board-mail__debt", (nodes) => nodes.length);
			const askedLines = await owed(before);
			expect(askedLines).toBeGreaterThan(0);
			await landMessage(
				bus,
				message({ id: "m-reply", to: idOf(CORE), toLabel: CORE.label, replyTo: "ask-key" }),
				clock.now() - 5_000,
			);
			const after = await board.reuse();
			// The answer names the ask, so one debt line leaves the thread: nobody deleted a file, and the
			// message that answered is drawn with the rest.
			expect(await owed(after)).toBe(askedLines - 1);
		},
		CASE_MS,
	);

	test(
		"a row a reader presses opens its message beside the list, and a frame leaves it open",
		async () => {
			const page = await board.reuse();
			// The tab the rows live on: the desk is the mails panel's whole body, and a press needs it visible.
			await page.click("#board-view-mails");
			await page.waitForSelector("#board-desk-list .board-desk__thread", { timeout: PAINT_MS });
			const key = await page.getAttribute("#board-desk-list .board-desk__thread", "data-thread");
			expect(key).toBeTruthy();
			const row = `#board-desk-list [data-thread="${String(key)}"]`;
			// The thread a reader presses is the one the pane reads: the whole thread, one message a row.
			await page.click(row);
			await page.waitForSelector("#board-desk-read .board-desk__said", { timeout: PAINT_MS });
			expect(await page.getAttribute(row, "aria-selected")).toBe("true");
			// The selection is the address, so the thread a reader is on is the thread a link names.
			expect(new URL(page.url()).searchParams.get("card")).toBe(String(key));
			// A frame rebuilds the list without taking it away: the key is the board's, not a class the paint eats.
			await landMessage(
				bus,
				message({ id: "m-while-open", to: idOf(CORE), toLabel: CORE.label, kind: "handoff" }),
				clock.now() - 1_000,
			);
			await awaitFrame(page, { after: (await frames(page)) - 1 });
			await page.waitForSelector("#board-desk-read .board-desk__said", { timeout: PAINT_MS });
			expect(await page.getAttribute(row, "aria-selected")).toBe("true");
			// And Escape gives the pin up, so a link cannot leave a reader on one thread with no way back.
			await page.keyboard.press("Escape");
			await page.waitForFunction(
				() => (globalThis as unknown as { location: { search: string } }).location.search.includes("card=") === false,
				undefined,
				{ timeout: PAINT_MS },
			);
		},
		CASE_MS,
	);
});
