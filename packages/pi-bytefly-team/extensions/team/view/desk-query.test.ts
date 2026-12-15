/**
 * The desk's thread list, over a real bus: one row per thread, narrowed by the page's one filter.
 *
 * The desk is two columns and the list is the one a reader scans, so the claim this suite exists for is
 * that a row is a *thread*: one per card the bus holds mail for, the uncarded mail as a thread of its own,
 * and the caption above it counting threads rather than messages. A list that counted one and drew the
 * other is a filter a reader stops believing.
 *
 * The other half is that one filter. `/` opens the chrome's `filter cards` on this tab as well as on the
 * works, and the query is what narrows the list: a card the query does not name is not a row, and the
 * pane follows the set the list draws. The session scope this column used to carry is gone (#1716), so a
 * thread row is the only narrowing and the address's `who` is a word the page no longer reads.
 *
 * The pane's own geometry is `desk-pane.test.ts`, on the same bus; the reader's place is `desk-place.test.ts`.
 *
 * Nothing here registers `session-bus`: the records and inboxes are files its peers wrote, which is the
 * state a repository is in with the extension switched off.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright-core";
import { openDesk as desk } from "../../../../../test/helpers/board-desk.ts";
import { makeClock } from "../../../../../test/helpers/clock.ts";
import { CORE, LEAD, seedWorkingBoard } from "../../../../../test/helpers/board-fixture.ts";
import { filedBy, landMessage, writeBusRecord } from "../../../../../test/helpers/bus.ts";
import {
	awaitFrame,
	BOARD_CHROME as CHROME,
	BOARD_PAINT_MS as PAINT_MS,
	type BoardBrowser,
	frames,
	openBoardBrowser,
} from "../../../../../test/helpers/board-browser.ts";
import type { BusMessage } from "@gavin-hu/pi-bytefly/lib/record/session/mail.ts";

/** A fixed clock: the list is ordered by arrival, and a wall clock would reorder it under the case. */
const clock = makeClock(1_760_000_000_000);

/** How long a case that boots a page over a real bus may take. */
const CASE_MS = 30_000;

/** The id a session is filed under on the bus; `Actor.id` is optional only for the person. */
const idOf = (actor: { id?: string; label: string }): string => actor.id ?? actor.label;

/** One message as this suite files it: from the lead, a minute old, and overridable field by field. */
const filed = (fields: Parameters<typeof filedBy>[2]): BusMessage => filedBy(LEAD, clock.now() - 60_000, fields);

/** One drawn thread: the key it selects, the count it prints, and whether it is the reader's place. */
interface Drawn {
	getAttribute(name: string): string | null;
	querySelector(selector: string): { textContent: string | null } | null;
	textContent: string | null;
}

/** Every thread row the list draws, in its order. */
async function threads(page: Page): Promise<{ key: string; mail: string; selected: boolean }[]> {
	return page.$$eval("#board-desk-list .board-desk__thread", (nodes) =>
		Array.from(nodes as ArrayLike<Drawn>, (node) => ({
			key: node.getAttribute("data-thread") ?? "",
			mail: node.querySelector(".board-desk__thread-mail")?.textContent ?? "",
			selected: node.getAttribute("aria-selected") === "true",
		})),
	);
}

/** The caption's count, in its own unit. */
async function caption(page: Page): Promise<string> {
	return (await page.textContent("#board-desk-list .bf-section__cap .bf-section__count")) ?? "";
}

/** Narrow the desk from the chrome's one filter, and wait for the list to settle. */
async function filterDesk(page: Page, query: string): Promise<void> {
	await page.keyboard.press("/");
	await page.waitForSelector("#board-filter-dialog:not([hidden])", { timeout: PAINT_MS });
	await page.fill("#board-filter", query);
	await page.keyboard.press("Escape");
	await page.waitForFunction(
		(wanted: string) =>
			(
				globalThis as unknown as { document: { body: { textContent: string | null } | null } }
			).document.body?.textContent?.includes(wanted) === true,
		query,
		{ timeout: PAINT_MS },
	);
}

/** The rows' keys, as one list. */
async function keys(page: Page): Promise<string[]> {
	return (await threads(page)).map((row) => row.key);
}

let board: BoardBrowser;
let bus = "";

describe.skipIf(CHROME === undefined)("the desk's thread list, over a real bus", () => {
	beforeAll(async () => {
		bus = mkdtempSync(join(tmpdir(), "pi-board-desk-query-"));
		const now = clock.now();
		for (const session of [LEAD, CORE]) {
			writeBusRecord(bus, { id: idOf(session), label: session.label, lastSeen: now });
		}
		// One card with two messages, so a thread holds more than one row's worth of mail, and one whose
		// card the fixture does not hold, so the list has a record it cannot name.
		await landMessage(
			bus,
			filed({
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
			filed({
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
			filed({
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
				filed({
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
		"draws one row a thread, and its caption counts threads",
		async () => {
			const page = await desk(await board.reuse());
			// #3 holds two messages and is one row; #77 is the mail of a card the board does not hold; the
			// three uncarded messages are one row, because a thread is a subject and not a message.
			expect((await keys(page)).sort()).toEqual(["3", "77", "none"]);
			expect(await threads(page)).toHaveLength(3);
			// Each cap counts its own section in threads, and the sections add up to the rows the list draws.
			const caps = await page.$$eval("#board-desk-list .bf-section__cap .bf-section__count", (nodes) =>
				nodes.map((node) => node.textContent ?? ""),
			);
			expect(caps.length).toBeGreaterThan(0);
			for (const text of caps) expect(text).toMatch(/^\d+ threads?$/);
			expect(caps.reduce((sum, text) => sum + Number(text.split(" ")[0] ?? 0), 0)).toBe(3);
			// The row's own count is messages: a thread of two says two.
			const about = (await threads(page)).find((row) => row.key === "3");
			expect(about?.mail).toBe("2 messages");
		},
		CASE_MS,
	);

	test(
		"narrows the list with the page's one filter, and says so when nothing matches",
		async () => {
			const page = await desk(await board.reuse());
			const all = await keys(page);
			await filterDesk(page, "webhook");
			const narrowed = await keys(page);
			expect(narrowed.length).toBeLessThan(all.length);
			expect(narrowed.length).toBeGreaterThan(0);
			expect(await caption(page)).toBe(`${narrowed.length} ${narrowed.length === 1 ? "thread" : "threads"}`);
			// Nothing matches: the list says so in the reader's own words rather than drawing no rows.
			await filterDesk(page, "zzzznomatch");
			expect(await page.textContent("#board-desk-list")).toContain("zzzznomatch");
		},
		CASE_MS,
	);

	test(
		"keeps a thread whose card the board no longer holds, and says the record is gone",
		async () => {
			const page = await desk(await board.reuse());
			// The card has no title to match, so the id its row prints is what a query may name.
			await filterDesk(page, "#77");
			expect(await keys(page)).toEqual(["77"]);
			expect(await page.textContent('#board-desk-list [data-thread="77"]')).toContain("no record");
		},
		CASE_MS,
	);

	test(
		"keeps the thread in the address, survives a reload, and gives it up to Escape",
		async () => {
			const page = await desk(await board.reuse());
			await page.click('#board-desk-list [data-thread="3"]');
			await page.waitForFunction(
				() => (globalThis as unknown as { location: { search: string } }).location.search.includes("card=3"),
				undefined,
				{ timeout: PAINT_MS },
			);
			// The address's `who` is a word this page no longer reads, and it is deleted rather than copied.
			expect(new URL(page.url()).searchParams.get("who")).toBe(null);
			// A reload lands on the same thread: it is the desk's own state.
			await page.reload();
			await desk(page);
			expect((await threads(page)).find((row) => row.selected)?.key).toBe("3");
			// Escape drops the thread the address pinned, so a link cannot leave a reader with no way back.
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

describe.skipIf(CHROME === undefined)("the desk with only unheld mail", () => {
	let onlyBoard: BoardBrowser;
	let onlyBus = "";

	beforeAll(async () => {
		onlyBus = mkdtempSync(join(tmpdir(), "pi-board-desk-unheld-"));
		const now = clock.now();
		for (const session of [LEAD, CORE]) {
			writeBusRecord(onlyBus, { id: idOf(session), label: session.label, lastSeen: now });
		}
		// An inbox whose record the bus pruned: nobody holds the file, so the list draws no row and the
		// notice under it is the only thing the desk can say about the mail.
		await landMessage(
			onlyBus,
			filed({ id: "m-unheld", to: "s-pruned", toLabel: "ops-pruned", kind: "ask", text: "anyone there?" }),
			now - 10_000,
		);
		onlyBoard = await openBoardBrowser({ now: clock.now, seed: seedWorkingBoard, bus: onlyBus });
	}, CASE_MS);

	afterAll(async () => {
		await onlyBoard?.close();
		rmSync(onlyBus, { recursive: true, force: true });
	}, CASE_MS);

	test(
		"names the unheld mail instead of calling the desk empty, and repaints when it changes",
		async () => {
			const page = await onlyBoard.reuse();
			await page.click("#board-view-mails");
			await page.waitForFunction(
				() => {
					const document = (globalThis as unknown as { document: { body: { textContent: string | null } | null } })
						.document;
					return (document.body?.textContent ?? "").includes("nobody holds");
				},
				undefined,
				{ timeout: PAINT_MS },
			);
			const text = (await page.textContent("#board-desk-list")) ?? "";
			expect(text).toContain("1 message in an inbox nobody holds \u2014 /mails \u00b7 Unheld ends it");
			expect(text).not.toContain("no mail yet");
			expect(await keys(page)).toEqual([]);
			// A second unheld message and a card write that wakes a frame: the notice count alone moved,
			// so the list repaints only if its signature carries the unheld number.
			await landMessage(
				onlyBus,
				filed({ id: "m-unheld-2", to: "s-pruned", toLabel: "ops-pruned", kind: "ask", text: "still there?" }),
				clock.now() - 5_000,
			);
			const beforeWrite = await frames(page);
			const wrote = await onlyBoard.store.mutate(
				"1",
				{ kind: "note", text: "a card write wakes a frame" },
				LEAD,
				clock.now(),
			);
			expect(wrote).toMatchObject({ ok: true });
			await awaitFrame(page, { after: beforeWrite, timeoutMs: PAINT_MS });
			const repainted = (await page.textContent("#board-desk-list")) ?? "";
			expect(repainted).toContain("2 messages in inboxes nobody holds \u2014 /mails \u00b7 Unheld ends them");
			expect(repainted).not.toContain("no mail yet");
		},
		CASE_MS,
	);
});
