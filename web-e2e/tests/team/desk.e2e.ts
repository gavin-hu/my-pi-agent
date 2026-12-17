/**
 * The Mails desk over a real bus, carrying the retired Chrome suites under
 * packages/pi-bytefly-team/extensions/team/view/: desk-pane.test.ts (4 cases),
 * desk-place.test.ts (2 cases), desk-query.test.ts (5 cases, including the
 * "desk with only unheld mail" describe), and team-mail.test.ts (8 cases).
 *
 * Each case gets its own temp bus directory, board, server and page, all cleaned in
 * `afterEach`; one browser process is shared by the file and closed in `afterAll`.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Browser, expect, type Locator, type Page } from "@playwright/test";
import { storedName } from "@gavin-hu/pi-bytefly/lib/record/session/layout.ts";
import type { BusMessage } from "@gavin-hu/pi-bytefly/lib/record/session/mail.ts";
import { NOW, openTeamBoard, type TeamBoardSession } from "../../fixtures/board.ts";
import { CORE, LEAD, seedWorkingBoard } from "../../fixtures/board-fixture.ts";
import { filedAt, filedBy, landMessage, writeBusRecord } from "../../fixtures/bus.ts";
import { findChrome, launchChrome } from "../../fixtures/chrome.ts";
import { focusedClass } from "../../fixtures/dom.ts";
import { DeskPage } from "../../pages/desk.page.ts";
import { HOOK_TIMEOUT_MS } from "../../playwright.config.ts";

const chrome = findChrome();

/** A fixed clock: the list is ordered by arrival, and a wall clock would reorder it under the case. */
const clock = { now: () => NOW };

/** How long a visible fact the page owes may take to appear. */
const WAIT_MS = 10_000;

/** The id a session is filed under on the bus; `Actor.id` is optional only for the person. */
const idOf = (actor: { id?: string; label: string }): string => actor.id ?? actor.label;

const PEER = { id: "s-peer", label: "billing-peer" } as const;

/** The three files a message names, so the register has more than one line to draw. */
const FILES = [
	"packages/pi-bytefly/lib/record/session/ledger.ts",
	"packages/pi-bytefly/lib/record/session/ledger.test.ts",
	"packages/pi-bytefly/lib/record/session/mail.ts",
];

/** The messages no card names: enough of them that the list is taller than the column it scrolls in. */
const FILL = 24;

/** A body taller than the pane it is read in, so a case can scroll it and watch the scroll survive a frame. */
const LONG = Array.from({ length: 40 }, (_, line) => `the retry loop kept the queue full on pass ${line + 1}`).join("\n");

/** A node's box — the sliver a predicate serialized into the page may name. */
interface Box {
	top: number;
	bottom: number;
	left: number;
	right: number;
	width: number;
	height: number;
}

/** The sliver of the DOM the geometry reads reach, declared because this project's TypeScript has no DOM lib. */
interface Boxed {
	getBoundingClientRect(): Box;
	scrollTop: number;
}

interface Document {
	getElementById(id: string): Boxed | null;
	querySelector(selector: string): Boxed | null;
}

async function boxOf(locator: Locator): Promise<Box> {
	return locator.evaluate((node) => {
		const rect = (node as unknown as { getBoundingClientRect(): Box }).getBoundingClientRect();
		return {
			top: rect.top,
			bottom: rect.bottom,
			left: rect.left,
			right: rect.right,
			width: rect.width,
			height: rect.height,
		};
	});
}

async function deskBoxes(page: Page): Promise<{
	list: Box;
	read: Box;
	cap: Box;
	head: Box;
	body: Box;
	facts: Box;
	paths: number;
}> {
	const desk = new DeskPage(page);
	return {
		list: await boxOf(desk.list()),
		read: await boxOf(desk.read()),
		cap: await boxOf(desk.list().locator(".bf-section__cap").first()),
		head: await boxOf(desk.head()),
		body: await boxOf(desk.saidWhole().first()),
		facts: await boxOf(desk.facts().first()),
		paths: await desk.paths().count(),
	};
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

/** One message as the mail suites file it: from the lead, a minute old, and overridable field by field. */
const message = (fields: Partial<BusMessage> & { id: string; to: string; toLabel: string }): BusMessage => ({
	...fields,
	from: fields.from ?? idOf(LEAD),
	fromLabel: fields.fromLabel ?? LEAD.label,
	kind: fields.kind ?? "message",
	text: fields.text ?? "hello",
	at: fields.at ?? clock.now() - 60_000,
});

/** Narrow the desk from the chrome's one filter, and wait for the list to settle. */
async function filterDesk(page: Page, query: string): Promise<void> {
	await page.keyboard.press("/");
	const dialog = page.locator("#board-filter-dialog");
	await expect(dialog).toBeVisible({ timeout: WAIT_MS });
	await page.locator("#board-filter").fill(query);
	await page.keyboard.press("Escape");
	await expect(dialog).toBeHidden({ timeout: WAIT_MS });
	await expect(page.locator("#board-filter-label")).toHaveText(`filter: ${query}`, { timeout: WAIT_MS });
}

/** The running total on a card's mail chip, or 0 when the card carries none. */
async function cardMail(page: Page, label: string): Promise<number> {
	const text = await page
		.locator(`#board-fleet .board-agent:has(.board-agent__name:text-is("${label}")) .board-agent__mail`)
		.first()
		.textContent({ timeout: WAIT_MS });
	const counted = /^(\d+)/.exec(text ?? "");
	return counted === null ? 0 : Number(counted[1]);
}

/** The word on a card's unreadable-file chip, or "" when the card carries none. */
async function cardRefused(page: Page, label: string): Promise<string> {
	const chips =
		(await page
			.locator(`#board-fleet .board-agent:has(.board-agent__name:text-is("${label}")) .board-agent__chips`)
			.textContent({ timeout: WAIT_MS })) ?? "";
	const refused = /(\d+ unreadable files?)/.exec(chips);
	return refused === null ? "" : refused[1];
}

/** The line the desk prints for the mail files this build cannot parse. */
async function refusedLine(page: Page): Promise<string> {
	return page.locator("#board-desk-list .board-team__empty").first().evaluate((node) => (node.textContent ?? "").trim());
}

/** Every sentence the desk prints under its rows: the refused files, the cap, and the mail nobody holds. */
async function paneLines(page: Page): Promise<string[]> {
	return page.locator("#board-desk-list .board-team__empty").evaluateAll((nodes) =>
		Array.from(nodes as ArrayLike<{ textContent: string | null }>, (node) => (node.textContent ?? "").trim()),
	);
}

let browser: Browser;

beforeAll(async () => {
	if (chrome !== undefined) browser = await launchChrome(chrome);
}, HOOK_TIMEOUT_MS);

afterAll(async () => {
	await browser?.close();
}, HOOK_TIMEOUT_MS);

describe.skipIf(chrome === undefined)("the desk's geometry, over a real bus", () => {
	let session: TeamBoardSession;
	let bus = "";

	beforeEach(async () => {
		bus = mkdtempSync(join(tmpdir(), "web-e2e-desk-pane-"));
		const now = clock.now();
		for (const member of [LEAD, CORE]) {
			writeBusRecord(bus, { id: idOf(member), label: member.label, lastSeen: now });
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
		session = await openTeamBoard(browser, { now: clock.now, seed: seedWorkingBoard, bus });
	}, HOOK_TIMEOUT_MS);

	afterEach(async () => {
		await session?.close();
		if (bus !== "") rmSync(bus, { recursive: true, force: true });
		bus = "";
	}, HOOK_TIMEOUT_MS);

	test("draws two columns, and the reading one is the wider", async () => {
		const page = session.page.page;
		const desk = new DeskPage(page);
		await desk.open();
		const box = await deskBoxes(page);
		expect(box.read.width).toBeGreaterThan(box.list.width);
		// The list opens at the desk's own edge and the pane takes the rest of it.
		expect(box.list.right).toBeLessThanOrEqual(box.read.left + 1);
	});

	test("puts the list's cap and the pane's head on one line", async () => {
		const page = session.page.page;
		const desk = new DeskPage(page);
		await desk.open();
		const box = await deskBoxes(page);
		// One caption box, so a frame or a scroll cannot move one head against the other.
		expect(Math.abs(box.cap.top - box.head.top)).toBeLessThan(1);
		expect(Math.abs(box.cap.height - box.head.height)).toBeLessThan(1);
	});

	test("draws a message as one row, with its register under the text", async () => {
		const page = session.page.page;
		const desk = new DeskPage(page);
		await desk.open();
		const box = await deskBoxes(page);
		// The text takes the pane's whole width: no measure caps it, which is the person's ruling.
		expect(box.body.width).toBeGreaterThan(box.read.width * 0.6);
		// The register is under the text rather than beside it, and every file it named is printed.
		expect(box.facts.top).toBeGreaterThanOrEqual(box.body.bottom - 1);
		expect(box.paths).toBe(3);
		await expect(desk.facts().first()).not.toContainText("+2");
	});

	test("gives a wide screen a second card column, and never a third", async () => {
		const page = session.page.page;
		const desk = new DeskPage(page);
		await desk.open();
		// The list's own width is the breakpoint's other face: 22rem of one card column, 44rem of two, and
		// never a third however wide the window gets — the pane beside it must stay the wider column.
		const listWidth = async (): Promise<number> =>
			desk.list().evaluate((node) => Math.round((node as unknown as Boxed).getBoundingClientRect().width));
		const narrow = await listWidth();
		expect(narrow).toBeGreaterThan(300);
		expect(narrow).toBeLessThan(400);
		// The width is the measure, not a clock: the viewport grows, and the list's own box follows it.
		await page.setViewportSize({ width: 1700, height: 900 });
		await expect.poll(listWidth, { timeout: WAIT_MS }).toBeGreaterThan(narrow + 100);
		const wide = await listWidth();
		expect(wide).toBeGreaterThan(650);
		expect(wide).toBeLessThan(760);
		await page.setViewportSize({ width: 2400, height: 900 });
		await expect.poll(listWidth, { timeout: WAIT_MS }).toBe(704);
		// A third card column would take the list past 44rem, and the index would outgrow its pane.
		expect(await listWidth()).toBe(wide);
	});
});

describe.skipIf(chrome === undefined)("the desk's place, over a real bus", () => {
	let session: TeamBoardSession;
	let bus = "";

	beforeEach(async () => {
		bus = mkdtempSync(join(tmpdir(), "web-e2e-desk-place-"));
		const now = clock.now();
		for (const member of [LEAD, CORE]) {
			writeBusRecord(bus, { id: idOf(member), label: member.label, lastSeen: now });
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
		session = await openTeamBoard(browser, { now: clock.now, seed: seedWorkingBoard, bus });
	}, HOOK_TIMEOUT_MS);

	afterEach(async () => {
		await session?.close();
		if (bus !== "") rmSync(bus, { recursive: true, force: true });
		bus = "";
	}, HOOK_TIMEOUT_MS);

	test("keeps the thread the reader is on when a peer writes", async () => {
		const page = session.page.page;
		const desk = new DeskPage(page);
		await desk.open();
		// The uncarded bucket is the last row, so selecting it puts the reader at the bottom of the list.
		await desk.showThread("none");
		const before = await listPlace(page, "none");
		expect(before.offset).toBeGreaterThan(0);
		// A peer's message lands above it: the pixels below move, and the row the reader is on does not.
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
		// The frame landed when #3's own row prints the third message it now holds.
		await expect(desk.thread("3").locator(".board-desk__thread-mail")).toHaveText("3 messages", {
			timeout: WAIT_MS,
		});
		const after = await listPlace(page, "none");
		expect(Math.abs(after.offset - before.offset)).toBeLessThan(2);
	});

	test("keeps the pane's scroll for the thread it is on, and starts the next one at the top", async () => {
		const page = session.page.page;
		const desk = new DeskPage(page);
		await desk.open();
		await desk.showThread("3");
		await expect(desk.said().first()).toBeVisible({ timeout: WAIT_MS });
		await desk.read().evaluate((node) => {
			(node as unknown as Boxed).scrollTop = 200;
		});
		const held = await paneScroll(page);
		expect(held).toBeGreaterThan(0);
		// A frame that redraws the same thread — a settling reply — leaves the reader where they were.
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
		await expect(desk.thread("3").locator(".board-desk__thread-mail")).toHaveText("3 messages", {
			timeout: WAIT_MS,
		});
		expect(await paneScroll(page)).toBe(held);
		// A thread the reader moved to is a new place, and a new place starts at the top — a local repaint,
		// so the fact is waited for rather than a frame.
		await desk.showThread("none");
		await expect.poll(() => paneScroll(page), { timeout: WAIT_MS }).toBe(0);
		expect(await paneScroll(page)).toBe(0);
	});
});

describe.skipIf(chrome === undefined)("the desk's thread list, over a real bus", () => {
	let session: TeamBoardSession;
	let bus = "";

	beforeEach(async () => {
		bus = mkdtempSync(join(tmpdir(), "web-e2e-desk-query-"));
		const now = clock.now();
		for (const member of [LEAD, CORE]) {
			writeBusRecord(bus, { id: idOf(member), label: member.label, lastSeen: now });
		}
		// One card with two messages, so a thread holds more than one row's worth of mail, and one whose
		// card the fixture does not hold, so the list has a record it cannot name.
		await landMessage(
			bus,
			filedBy(LEAD, now - 60_000, {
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
			filedBy(LEAD, now - 60_000, {
				id: "m-about-2",
				to: idOf(CORE),
				toLabel: CORE.label,
				kind: "event",
				about: "#3",
				text: "routes wired",
			}),
			now - 18_000,
		);
		await landMessage(
			bus,
			filedBy(LEAD, now - 60_000, {
				id: "m-lost",
				to: idOf(CORE),
				toLabel: CORE.label,
				kind: "ask",
				about: "#77",
				text: "is the withdrawal path gone from the suite?",
			}),
			now - 25_000,
		);
		// The uncarded mail: a bucket of its own, and never a card.
		for (let index = 0; index < 3; index += 1) {
			await landMessage(
				bus,
				filedBy(LEAD, now - 60_000, {
					id: `m-fill-${String(index).padStart(2, "0")}`,
					to: idOf(CORE),
					toLabel: CORE.label,
					text: "the gateway dropped three connections in a row",
				}),
				now - 90_000 - index * 1_000,
			);
		}
		session = await openTeamBoard(browser, { now: clock.now, seed: seedWorkingBoard, bus });
	}, HOOK_TIMEOUT_MS);

	afterEach(async () => {
		await session?.close();
		if (bus !== "") rmSync(bus, { recursive: true, force: true });
		bus = "";
	}, HOOK_TIMEOUT_MS);

	test("draws one row a thread, and its caption counts threads", async () => {
		const page = session.page.page;
		const desk = new DeskPage(page);
		await desk.open();
		// #3 holds two messages and is one row; #77 is the mail of a card the board does not hold; the
		// three uncarded messages are one row, because a thread is a subject and not a message.
		await expect(desk.threads()).toHaveCount(3, { timeout: WAIT_MS });
		expect((await desk.threadKeys()).sort()).toEqual(["3", "77", "none"]);
		expect(await desk.threads().count()).toBe(3);
		// Each cap counts its own section in threads, and the sections add up to the rows the list draws.
		const caps = await desk.captionCounts().allTextContents();
		expect(caps.length).toBeGreaterThan(0);
		for (const text of caps) expect(text).toMatch(/^\d+ threads?$/);
		expect(caps.reduce((sum, text) => sum + Number(text.split(" ")[0] ?? 0), 0)).toBe(3);
		// The row's own count is messages: a thread of two says two.
		await expect(desk.thread("3").locator(".board-desk__thread-mail")).toHaveText("2 messages");
	});

	test("narrows the list with the page's one filter, and says so when nothing matches", async () => {
		const page = session.page.page;
		const desk = new DeskPage(page);
		await desk.open();
		const all = await desk.threadKeys();
		await filterDesk(page, "webhook");
		await expect(desk.threads()).toHaveCount(1, { timeout: WAIT_MS });
		const narrowed = await desk.threadKeys();
		expect(narrowed.length).toBeLessThan(all.length);
		expect(narrowed.length).toBeGreaterThan(0);
		await expect(desk.captionCounts().first()).toHaveText(`${narrowed.length} ${narrowed.length === 1 ? "thread" : "threads"}`);
		// Nothing matches: the list says so in the reader's own words rather than drawing no rows.
		await filterDesk(page, "zzzznomatch");
		await expect(desk.list()).toContainText("zzzznomatch", { timeout: WAIT_MS });
	});

	test("keeps a thread whose card the board no longer holds, and says the record is gone", async () => {
		const page = session.page.page;
		const desk = new DeskPage(page);
		await desk.open();
		// The card has no title to match, so the id its row prints is what a query may name.
		await filterDesk(page, "#77");
		await expect(desk.threads()).toHaveCount(1, { timeout: WAIT_MS });
		expect(await desk.threadKeys()).toEqual(["77"]);
		await expect(desk.thread("77")).toContainText("no record");
	});

	test("keeps the thread in the address, survives a reload, and gives it up to Escape", async () => {
		const page = session.page.page;
		const desk = new DeskPage(page);
		await desk.open();
		await desk.showThread("3");
		await expect.poll(() => new URL(page.url()).searchParams.get("card"), { timeout: WAIT_MS }).toBe("3");
		// The address's `who` is a word this page no longer reads, and it is deleted rather than copied.
		expect(new URL(page.url()).searchParams.get("who")).toBe(null);
		// A reload lands on the same thread: it is the desk's own state.
		await session.reload();
		await desk.open();
		await expect(desk.selectedThread()).toHaveAttribute("data-thread", "3");
		// Escape drops the thread the address pinned, so a link cannot leave a reader with no way back.
		await page.keyboard.press("Escape");
		await expect.poll(() => new URL(page.url()).searchParams.get("card"), { timeout: WAIT_MS }).toBe(null);
	});
});

describe.skipIf(chrome === undefined)("the desk with only unheld mail", () => {
	let session: TeamBoardSession;
	let bus = "";

	beforeEach(async () => {
		bus = mkdtempSync(join(tmpdir(), "web-e2e-desk-unheld-"));
		const now = clock.now();
		for (const member of [LEAD, CORE]) {
			writeBusRecord(bus, { id: idOf(member), label: member.label, lastSeen: now });
		}
		// An inbox whose record the bus pruned: nobody holds the file, so the list draws no row and the
		// notice under it is the only thing the desk can say about the mail.
		await landMessage(
			bus,
			filedBy(LEAD, clock.now() - 60_000, {
				id: "m-unheld",
				to: "s-pruned",
				toLabel: "ops-pruned",
				kind: "ask",
				text: "anyone there?",
			}),
			now - 10_000,
		);
		session = await openTeamBoard(browser, { now: clock.now, seed: seedWorkingBoard, bus });
	}, HOOK_TIMEOUT_MS);

	afterEach(async () => {
		await session?.close();
		if (bus !== "") rmSync(bus, { recursive: true, force: true });
		bus = "";
	}, HOOK_TIMEOUT_MS);

	test("names the unheld mail instead of calling the desk empty, and repaints when it changes", async () => {
		const page = session.page.page;
		const desk = new DeskPage(page);
		await desk.openTab();
		await expect(desk.list()).toContainText("nobody holds", { timeout: WAIT_MS });
		const text = (await desk.list().textContent()) ?? "";
		expect(text).toContain("1 message in an inbox nobody holds \u2014 /mails \u00b7 Unheld ends it");
		expect(text).not.toContain("no mail yet");
		await expect(desk.threads()).toHaveCount(0);
		expect(await desk.threadKeys()).toEqual([]);
		// A second unheld message and a card write that wakes a frame: the notice count alone moved,
		// so the list repaints only if its signature carries the unheld number.
		await landMessage(
			bus,
			filedBy(LEAD, clock.now() - 60_000, {
				id: "m-unheld-2",
				to: "s-pruned",
				toLabel: "ops-pruned",
				kind: "ask",
				text: "still there?",
			}),
			clock.now() - 5_000,
		);
		const wrote = await session.store.mutate(
			"1",
			{ kind: "note", text: "a card write wakes a frame" },
			LEAD,
			clock.now(),
		);
		expect(wrote).toMatchObject({ ok: true });
		await expect(desk.list()).toContainText(
			"2 messages in inboxes nobody holds \u2014 /mails \u00b7 Unheld ends them",
			{ timeout: WAIT_MS },
		);
		await expect(desk.list()).not.toContainText("no mail yet");
	});
});

describe.skipIf(chrome === undefined)("the Team tab's mail, over a real bus", () => {
	let session: TeamBoardSession;
	let bus = "";

	beforeEach(async () => {
		bus = mkdtempSync(join(tmpdir(), "web-e2e-team-mail-"));
		const now = clock.now();
		writeBusRecord(bus, { id: idOf(LEAD), label: LEAD.label, lastSeen: now });
		writeBusRecord(bus, { id: idOf(CORE), label: CORE.label, lastSeen: now });
		writeBusRecord(bus, { id: PEER.id, label: PEER.label, lastSeen: now });
		// One broadcast to all three — one file per inbox, one id — and one handoff to one session.
		for (const member of [LEAD, CORE, PEER]) {
			await landMessage(
				bus,
				message({
					id: "m-bcast",
					to: idOf(member),
					toLabel: member.label,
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
		session = await openTeamBoard(browser, { now: clock.now, seed: seedWorkingBoard, bus });
	}, HOOK_TIMEOUT_MS);

	afterEach(async () => {
		await session?.close();
		if (bus !== "") rmSync(bus, { recursive: true, force: true });
		bus = "";
	}, HOOK_TIMEOUT_MS);

	test("counts every untold file on its card and lists each send once", async () => {
		const page = session.page.page;
		const desk = new DeskPage(page);
		// The rows are the mails panel's, and a case that inherits the works tab cannot see them.
		await desk.open();
		// Each card counts what waits for it: the broadcast copy plus, for the handoff's recipient, one more.
		expect(await cardMail(page, LEAD.label)).toBe(1);
		expect(await cardMail(page, CORE.label)).toBe(2);
		expect(await cardMail(page, PEER.label)).toBe(1);
		// The desk lists threads, and this bus holds one that no card names: the handoff and the broadcast
		// are two messages of one thread, drawn as one row.
		await expect(desk.captionCounts().first()).toHaveText("1 thread", { timeout: WAIT_MS });
		// A thread drawn is the only one, and the pane under it names each message's recipients: the
		// handoff to one session says who, and the broadcast says how many it reached.
		await expect(desk.mailTo().first()).toBeVisible({ timeout: WAIT_MS });
		await expect(desk.mailTo().first()).toContainText(CORE.label);
		await expect(desk.threads()).toHaveCount(1);
	});

	test("walks the column h and l put the reader in, and w opens the roster", async () => {
		// The pair the keys sheet promises: h and l move focus between the desk's columns, and j and k
		// must follow the focus rather than always walking the mails. Two threads, so a step has somewhere
		// to go: the carded one this message names, and the uncarded bucket the rest of the bus sits in.
		await landMessage(
			bus,
			message({ id: "m-walk", about: "#3", to: idOf(CORE), toLabel: CORE.label, kind: "event" }),
			clock.now() - 2_000,
		);
		await session.reload();
		const page = session.page.page;
		const desk = new DeskPage(page);
		await desk.open();
		await expect(desk.panel()).toBeVisible();
		await expect(desk.threads().first()).toBeVisible({ timeout: WAIT_MS });
		// l enters the reading column; j walks the threads from wherever the focus is, and the pane follows.
		await page.keyboard.press("l");
		const first = await desk.selectedThread().getAttribute("data-thread");
		await page.keyboard.press("j");
		await expect
			.poll(() => desk.selectedThread().getAttribute("data-thread"), { timeout: WAIT_MS })
			.not.toBe(first);
		// h goes back to the list, which is entered at the row the reader is on.
		await page.keyboard.press("h");
		await expect.poll(() => focusedClass(page)).toContain("board-desk__thread");
		await page.keyboard.press("j");
		await expect(desk.selectedThread()).toBeVisible({ timeout: WAIT_MS });
		// The pane follows the step: the thread it reads is the row the list selected.
		const walked = await desk.selectedThread().getAttribute("data-thread");
		// The pane names the thread it reads by the card's ref, and the uncarded thread by its own word.
		await expect(desk.head()).toContainText(walked === "none" ? "no card" : "#" + String(walked));
		// w opens the same roster sheet the here button opens, and Esc gives it back.
		await page.keyboard.press("w");
		const sheet = page.locator("#board-roster-sheet");
		await expect(sheet).toBeVisible({ timeout: WAIT_MS });
		await expect(page.locator("#board-presence")).toHaveAttribute("aria-expanded", "true");
		await page.keyboard.press("Escape");
		await expect(sheet).toBeHidden({ timeout: WAIT_MS });
		// Leave the tab as the case found it: no thread pinned, and the works in front. Escape drops the
		// address's card, and `reuse()` reloads the address this tab is on.
		await page.keyboard.press("Escape");
		await page.locator("#board-view-works").click();
	});

	test("counts only the mail the queue can read", async () => {
		// A file this build cannot read is mail for a newer build: `session inbox` names it rather
		// than deleting it, and the queue skips it. A card that counted it would promise its reader
		// mail that no row explains and no read clears.
		writeFileSync(
			join(bus, "mail", storedName(PEER.id), "1799999999999-unreadable.json"),
			"{ this is not a message",
		);
		await session.reload();
		const page = session.page.page;
		expect(await cardMail(page, PEER.label)).toBe(1);
	});

	test("says the file exists, without counting it as mail", async () => {
		// The half #605 left: the count is right, and nothing on the page said the file was
		// there. The chip names no number of messages, the line under the queue names the file,
		// and both sit beside a count that still says one.
		writeFileSync(
			join(bus, "mail", storedName(PEER.id), "1799999999999-unreadable.json"),
			"{ this is not a message",
		);
		writeFileSync(
			join(bus, "mail", storedName(idOf(LEAD)), "1799999999997-unreadable.json"),
			"{ and neither is this",
		);
		await session.reload();
		const page = session.page.page;
		expect(await cardMail(page, PEER.label)).toBe(1);
		expect(await cardRefused(page, PEER.label)).toBe("1 unreadable file");
		expect(await refusedLine(page)).toContain("1799999999997-unreadable.json");
	});

	test("names the inbox's owner rather than the label the file carries", async () => {
		// An inbox belongs to one session id, and a row is resolved by the recipient's id; a desk that
		// believed the file's own `toLabel` would name somebody the card does not count, so one message
		// would read as addressed to a session holding nothing.
		await landMessage(
			bus,
			message({ id: "m-drift", kind: "ask", key: "drift", to: idOf(CORE), toLabel: PEER.label }),
			clock.now() - 10_000,
		);
		await session.reload();
		const page = session.page.page;
		const desk = new DeskPage(page);
		await desk.open();
		// The message names no card, so it is a row of the uncarded thread: the pane is where its recipient
		// is named, and the id a file claims is not the name the bus resolves it to.
		await desk.showThread("none");
		await expect(desk.saidWhole().first()).toBeVisible({ timeout: WAIT_MS });
		const names = await desk
			.mailTo()
			.evaluateAll((nodes) =>
				Array.from(nodes as ArrayLike<{ textContent: string | null }>, (node) => (node.textContent ?? "").trim()),
			);
		expect(names).toContain(CORE.label);
		expect(names).not.toContain(PEER.label);
	});

	test("leaves a copy nobody holds out of the list, and names it under the rows", async () => {
		// An inbox whose record the bus pruned: the file is still on disk and no session can read it
		// again. The desk draws no row for it — nobody can answer it — and the bus's own `Unheld`
		// scope is where a person ends it (#1491).
		await landMessage(
			bus,
			message({ id: "m-pruned", to: "s-pruned", toLabel: "ops-pruned", kind: "ask" }),
			clock.now() - 15_000,
		);
		await session.reload();
		const page = session.page.page;
		const desk = new DeskPage(page);
		// A case inherits the address the tab is on, and another may have left a thread pinned: Escape drops
		// it, which is the state this case is about.
		await desk.open();
		await page.keyboard.press("Escape");
		// The prune lands while the tab is booting, and a frame may still be in flight: wait for the foot
		// that names the unheld mail before counting, so the case reads one settled frame.
		await expect(desk.list()).toContainText("nobody holds", { timeout: WAIT_MS });
		await expect(desk.list()).not.toContainText("ops-pruned");
		// The caps count the rows the list drew, section by section, and the row that is not drawn is not one.
		const rows = await desk.threads().count();
		const caps = await desk.captionCounts().allTextContents();
		expect(caps.reduce((sum, text) => sum + Number(text.split(" ")[0] ?? 0), 0)).toBe(rows);
		expect(await paneLines(page)).toContain("1 message in an inbox nobody holds \u2014 /mails \u00b7 Unheld ends it");
	});

	test("settles a debt when a reply names the ask, by its key or by its id", async () => {
		// The bus's own rule, drawn: an answer names the ask it answers, so the row stops owing without
		// anybody deleting a file — the message stays in the list, and its chip is what leaves.
		const asked = message({ id: "m-ask", kind: "ask", key: "ask-key", to: idOf(CORE), toLabel: CORE.label });
		await landMessage(bus, asked, clock.now() - 20_000);
		await session.reload();
		const page = session.page.page;
		const desk = new DeskPage(page);
		await desk.open();
		// The debt lines the pane prints: the ask's own is one of them.
		await expect(desk.debt().first()).toBeVisible({ timeout: WAIT_MS });
		const askedLines = await desk.debt().count();
		expect(askedLines).toBeGreaterThan(0);
		await landMessage(
			bus,
			message({ id: "m-reply", to: idOf(CORE), toLabel: CORE.label, replyTo: "ask-key" }),
			clock.now() - 5_000,
		);
		await session.reload();
		await desk.open();
		// The answer names the ask, so one debt line leaves the thread: nobody deleted a file, and the
		// message that answered is drawn with the rest.
		await expect(desk.debt()).toHaveCount(askedLines - 1, { timeout: WAIT_MS });
	});

	test("a row a reader presses opens its message beside the list, and a frame leaves it open", async () => {
		const page = session.page.page;
		const desk = new DeskPage(page);
		// The tab the rows live on: the desk is the mails panel's whole body, and a press needs it visible.
		await desk.open();
		await expect(desk.threads().first()).toBeVisible({ timeout: WAIT_MS });
		const key = await desk.threads().first().getAttribute("data-thread");
		expect(key).toBeTruthy();
		const row = desk.thread(String(key));
		// The thread a reader presses is the one the pane reads: the whole thread, one message a row.
		await row.click();
		await expect(desk.said().first()).toBeVisible({ timeout: WAIT_MS });
		await expect(row).toHaveAttribute("aria-selected", "true");
		// The selection is the address, so the thread a reader is on is the thread a link names.
		expect(new URL(page.url()).searchParams.get("card")).toBe(String(key));
		// A frame rebuilds the list without taking it away: the key is the board's, not a class the paint eats.
		await landMessage(
			bus,
			message({ id: "m-while-open", to: idOf(CORE), toLabel: CORE.label, kind: "handoff" }),
			clock.now() - 1_000,
		);
		// The frame landed once the uncarded row prints the third message it now holds.
		await expect(row.locator(".board-desk__thread-mail")).toHaveText("3 messages", { timeout: WAIT_MS });
		await expect(desk.said().first()).toBeVisible();
		await expect(row).toHaveAttribute("aria-selected", "true");
		// And Escape gives the pin up, so a link cannot leave a reader on one thread with no way back.
		await page.keyboard.press("Escape");
		await expect.poll(() => new URL(page.url()).searchParams.get("card"), { timeout: WAIT_MS }).toBe(null);
	});
});
