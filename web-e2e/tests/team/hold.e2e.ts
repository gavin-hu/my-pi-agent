/**
 * What a repainted frame leaves alone, and what it repaints.
 *
 * Ported from the two retired Chrome suites under packages/pi-bytefly-team/extensions/team/view/:
 * hold.test.ts (6 browser cases) and repaint.test.ts (11 browser cases). hold.test.ts's
 * "a frame that never comes reds on the frame's own count, not on the paint budget" retires with
 * the old `awaitFrame`/`frames` frame-counter helper and is not carried here.
 *
 * Each case opens its own board, server and page in one browser process per file, so a write or a
 * rename one case makes never reaches the next.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, test } from "bun:test";
import { type Browser, expect, type Page } from "@playwright/test";
import type { BoardStore } from "@gavin-hu/pi-bytefly-team/extensions/team/card/door.ts";
import type { RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { NOW, openTeamBoard, type TeamBoardSession } from "../../fixtures/board.ts";
import { advance, CORE, LEAD, seedWorkingBoard, TEST_CONTRACT } from "../../fixtures/board-fixture.ts";
import { findChrome, launchChrome } from "../../fixtures/chrome.ts";
import { type ElementLike, focusedId } from "../../fixtures/dom.ts";
import { HOOK_TIMEOUT_MS } from "../../playwright.config.ts";

const chrome = findChrome();

/** How long a visible fact the page owes may take to appear. */
const WAIT_MS = 10_000;

/** The short clock pair repaint.test.ts drove the page on: the mark leaves in half a second. */
const SHORT_PERIODS = { changeMs: 500, ageTickMs: 100 } as const;

/** The card the working fixture leaves in `execute`, held by `billing-core`. */
const HELD = '[data-card="3"]';

/** The two sessions this page's bus holds, named through `names` rather than by their labels. */
function roster(now: number): RosterSession[] {
	return [
		{ id: String(LEAD.id ?? LEAD.label), label: LEAD.label, mode: "tui", lastSeen: now, mail: 0 },
		{ id: String(CORE.id ?? CORE.label), label: CORE.label, mode: "tui", lastSeen: now, mail: 0 },
	];
}

/** The browser's document, as much of it as the hold suite reads. */
interface HoldDoc {
	querySelector(selector: string): HoldNode | null;
	querySelectorAll(selector: string): ArrayLike<HoldNode>;
	getSelection(): HoldSelection | null;
	createRange(): { selectNodeContents(node: HoldNode): void };
}

interface HoldNode {
	__held?: boolean;
	textContent: string | null;
	getAttribute(name: string): string | null;
	querySelector(selector: string): HoldNode | null;
}

interface HoldSelection {
	toString(): string;
	removeAllRanges(): void;
	addRange(range: unknown): void;
}

/** Mark every drawn card's title, so a later read can ask whether it is still the same node. */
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

/** Apply one store write during seeding, throwing on refusal. */
async function write(
	store: BoardStore,
	id: string,
	op: Parameters<BoardStore["mutate"]>[1],
	actor: Parameters<BoardStore["mutate"]>[2],
	at: number,
): Promise<void> {
	const result = await store.mutate(id, op, actor, at);
	if (!result.ok) throw new Error(`writing #${id}: ${result.error}`);
}

/**
 * Two cards waiting on a third, which is executing: the blocker is in a lane of its own, so
 * finishing it, or linking one more card to it, is a write to a lane the reader is not in.
 */
async function seedRepaintBoard(store: BoardStore, now: number): Promise<void> {
	await store.create({ title: "Export orders as CSV", paths: ["src/reports"], note: "from the support thread" }, LEAD, now);
	const blocker = await store.create({ title: "Wire retries into the webhook", paths: [] }, CORE, now + 1_000);
	await advance(store, blocker.id, "execute", { owner: CORE }, now + 2_000);
	await store.create({ title: "Invoice totals round the wrong way", paths: [] }, LEAD, now + 3_000);
	// The link a session writes: one id on the waiting card, so the blocker's file is untouched.
	await write(
		store,
		"1",
		{ kind: "edit", title: undefined, paths: undefined, priority: undefined, dependsOn: [blocker.id] },
		LEAD,
		now + 4_000,
	);
	// And one offered to a team that never took it: the page's one aged sentence.
	const offered = await store.create({ title: "Refunds land in the wrong currency", paths: [] }, LEAD, now + 5_000);
	await write(store, offered.id, { kind: "offer" }, LEAD, now + 6_000);
	// The seat's own ask: a complete contract nobody has read.
	const planned = await store.create({ title: "Round totals at the boundary", paths: [] }, CORE, now + 7_000);
	await write(store, planned.id, { kind: "claim" }, CORE, now + 8_000);
	await write(
		store,
		planned.id,
		{ kind: "contract", artifact: { record: "repaint.md" }, ...TEST_CONTRACT },
		CORE,
		now + 9_000,
	);
}

/** Whether the toolbar's subject still carries the label's isolate. */
async function isolated(page: Page): Promise<boolean> {
	return page.locator("#board-repo").evaluate((node) => {
		const repo = node as unknown as { querySelector(selector: string): unknown };
		return repo.querySelector("bdi") !== null;
	});
}

/** The ids wearing the change mark, in the order the page draws them. */
async function changed(page: Page): Promise<string[]> {
	return page.locator("#board-lanes [data-changed]").evaluateAll((nodes) =>
		Array.from(nodes as unknown as ArrayLike<ElementLike>, (node) => node.getAttribute("data-card") ?? ""),
	);
}

/** Wait until exactly these cards wear the mark, on the attribute rather than on a sleep. */
async function marks(page: Page, ids: readonly string[]): Promise<void> {
	await expect
		.poll(() => changed(page), { timeout: WAIT_MS, intervals: [20, 20, 50, 100, 200] })
		.toEqual(ids);
}

/** One card row's computed ring and paper, read for the ring case. */
interface RingStyle {
	background: string;
	outline: string;
	outlineColor: string;
	outlineStyle: string;
	offset: string;
}

async function readStyle(page: Page, selector: string): Promise<RingStyle> {
	return page.locator(selector).evaluate((node) => {
		const style = (
			globalThis as unknown as {
				getComputedStyle(node: unknown): {
					backgroundColor: string;
					outlineColor: string;
					outlineStyle: string;
					outlineWidth: string;
					outlineOffset: string;
				};
			}
		).getComputedStyle(node);
		return {
			background: style.backgroundColor,
			outline: `${style.outlineWidth} ${style.outlineStyle} ${style.outlineColor}`,
			outlineColor: style.outlineColor,
			outlineStyle: style.outlineStyle,
			offset: style.outlineOffset,
		};
	});
}

describe.skipIf(chrome === undefined)("a frame holds and repaints the team board", () => {
	let browser: Browser;

	beforeAll(async () => {
		browser = await launchChrome(chrome ?? "");
	}, HOOK_TIMEOUT_MS);

	afterAll(async () => {
		await browser?.close();
	}, HOOK_TIMEOUT_MS);

	describe("what a frame leaves alone", () => {
		let session: TeamBoardSession;
		let names: Map<string, string>;

		beforeEach(async () => {
			names = new Map([[CORE.label, "kate"]]);
			session = await openTeamBoard(browser, {
				now: () => NOW,
				seed: seedWorkingBoard,
				roster,
				names,
			});
		}, HOOK_TIMEOUT_MS);

		afterEach(async () => {
			await session?.close();
		}, HOOK_TIMEOUT_MS);

		test("repaints a renamed holder's word with no write to the card", async () => {
			const page = session.page.page;
			await expect(page.locator(`${HELD} .board-row__owner`)).toHaveText("kate");
			expect(await holder(page)).toBe("kate");
			// The team's record is renamed on the bus. No card file moves, so the roster is the whole of
			// what the next frame carries that this face prints.
			names.set(CORE.label, "katherine");
			// A write in another lane is what makes that frame land: the card this case watches is untouched.
			await session.store.create({ title: "A card nobody holds", paths: [] }, LEAD, NOW + 1_000);
			await expect(page.locator(`${HELD} .board-row__owner`)).toHaveText("katherine");
			expect(await holder(page)).toBe("katherine");
			// The shared map outlives the document: put the word back for the case after this one.
			names.set(CORE.label, "kate");
		});

		test("leaves a neighbour's node and selection where a peer writes", async () => {
			const page = session.page.page;
			// The pool's two cards are siblings: a write to one is the neighbour's frame, not its own.
			await markTitles(page);
			await selectTitle(page, "2");
			const before = await selectedText(page);
			expect(before.length).toBeGreaterThan(0);
			// The card's face is read before the write, because the fixture seeds card 1 with a note: an
			// absolute "1 note" is a count no write can reach.
			const notesBefore = await page.textContent('[data-card="1"] .board-row__notes');
			await session.mutate("1", { kind: "note", text: "read by a peer" }, LEAD, NOW + 2_000);
			// The written card's own face says the frame landed: its note count moved.
			await expect
				.poll(() => page.textContent('[data-card="1"] .board-row__notes'))
				.not.toBe(notesBefore);
			// The neighbour is the node it was, and the reader's selection is still on it.
			expect(await heldTitle(page, "2")).toBe(true);
			expect(await selectedText(page)).toBe(before);
		});

		test("moves a card out of a lane without redrawing the one it leaves", async () => {
			const page = session.page.page;
			await markTitles(page);
			await selectTitle(page, "2");
			const before = await selectedText(page);
			// A card leaves the pool for `plan`: the frame removes one node and inserts another, and the
			// pool's other card is not the frame's business.
			await advance(session.store, "1", "plan", { owner: LEAD }, NOW + 3_000);
			await expect(page.locator('#lane-plan .board-row[data-card="1"]')).toBeVisible();
			await expect(page.locator('#lane-backlog .board-row[data-card="1"]')).toHaveCount(0);
			expect(await heldTitle(page, "2")).toBe(true);
			expect(await selectedText(page)).toBe(before);
		});

		test("keeps the rail's focus across a frame at the width that shows it", async () => {
			const page = session.page.page;
			// The rail is the narrow layout's only way to change lane, so this is the width where a
			// reader's focus lives on it.
			await page.setViewportSize({ width: 760, height: 900 });
			await expect(page.locator('#board-picker [data-value="execute"]')).toBeVisible();
			await page.focus('#board-picker [data-value="execute"]');
			await page.evaluate(() => {
				const doc = (globalThis as unknown as { document: { activeElement: HoldNode | null } }).document;
				if (doc.activeElement !== null) doc.activeElement.__held = true;
			});
			// A note in another lane moves no count on the rail: the rail is not rebuilt, so the button
			// the reader is on is the node it was.
			const notesBefore = await page.textContent('[data-card="2"] .board-row__notes');
			await session.mutate("2", { kind: "note", text: "read by a peer" }, LEAD, NOW + 4_000);
			await expect
				.poll(() => page.textContent('[data-card="2"] .board-row__notes'))
				.not.toBe(notesBefore);
			expect(await railHeld(page)).toBe(true);
			// A card arrives in the pool: the count moves, the rail is rebuilt, and the focus comes back
			// to the place the reader was on rather than to the top of the page.
			await session.store.create({ title: "One more to do", paths: [] }, LEAD, NOW + 5_000);
			await expect(page.locator('#board-picker [data-value="backlog"] .bf-tabs__count')).toHaveText("3");
			expect(await railFocus(page)).toBe("execute");
		});

		test("keeps the open record's selection, and follows a write to its own card", async () => {
			const page = session.page.page;
			await page.click(`${HELD} .bf-row__title`);
			await expect(page.locator("#board-card-dialog")).toBeVisible();
			await expect(page.locator("#card-dialog-goal")).toBeVisible();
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
			// A note on another card is the board's news, not this record's.
			const notesBefore = await page.textContent('[data-card="1"] .board-row__notes');
			await session.mutate("1", { kind: "note", text: "read by a peer" }, LEAD, NOW + 6_000);
			await expect
				.poll(() => page.textContent('[data-card="1"] .board-row__notes'))
				.not.toBe(notesBefore);
			expect(await dialogHeld(page)).toBe(true);
			expect(await selectedText(page)).toBe(before);
			// A note on the open card is the record's own: the panel follows it.
			await session.mutate("3", { kind: "note", text: "the record follows its card" }, CORE, NOW + 7_000);
			await expect(page.locator("#card-dialog-notes")).toContainText("the record follows its card");
		});
	});

	describe("what a frame repaints", () => {
		let session: TeamBoardSession;

		beforeEach(async () => {
			session = await openTeamBoard(browser, {
				now: () => NOW,
				seed: seedRepaintBoard,
				periods: SHORT_PERIODS,
			});
		}, HOOK_TIMEOUT_MS);

		afterEach(async () => {
			await session?.close();
		}, HOOK_TIMEOUT_MS);

		test("repaints a card that gains a card waiting on it", async () => {
			const page = session.page.page;
			// The other half of a link is the reason line's, after a middot: one row for one edge.
			const holds = page.locator('#lane-execute .board-row[data-card="2"] .bf-row__reason');
			await expect(holds).toContainText("holds up #1 (backlog) Export orders as CSV");
			// A third card is linked to the executing one: a write to another lane, the blocker unmoved.
			await session.mutate(
				"3",
				{ kind: "edit", title: undefined, paths: undefined, priority: undefined, dependsOn: ["2"] },
				LEAD,
				NOW + 10_000,
			);
			// The frame has landed once the edited card's own row carries the link it was given.
			await expect(page.locator('#lane-backlog .board-row[data-card="3"] .bf-row__reason')).toContainText(
				"waits on #2",
			);
			await expect(holds).toContainText(
				"holds up #1 (backlog) Export orders as CSV, #3 (backlog) Invoice totals round the wrong way",
			);
		});

		test("stamps every age in an open record, so the record's clock moves", async () => {
			const page = session.page.page;
			// The record is filled once per frame, and a frame arrives only when a card moves — so an
			// age written as text froze where its last frame caught it, while the face behind it ticked.
			await page.click('#lane-execute .board-row[data-card="2"] .bf-row__title');
			await expect(page.locator("#board-card-dialog")).toBeVisible();
			const titles = await page
				.locator("#board-card-dialog [data-at]")
				.evaluateAll((nodes) =>
					Array.from(nodes as unknown as ArrayLike<ElementLike>, (node) => node.getAttribute("data-at-title") ?? ""),
				);
			expect(titles).toContain("in this lane {age}");
			expect(titles).toContain("approved {age}");
			expect(titles).toContain("updated {age}");
			// The lane age rides the state line the head already draws, as the middot it always was.
			await expect(page.locator("#card-dialog-since")).toHaveText(/^ · \S+$/);
			// A note's stamp is one too, on the card that carries a note.
			await page.keyboard.press("Escape");
			await expect(page.locator("#board-card-dialog")).toBeHidden();
			await page.click('#lane-backlog .board-row[data-card="1"] .bf-row__title');
			await expect(page.locator("#board-card-dialog")).toBeVisible();
			await expect(page.locator("#card-dialog-notes [data-at]")).not.toHaveCount(0);
		});

		test("returns Esc's focus to the card after a frame rebuilt its lane", async () => {
			const page = session.page.page;
			await page.click('#lane-backlog .board-row[data-card="1"] .bf-row__title');
			await expect(page.locator("#board-card-dialog")).toBeVisible();
			// A peer's note on another card of the same lane rebuilds the lane the open record came from:
			// the node the dialog was opened from is gone by the time Esc looks for it.
			await session.mutate("3", { kind: "note", text: "read by a peer" }, LEAD, NOW + 30_000);
			await expect(page.locator('#lane-backlog .board-row[data-card="3"] .board-row__notes')).toContainText("1 note");
			await page.keyboard.press("Escape");
			await expect(page.locator("#board-card-dialog")).toBeHidden();
			// The id outlives the node: focus lands on the rebuilt title button, not on the document.
			expect(await focusedId(page)).toBe("card-title-1");
		});

		test("stamps a reason line whose sentence carries an age", async () => {
			const page = session.page.page;
			// One sentence on the board has an age inside it, so it is a sentence stamp rather than a
			// plain node: the ticker that moves the meta's age re-reads this whole line, and no frame has
			// to arrive for it to stay true.
			const stamp = await page
				.locator('#lane-backlog .board-row[data-card="4"] .bf-row__reason [data-at]')
				.evaluate((node) => {
					const element = node as unknown as ElementLike;
					return {
						at: element.getAttribute("data-at"),
						wording: element.getAttribute("data-at-title"),
						sentence: element.getAttribute("data-at-sentence"),
						text: element.textContent ?? "",
					};
				});
			expect(stamp.wording).toBe("offered {age} — nobody took it");
			expect(stamp.sentence).toBe("1");
			expect(stamp.at).not.toBeNull();
			expect(stamp.text).toMatch(/^offered .+ — nobody took it$/);
			// And the line is that sentence once, not once plus a stale copy beside it.
			await expect(page.locator('#lane-backlog .board-row[data-card="4"] .bf-row__reason')).toHaveText(
				/^offered .+ — nobody took it$/,
			);
		});

		test("repaints a card that stops waiting when its blocker is finished", async () => {
			const page = session.page.page;
			const reason = page.locator('#lane-backlog .board-row[data-card="1"] .bf-row__reason');
			await expect(reason).toHaveText("waits on #2 (execute) Wire retries into the webhook");
			// Another session finishes the blocker: its revision moves and the waiting card's own
			// record does not, so only the derived edge can say this frame is news.
			await advance(session.store, "2", "done", { owner: CORE }, NOW + 20_000);
			// The Done lane is folded at this fixture's size, so its cards are drawn and hidden.
			await expect(page.locator('#lane-done .board-row[data-card="2"]')).toBeAttached();
			// It waits on nothing now, so the edge is drawn the other way round: ready, readied by #2.
			await expect(reason).toHaveText("ready — waited on #2");
		});

		test("marks the card that moved and the one that just arrived, and then lets the mark go", async () => {
			const page = session.page.page;
			// A first frame is the whole board to somebody who just opened it, and marks nothing:
			// every card wearing the mark would say no more than the board itself does.
			await expect(page.locator("#board-lanes [data-changed]")).toHaveCount(0);
			await session.mutate("3", { kind: "note", text: "read by a peer" }, LEAD, NOW + 10_000);
			await marks(page, ["3"]);
			// A card that has just arrived is news in the same way, and the one that moved before it
			// keeps the revision it had — so the mark is the card the frame is about, not the pile.
			await session.store.create({ title: "Settle refunds nightly", paths: [] }, LEAD, NOW + 11_000);
			await marks(page, ["6"]);
			// The window is a breath, not a state: the board goes quiet and the mark leaves.
			await marks(page, []);
		});

		test("marks a moved card with a ring the note's paper cannot swallow", async () => {
			const page = session.page.page;
			// Execute's own paper is the accent's soft tone, so a fill would have painted this card the
			// colour it already is and the mark would have said nothing. The mark is a ring for that
			// reason, and this case reads the computed style rather than the attribute: a rule that
			// loses to the paper at equal specificity — whatever order the two land in — fails here.
			const card = '#lane-execute .board-row[data-card="%s"]';
			// A card of this case's own, walked to Execute.
			const executing = await session.store.create(
				{ title: "Settle refunds nightly", paths: [] },
				CORE,
				NOW + 39_000,
			);
			await advance(session.store, executing.id, "execute", { owner: CORE }, NOW + 39_500);
			const selector = card.replace("%s", executing.id);
			await expect(page.locator(selector)).toBeVisible();
			// The card arrived a moment ago, so it is news itself: wait for its ring to go, so what this
			// case reads is the card at rest rather than the mark it was born with.
			await expect
				.poll(async () => (await readStyle(page, selector)).outlineStyle, {
					timeout: WAIT_MS,
					intervals: [20, 20, 50, 100, 200],
				})
				.toBe("none");
			const resting = await readStyle(page, selector);
			// The note is the holder's: a card in a lane with an owner refuses anyone else's, and this card
			// was walked to Execute by billing-core.
			await session.mutate(executing.id, { kind: "note", text: "read by a peer" }, CORE, NOW + 40_000);
			// This card's own attribute, not the set: the frame that carries the note may still be the one
			// that carried the card's arrival, and the mark is about this card either way.
			await expect(page.locator(selector)).toHaveAttribute("data-changed", "true");
			const marked = await readStyle(page, selector);
			// The paper is the lane's, before and after: the mark does not repaint the identity of the
			// card it marks, which is also what keeps it visible on the lane whose paper is its colour.
			expect(marked.background).toBe(resting.background);
			expect(marked.outline).toBe(`2px solid ${marked.outlineColor}`);
			expect(marked.outlineColor).not.toBe(marked.background);
			expect(marked.offset).toBe("-2px");
			// And the state leaves no ring behind once the window closes.
			await expect
				.poll(async () => (await readStyle(page, selector)).outlineStyle, {
					timeout: WAIT_MS,
					intervals: [20, 50, 100, 200],
				})
				.toBe("none");
			await expect(page.locator(selector)).not.toHaveAttribute("data-changed", "true");
			expect((await readStyle(page, selector)).outline).toBe(resting.outline);
		});

		test("keeps the reader's card when a frame rebuilds its lane", async () => {
			const page = session.page.page;
			// j walks the drawn cards and reads the focused one, so a frame that took the focus
			// would restart the walk at the first card rather than moving on from this one.
			await page.keyboard.press("j");
			expect(await focusedId(page)).toBe("card-title-1");
			await session.mutate("3", { kind: "note", text: "read by a peer" }, LEAD, NOW + 10_000);
			await expect(page.locator('#lane-backlog .board-row[data-card="3"] .board-row__notes')).toContainText("1 note");
			// The lane was rebuilt whole, and the id outlived the node it named.
			expect(await focusedId(page)).toBe("card-title-1");
			await page.keyboard.press("j");
			expect(await focusedId(page)).toBe("card-title-3");
		});

		test("draws no contract row a card still owes, and draws it when the line lands", async () => {
			const page = session.page.page;
			// The record a `contract` call leaves when it names some of the lines: the writer fills the
			// rest as empty, and the dialog's reason already names the owed one — so the row is not drawn.
			// An empty cell under a heading reads as a value that went missing, not one nobody wrote.
			const owed = await session.store.create({ title: "A line still owed", paths: [] }, LEAD, NOW + 20_000);
			await write(session.store, owed.id, { kind: "claim" }, LEAD, NOW + 20_001);
			const plan = { record: `${owed.id}.md` };
			const partial = await session.store.mutate(
				owed.id,
				{ kind: "contract", artifact: plan, goal: "G", scopeOut: "S" },
				LEAD,
				NOW + 20_002,
			);
			if (!partial.ok) throw new Error(partial.error);
			await page.click(`#lane-plan .board-row[data-card="${owed.id}"] .bf-row__title`);
			await expect(page.locator("#board-card-dialog")).toBeVisible();
			await expect(page.locator("#card-dialog-acceptance")).toBeHidden();
			await expect(page.locator("#card-dialog-acceptance-label")).toBeHidden();
			await expect(page.locator("#card-dialog-reason")).toContainText("missing acceptance");
			// The line arrives by the same writer; the dialog draws the row, and its label with it.
			const filled = await session.store.mutate(
				owed.id,
				{ kind: "contract", artifact: plan, acceptance: "A retried delivery leaves one order" },
				LEAD,
				NOW + 20_003,
			);
			if (!filled.ok) throw new Error(filled.error);
			await expect(page.locator("#card-dialog-acceptance")).toBeVisible();
			await expect(page.locator("#card-dialog-acceptance")).toHaveText("A retried delivery leaves one order");
			await expect(page.locator("#card-dialog-acceptance-label")).toBeVisible();
		});

		test("draws the queue from the rollup the frame named by id", async () => {
			const page = session.page.page;
			// The asks are the band at the top of the works, so the tab the page opens on shows them: no switch to reach them.
			await expect(page.locator("#board-band .board-queue__row").first()).toBeVisible();
			// The queue is built from the rollup, and the rollup on the wire is a list of card ids: a row
			// can only be drawn if `paintFrame` expanded those names against the lanes the same frame
			// carries. The seed's one ask is a contract nobody has read, so its title is what proves the
			// card itself arrived rather than a name nothing resolved.
			const drawn = await page
				.locator("#board-band .board-queue__row")
				.evaluateAll((nodes) =>
					Array.from(nodes as unknown as ArrayLike<ElementLike>, (node) => (node.textContent ?? "").trim()),
				);
			expect(drawn.some((text) => text.includes("Round totals at the boundary"))).toBe(true);
		});

		test("writes the repository into the label's isolate, never over it", async () => {
			const page = session.page.page;
			// The header is the server's, so the isolate is in the document before any frame paints.
			expect(await isolated(page)).toBe(true);
			const printed = await page.textContent("#board-repo");
			// A card arrives, which is a frame, and the frame rewrites the subject's name.
			const added = await session.store.create(
				{ title: "A card the frame carries", paths: [] },
				LEAD,
				NOW + 30_000,
			);
			await expect(page.locator(`[data-card="${added.id}"]`)).toBeAttached();
			// The same name in the same isolate: a write over the span would leave the text and drop
			// the element, and a name opening with a dot would then be reordered by the row's rtl.
			expect(await page.textContent("#board-repo")).toBe(printed);
			expect(await isolated(page)).toBe(true);
		});
	});
});
