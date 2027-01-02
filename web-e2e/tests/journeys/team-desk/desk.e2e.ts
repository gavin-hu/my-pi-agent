/**
 * The Mails desk over a real bus, carrying the retired Chrome suites under
 * packages/pi-bytefly-team/extensions/team/view/: desk-pane.test.ts (static geometry mapped to
 * the team-desk visual matrix and the view's Bun CSS suite), desk-place.test.ts (2 cases),
 * desk-query.test.ts (5 cases, including the "desk with only unheld mail" describe), and
 * team-mail.test.ts (8 cases).
 *
 * Each case gets its own bus directory and freshly seeded board over the worker mount, all
 * reset in place after the case; one browser process is shared by the file.
 */

import { beforeEach, describe, expect, tempDir, test } from "../../../fixtures/test.ts";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { storedName } from "@gavin-hu/pi-bytefly-team/extensions/team/session/layout.ts";
import type { BusMessage } from "@gavin-hu/pi-bytefly-team/extensions/team/session/mail.ts";
import { NOW, openTeamBoard, type TeamBoardSession } from "../../../fixtures/board.ts";
import { CORE, LEAD, seedWorkingBoard } from "../../../fixtures/board-fixture.ts";
import { filedAt, filedBy, landMessage, writeBusRecord } from "../../../fixtures/bus.ts";
import { DeskPage } from "../../../pages/desk.page.ts";
import { TeamPage } from "../../../pages/team.page.ts";

/** A fixed clock: the list is ordered by arrival, and a wall clock would reorder it under the case. */
const clock = { now: () => NOW };

/** How long a visible fact the page owes may take to appear. */
const WAIT_MS = 10_000;

/** The id a session is filed under on the bus; `Actor.id` is optional only for the person. */
const idOf = (actor: { id?: string; label: string }): string => actor.id ?? actor.label;

const PEER = { id: "s-peer", label: "billing-peer" } as const;

/** The messages no card names: enough of them that the list is taller than the column it scrolls in. */
const FILL = 24;

/** A body taller than the pane it is read in, so a case can scroll it and watch the scroll survive a frame. */
const LONG = Array.from({ length: 40 }, (_, line) => `the retry loop kept the queue full on pass ${line + 1}`).join(
	"\n",
);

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
async function filterDesk(desk: DeskPage, query: string): Promise<void> {
	await desk.filter(query);
	await expect(desk.filterLabel()).toHaveText(`filter: ${query}`, { timeout: WAIT_MS });
}

describe("the desk's place, over a real bus", () => {
	let session: TeamBoardSession;
	let bus = "";

	beforeEach(async () => {
		bus = tempDir("web-e2e-desk-place-");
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
		session = await openTeamBoard({ now: clock.now, seed: seedWorkingBoard, bus });
	});

	test("keeps the thread the reader is on when a peer writes", async () => {
		const desk = new DeskPage(session.page.page);
		await desk.open();
		// The uncarded bucket is the last row, so selecting it puts the reader at the bottom of the list.
		await desk.showThread("none");
		const before = await desk.threadPlace("none");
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
		await expect(desk.threadMailFor("3")).toHaveText("3 messages", {
			timeout: WAIT_MS,
		});
		const after = await desk.threadPlace("none");
		expect(Math.abs(after.offset - before.offset)).toBeLessThan(2);
	});

	test("keeps the pane's scroll for the thread it is on, and starts the next one at the top", async () => {
		const desk = new DeskPage(session.page.page);
		await desk.open();
		await desk.showThread("3");
		await expect(desk.said().first()).toBeVisible({ timeout: WAIT_MS });
		await desk.scrollThread(200);
		const held = await desk.threadScroll();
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
		await expect(desk.threadMailFor("3")).toHaveText("3 messages", {
			timeout: WAIT_MS,
		});
		expect(await desk.threadScroll()).toBe(held);
		// A thread the reader moved to is a new place, and a new place starts at the top — a local repaint,
		// so the fact is waited for rather than a frame.
		await desk.showThread("none");
		await expect(desk.read()).toHaveJSProperty("scrollTop", 0);
		expect(await desk.threadScroll()).toBe(0);
	});
});

describe("the desk's thread list, over a real bus", () => {
	let session: TeamBoardSession;
	let bus = "";

	beforeEach(async () => {
		bus = tempDir("web-e2e-desk-query-");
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
		session = await openTeamBoard({ now: clock.now, seed: seedWorkingBoard, bus });
	});

	test("draws one row a thread, and its caption counts threads", async () => {
		const desk = new DeskPage(session.page.page);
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
		await expect(desk.threadMailFor("3")).toHaveText("2 messages");
	});

	test("narrows the list with the page's one filter, and says so when nothing matches", async () => {
		const desk = new DeskPage(session.page.page);
		await desk.open();
		const all = await desk.threadKeys();
		await filterDesk(desk, "webhook");
		await expect(desk.threads()).toHaveCount(1, { timeout: WAIT_MS });
		const narrowed = await desk.threadKeys();
		expect(narrowed.length).toBeLessThan(all.length);
		expect(narrowed.length).toBeGreaterThan(0);
		await expect(desk.captionCounts().first()).toHaveText(
			`${narrowed.length} ${narrowed.length === 1 ? "thread" : "threads"}`,
		);
		// Nothing matches: the list says so in the reader's own words rather than drawing no rows.
		await filterDesk(desk, "zzzznomatch");
		await expect(desk.list()).toContainText("zzzznomatch", { timeout: WAIT_MS });
	});

	test("keeps the selected row and pane on the filtered list, and clears them when nothing matches", async () => {
		const board = session.page;
		const desk = new DeskPage(board.page);
		await desk.open();
		await desk.showThread("3");
		await expect(desk.selectedThread()).toHaveAttribute("data-thread", "3");

		await filterDesk(desk, "#77");
		await expect(desk.threads()).toHaveCount(1, { timeout: WAIT_MS });
		await expect(desk.selectedThread()).toHaveAttribute("data-thread", "77");
		await expect(desk.head()).toContainText("#77");

		await filterDesk(desk, "zzzznomatch");
		await expect(desk.list()).toContainText("zzzznomatch", { timeout: WAIT_MS });
		await expect(desk.read()).toContainText("nothing matches", { timeout: WAIT_MS });
		await expect(desk.read()).not.toContainText("mail earns a row here");

		await desk.filter("");
		await expect(desk.thread("3")).toBeVisible({ timeout: WAIT_MS });
		await expect(desk.selectedThread()).toHaveAttribute("data-thread", "3");
		await expect(desk.head()).toContainText("#3");
	});

	test("keeps focus on the row a reader opens with Enter", async () => {
		const board = session.page;
		const desk = new DeskPage(board.page);
		await desk.open();
		const row = desk.thread("77");
		await expect(row).toBeVisible({ timeout: WAIT_MS });
		await row.focus();
		await board.press("Enter");
		await expect(desk.selectedThread()).toHaveAttribute("data-thread", "77");
		await expect(desk.focused()).toHaveAttribute("data-thread", "77");
	});

	test("keeps a thread whose card the board no longer holds, and says the record is gone", async () => {
		const desk = new DeskPage(session.page.page);
		await desk.open();
		// The card has no title to match, so the id its row prints is what a query may name.
		await filterDesk(desk, "#77");
		await expect(desk.threads()).toHaveCount(1, { timeout: WAIT_MS });
		expect(await desk.threadKeys()).toEqual(["77"]);
		await expect(desk.thread("77")).toContainText("no record");
	});

	test("keeps the thread in the address, survives a reload, and gives it up to Escape", async () => {
		const board = session.page;
		const desk = new DeskPage(board.page);
		await desk.open();
		await desk.showThread("3");
		await expect(desk.urlParam("card")).toBe("3");
		// The address's `who` is a word this page no longer reads, and it is deleted rather than copied.
		expect(desk.urlParam("who")).toBe(null);
		// A reload lands on the same thread: it is the desk's own state.
		await session.reload();
		await desk.open();
		await expect(desk.selectedThread()).toHaveAttribute("data-thread", "3");
		// Escape drops the thread the address pinned, so a link cannot leave a reader with no way back.
		await desk.press("Escape");
		await expect(desk.urlParam("card")).toBe(null);
	});
});

describe("the desk with only unheld mail", () => {
	let session: TeamBoardSession;
	let bus = "";

	beforeEach(async () => {
		bus = tempDir("web-e2e-desk-unheld-");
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
		session = await openTeamBoard({ now: clock.now, seed: seedWorkingBoard, bus });
	});

	test("names the unheld mail instead of calling the desk empty, and repaints when it changes", async () => {
		const desk = new DeskPage(session.page.page);
		await desk.openTab();
		await expect(desk.list()).toContainText("nobody holds", { timeout: WAIT_MS });
		const text = await desk.listText();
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

describe("the Team tab's mail, over a real bus", () => {
	let session: TeamBoardSession;
	let bus = "";

	beforeEach(async () => {
		bus = tempDir("web-e2e-team-mail-");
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
		session = await openTeamBoard({ now: clock.now, seed: seedWorkingBoard, bus });
	});

	test("counts every untold file on its card and lists each send once", async () => {
		const raw = session.page.page;
		const desk = new DeskPage(raw);
		const team = new TeamPage(raw);
		// The rows are the mails panel's, and a case that inherits the works tab cannot see them.
		await desk.open();
		// Each card counts what waits for it: the broadcast copy plus, for the handoff's recipient, one more.
		expect(await team.agentMailCount(LEAD.label)).toBe(1);
		expect(await team.agentMailCount(CORE.label)).toBe(2);
		expect(await team.agentMailCount(PEER.label)).toBe(1);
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
		const board = session.page;
		const raw = board.page;
		const desk = new DeskPage(raw);
		const team = new TeamPage(raw);
		await desk.open();
		await expect(desk.panel()).toBeVisible();
		await expect(desk.threads().first()).toBeVisible({ timeout: WAIT_MS });
		// l enters the reading column; j walks the threads from wherever the focus is, and the pane follows.
		await desk.press("l");
		const first = await desk.selectedThreadKey();
		await desk.press("j");
		await expect(desk.selectedThread()).not.toHaveAttribute("data-thread", first ?? "");
		// h goes back to the list, which is entered at the row the reader is on.
		await desk.press("h");
		await expect(desk.focused()).toHaveClass(/board-desk__thread/);
		await desk.press("j");
		await expect(desk.selectedThread()).toBeVisible({ timeout: WAIT_MS });
		// The pane follows the step: the thread it reads is the row the list selected.
		const walked = await desk.selectedThreadKey();
		// The pane names the thread it reads by the card's ref, and the uncarded thread by its own word.
		await expect(desk.head()).toContainText(walked === "none" ? "no card" : "#" + String(walked));
		// w opens the same roster sheet the here button opens, and Esc gives it back.
		await board.press("w");
		const sheet = team.rosterSheet();
		await expect(sheet).toBeVisible({ timeout: WAIT_MS });
		await expect(team.presence()).toHaveAttribute("aria-expanded", "true");
		await board.press("Escape");
		await expect(sheet).toBeHidden({ timeout: WAIT_MS });
		// Leave the tab as the case found it: no thread pinned, and the works in front. Escape drops the
		// address's card, and `reuse()` reloads the address this tab is on.
		await board.press("Escape");
		await board.switchView("works");
	});

	test("counts only the mail the queue can read", async () => {
		// A file this build cannot read is mail for a newer build: `session inbox` names it rather
		// than deleting it, and the queue skips it. A card that counted it would promise its reader
		// mail that no row explains and no read clears.
		writeFileSync(join(bus, "mail", storedName(PEER.id), "1799999999999-unreadable.json"), "{ this is not a message");
		await session.reload();
		const team = new TeamPage(session.page.page);
		expect(await team.agentMailCount(PEER.label)).toBe(1);
	});

	test("says the file exists, without counting it as mail", async () => {
		// The half #605 left: the count is right, and nothing on the page said the file was
		// there. The chip names no number of messages, the line under the queue names the file,
		// and both sit beside a count that still says one.
		writeFileSync(join(bus, "mail", storedName(PEER.id), "1799999999999-unreadable.json"), "{ this is not a message");
		writeFileSync(join(bus, "mail", storedName(idOf(LEAD)), "1799999999997-unreadable.json"), "{ and neither is this");
		await session.reload();
		const raw = session.page.page;
		const desk = new DeskPage(raw);
		const team = new TeamPage(raw);
		expect(await team.agentMailCount(PEER.label)).toBe(1);
		expect(await team.agentRefusedText(PEER.label)).toBe("1 unreadable file");
		await desk.open();
		expect(await desk.firstNoticeText()).toContain("1799999999997-unreadable.json");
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
		const desk = new DeskPage(session.page.page);
		await desk.open();
		// The message names no card, so it is a row of the uncarded thread: the pane is where its recipient
		// is named, and the id a file claims is not the name the bus resolves it to.
		await desk.showThread("none");
		await expect(desk.saidWhole().first()).toBeVisible({ timeout: WAIT_MS });
		const names = await desk.mailToNames();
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
		const desk = new DeskPage(session.page.page);
		// A case inherits the address the tab is on, and another may have left a thread pinned: Escape drops
		// it, which is the state this case is about.
		await desk.open();
		await desk.press("Escape");
		// The prune lands while the tab is booting, and a frame may still be in flight: wait for the foot
		// that names the unheld mail before counting, so the case reads one settled frame.
		await expect(desk.list()).toContainText("nobody holds", { timeout: WAIT_MS });
		await expect(desk.list()).not.toContainText("ops-pruned");
		// The caps count the rows the list drew, section by section, and the row that is not drawn is not one.
		const rows = await desk.threads().count();
		const caps = await desk.captionCounts().allTextContents();
		expect(caps.reduce((sum, text) => sum + Number(text.split(" ")[0] ?? 0), 0)).toBe(rows);
		expect(await desk.noticeTexts()).toContain(
			"1 message in an inbox nobody holds \u2014 /mails \u00b7 Unheld ends it",
		);
	});

	test("settles a debt when a reply names the ask, by its key or by its id", async () => {
		// The bus's own rule, drawn: an answer names the ask it answers, so the row stops owing without
		// anybody deleting a file — the message stays in the list, and its chip is what leaves.
		const asked = message({ id: "m-ask", kind: "ask", key: "ask-key", to: idOf(CORE), toLabel: CORE.label });
		await landMessage(bus, asked, clock.now() - 20_000);
		await session.reload();
		const desk = new DeskPage(session.page.page);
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

	test("repaints a renamed sender and holder in the thread list with no mail write", async () => {
		const bus = tempDir("web-e2e-desk-rename-");
		const now = clock.now();
		for (const member of [LEAD, CORE]) {
			writeBusRecord(bus, { id: idOf(member), label: member.label, lastSeen: now });
		}
		await landMessage(
			bus,
			filedBy(CORE, now - 60_000, {
				id: "m-rename",
				to: idOf(LEAD),
				toLabel: LEAD.label,
				kind: "ask",
				about: "#3",
				text: "does the retry loop drain?",
			}),
			now - 20_000,
		);
		const names = new Map([
			[CORE.label, "kate"],
			[LEAD.label, "lee"],
		]);
		const live = await openTeamBoard({ now: clock.now, seed: seedWorkingBoard, bus, names });
		const board = live.page;
		const desk = new DeskPage(board.page);
		await desk.open();
		const row = desk.thread("3");
		await expect(row).toBeVisible({ timeout: WAIT_MS });
		await expect(row).toContainText("kate:");

		names.set(CORE.label, "katherine");
		names.set(LEAD.label, "leeroy");
		await live.store.create({ title: "Frame trigger", paths: [] }, LEAD, now);
		await live.sync();
		await expect(row).toContainText("katherine:", { timeout: WAIT_MS });
		await expect(row).not.toContainText("kate:");
		await expect(row).toContainText("katherine");
	});

	test("a row a reader presses opens its message beside the list, and a frame leaves it open", async () => {
		const board = session.page;
		const desk = new DeskPage(board.page);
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
		expect(desk.urlParam("card")).toBe(String(key));
		// A frame rebuilds the list without taking it away: the key is the board's, not a class the paint eats.
		await landMessage(
			bus,
			message({ id: "m-while-open", to: idOf(CORE), toLabel: CORE.label, kind: "handoff" }),
			clock.now() - 1_000,
		);
		// The frame landed once the uncarded row prints the third message it now holds.
		await expect(desk.threadMailFor(String(key))).toHaveText("3 messages", { timeout: WAIT_MS });
		await expect(desk.said().first()).toBeVisible();
		await expect(row).toHaveAttribute("aria-selected", "true");
		// And Escape gives the pin up, so a link cannot leave a reader on one thread with no way back.
		await desk.press("Escape");
		await expect(desk.urlParam("card")).toBe(null);
	});
});
