/**
 * What a repainted team-board frame leaves alone, and what it repaints.
 *
 * Ported from the retired Chrome suites under packages/pi-bytefly-team/extensions/team/view/:
 * hold.test.ts (6 browser cases) and repaint.test.ts (11 browser cases). hold.test.ts's
 * "a frame that never comes reds on the frame's own count, not on the paint budget" retires with
 * the old `awaitFrame`/`frames` frame-counter helper and is not carried here.
 *
 * Each case opens its own seeded board and page over the worker mount in one browser process per
 * file, so a write or a rename one case makes never reaches the next.
 */

import { beforeEach, describe, expect, test } from "../../../fixtures/test.ts";
import type { BoardStore } from "@gavin-hu/pi-bytefly-team/extensions/team/card/door.ts";
import { CHANGE_MS } from "@gavin-hu/pi-bytefly-team/extensions/team/view/client.ts";
import type { RosterSession } from "@gavin-hu/pi-bytefly-team/extensions/team/session/roster.ts";
import { NOW, openTeamBoard, type TeamBoardSession } from "../../../fixtures/board.ts";
import { advance, CORE, LEAD, seedWorkingBoard, TEST_CONTRACT } from "../../../fixtures/board-fixture.ts";
import type { BoardPage } from "../../../pages/board.page.ts";
import { TeamPage } from "../../../pages/team.page.ts";

/** How long a visible fact the page owes may take to appear. */
const WAIT_MS = 10_000;

/** The card the working fixture leaves in `execute`, held by `billing-core`. */
const HELD = "3";

/** The two sessions this page's bus holds, named through `names` rather than by their labels. */
function roster(now: number): RosterSession[] {
	return [
		{ id: String(LEAD.id ?? LEAD.label), label: LEAD.label, mode: "tui", lastSeen: now, mail: 0 },
		{ id: String(CORE.id ?? CORE.label), label: CORE.label, mode: "tui", lastSeen: now, mail: 0 },
	];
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
	await store.create(
		{ title: "Export orders as CSV", paths: ["src/reports"], note: "from the support thread" },
		LEAD,
		now,
	);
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

/** Wait until exactly these cards wear the mark, on the attribute rather than on a sleep. */
async function marks(board: BoardPage, ids: readonly string[]): Promise<void> {
	await expect(board.changedRows()).toHaveCount(ids.length, { timeout: WAIT_MS });
	for (const id of ids) {
		await expect(board.cardRowById(id)).toHaveAttribute("data-changed", "true", { timeout: WAIT_MS });
	}
}

describe("a frame holds and repaints the team board", () => {
	describe("what a frame leaves alone", () => {
		let session: TeamBoardSession;
		let names: Map<string, string>;

		beforeEach(async () => {
			names = new Map([[CORE.label, "kate"]]);
			session = await openTeamBoard({
				now: () => NOW,
				seed: seedWorkingBoard,
				roster,
				names,
			});
		});

		test("repaints a renamed holder's word with no write to the card", async () => {
			const board = session.page;
			await expect(board.cardOwnerById(HELD)).toHaveText("kate");
			expect(await board.cardOwnerTextById(HELD)).toBe("kate");
			// The team's record is renamed on the bus. No card file moves, so the roster is the whole of
			// what the next frame carries that this face prints.
			names.set(CORE.label, "katherine");
			// A write in another lane is what makes that frame land: the card this case watches is untouched.
			await session.store.create({ title: "A card nobody holds", paths: [] }, LEAD, NOW + 1_000);
			await expect(board.cardOwnerById(HELD)).toHaveText("katherine");
			expect(await board.cardOwnerTextById(HELD)).toBe("katherine");
			// The shared map outlives the document: put the word back for the case after this one.
			names.set(CORE.label, "kate");
		});

		test("leaves a neighbour's node and selection where a peer writes", async () => {
			const board = session.page;
			// The pool's two cards are siblings: a write to one is the neighbour's frame, not its own.
			await board.markCardTitles();
			await board.selectTitle("2");
			const before = await board.selectedText();
			expect(before.length).toBeGreaterThan(0);
			// The card's face is read before the write, because the fixture seeds card 1 with a note: an
			// absolute "1 note" is a count no write can reach.
			const notesBefore = await board.cardNotesText("1");
			await session.mutate("1", { kind: "note", text: "read by a peer" }, LEAD, NOW + 2_000);
			// The written card's own face says the frame landed: its note count moved.
			await expect(board.cardNotesChipById("1")).toContainText("2 notes", { timeout: WAIT_MS });
			expect(notesBefore).toBe("1 note");
			// The neighbour is the node it was, and the reader's selection is still on it.
			expect(await board.titleStillHeld("2")).toBe(true);
			expect(await board.selectedText()).toBe(before);
		});

		test("moves a card out of a lane without redrawing the one it leaves", async () => {
			const board = session.page;
			await board.markCardTitles();
			await board.selectTitle("2");
			const before = await board.selectedText();
			// A card leaves the pool for `plan`: the frame removes one node and inserts another, and the
			// pool's other card is not the frame's business.
			await advance(session.store, "1", "plan", { owner: LEAD }, NOW + 3_000);
			await expect(board.lane("plan").locator('.board-row[data-card="1"]')).toBeVisible();
			await expect(board.lane("backlog").locator('.board-row[data-card="1"]')).toHaveCount(0);
			expect(await board.titleStillHeld("2")).toBe(true);
			expect(await board.selectedText()).toBe(before);
		});

		test("keeps the rail's focus across a frame at the width that shows it", async () => {
			const board = session.page;
			// The rail is the narrow layout's only way to change lane, so this is the width where a
			// reader's focus lives on it.
			await board.setViewport(760, 900);
			await expect(board.pickerButton("execute")).toBeVisible();
			await board.focusPickerLane("execute");
			await board.markFocused();
			// A note in another lane moves no count on the rail: the rail is not rebuilt, so the button
			// the reader is on is the node it was.
			const notesBefore = await board.cardNotesText("2");
			await session.mutate("2", { kind: "note", text: "read by a peer" }, LEAD, NOW + 4_000);
			await expect(board.cardNotesChipById("2")).toContainText("2 notes", { timeout: WAIT_MS });
			expect(notesBefore).toBe("1 note");
			expect(await board.focusedStillHeld()).toBe(true);
			// A card arrives in the pool: the count moves, the rail is rebuilt, and the focus comes back
			// to the place the reader was on rather than to the top of the page.
			await session.store.create({ title: "One more to do", paths: [] }, LEAD, NOW + 5_000);
			await expect(board.pickerLaneCount("backlog")).toHaveText("3");
			expect(await board.focusedDataValue()).toBe("execute");
		});

		test("keeps the open record's selection, and follows a write to its own card", async () => {
			const board = session.page;
			await board.openCardById(HELD);
			await expect(board.dialog()).toBeVisible();
			await expect(board.dialogField("goal")).toBeVisible();
			// The contract's first line is prose a reader copies, so the panel must not be rewritten
			// under them while the frame carries somebody else's news.
			const before = await board.selectDialogField("goal");
			expect(before.length).toBeGreaterThan(0);
			// A note on another card is the board's news, not this record's.
			const notesBefore = await board.cardNotesText("1");
			await session.mutate("1", { kind: "note", text: "read by a peer" }, LEAD, NOW + 6_000);
			await expect(board.cardNotesChipById("1")).toContainText("2 notes", { timeout: WAIT_MS });
			expect(notesBefore).toBe("1 note");
			expect(await board.dialogFieldHeld("goal")).toBe(true);
			expect(await board.selectedText()).toBe(before);
			// A note on the open card is the record's own: the panel follows it.
			await session.mutate("3", { kind: "note", text: "the record follows its card" }, CORE, NOW + 7_000);
			await expect(board.dialogNotes()).toContainText("the record follows its card");
		});
	});

	describe("what a frame repaints", () => {
		let session: TeamBoardSession;

		beforeEach(async () => {
			session = await openTeamBoard({
				now: () => NOW,
				seed: seedRepaintBoard,
			});
		});

		test("repaints a card that gains a card waiting on it", async () => {
			const board = session.page;
			// The other half of a link is the reason line's, after a middot: one row for one edge.
			const holds = board.cardReasonById("2");
			await expect(holds).toContainText("holds up #1 (backlog) Export orders as CSV");
			// A third card is linked to the executing one: a write to another lane, the blocker unmoved.
			await session.mutate(
				"3",
				{ kind: "edit", title: undefined, paths: undefined, priority: undefined, dependsOn: ["2"] },
				LEAD,
				NOW + 10_000,
			);
			// The frame has landed once the edited card's own row carries the link it was given.
			await expect(board.cardReasonById("3")).toContainText("waits on #2");
			await expect(holds).toContainText(
				"holds up #1 (backlog) Export orders as CSV, #3 (backlog) Invoice totals round the wrong way",
			);
		});

		test("stamps every age in an open record, so the record's clock moves", async () => {
			const board = session.page;
			// The record is filled once per frame, and a frame arrives only when a card moves — so an
			// age written as text froze where its last frame caught it, while the face behind it ticked.
			await board.openCardById("2");
			await expect(board.dialog()).toBeVisible();
			const titles = await board.dialogAgeTitles();
			expect(titles).toContain("in this lane {age}");
			expect(titles).toContain("approved {age}");
			expect(titles).toContain("updated {age}");
			// The lane age rides the state line the head already draws, as the middot it always was.
			await expect(board.dialogField("since")).toHaveText(/^ · \S+$/);
			// A note's stamp is one too, on the card that carries a note.
			await board.press("Escape");
			await expect(board.dialog()).toBeHidden();
			await board.openCardById("1");
			await expect(board.dialog()).toBeVisible();
			await expect(board.dialogNoteStamps()).not.toHaveCount(0);
		});

		test("returns Esc's focus to the card after a frame rebuilt its lane", async () => {
			const board = session.page;
			await board.openCardById("1");
			await expect(board.dialog()).toBeVisible();
			// A peer's note on another card of the same lane rebuilds the lane the open record came from:
			// the node the dialog was opened from is gone by the time Esc looks for it.
			await session.mutate("3", { kind: "note", text: "read by a peer" }, LEAD, NOW + 30_000);
			await expect(board.cardNotesChipById("3")).toContainText("1 note");
			await board.press("Escape");
			await expect(board.dialog()).toBeHidden();
			// The id outlives the node: focus lands on the rebuilt title button, not on the document.
			expect(await board.focusedId()).toBe("card-title-1");
		});

		test("stamps a reason line whose sentence carries an age", async () => {
			const board = session.page;
			// One sentence on the board has an age inside it, so it is a sentence stamp rather than a
			// plain node: the ticker that moves the meta's age re-reads this whole line, and no frame has
			// to arrive for it to stay true.
			const stamp = await board.cardReasonStampFactsById("4");
			expect(stamp.wording).toBe("offered {age} — nobody took it");
			expect(stamp.sentence).toBe("1");
			expect(stamp.at).not.toBeNull();
			expect(stamp.text).toMatch(/^offered .+ — nobody took it$/);
			// And the line is that sentence once, not once plus a stale copy beside it.
			await expect(board.cardReasonById("4")).toHaveText(/^offered .+ — nobody took it$/);
		});

		test("repaints a card that stops waiting when its blocker is finished", async () => {
			const board = session.page;
			const reason = board.cardReasonById("1");
			await expect(reason).toHaveText("waits on #2 (execute) Wire retries into the webhook");
			// Another session finishes the blocker: its revision moves and the waiting card's own
			// record does not, so only the derived edge can say this frame is news.
			await advance(session.store, "2", "done", { owner: CORE }, NOW + 20_000);
			// The Done lane is folded at this fixture's size, so its cards are drawn and hidden.
			await expect(board.lane("done").locator('.board-row[data-card="2"]')).toBeAttached();
			// It waits on nothing now, so the edge is drawn the other way round: ready, readied by #2.
			await expect(reason).toHaveText("ready — waited on #2");
		});

		test("marks the card that moved and the one that just arrived, and then lets the mark go", async () => {
			const board = session.page;
			// A first frame is the whole board to somebody who just opened it, and marks nothing:
			// every card wearing the mark would say no more than the board itself does.
			await expect(board.changedRows()).toHaveCount(0);
			await session.mutate("3", { kind: "note", text: "read by a peer" }, LEAD, NOW + 10_000);
			await marks(board, ["3"]);
			// A card that has just arrived is news in the same way, and the one that moved before it
			// keeps the revision it had — so the mark is the card the frame is about, not the pile.
			await session.store.create({ title: "Settle refunds nightly", paths: [] }, LEAD, NOW + 11_000);
			await marks(board, ["6"]);
			// The window is a breath, not a state: the board goes quiet and the mark leaves.
			await board.clockFastForward(CHANGE_MS);
			await marks(board, []);
		});

		test("marks a moved card with a ring the note's paper cannot swallow", async () => {
			const board = session.page;
			// Execute's own paper is the accent's soft tone, so a fill would have painted this card the
			// colour it already is and the mark would have said nothing. The mark is a ring for that
			// reason, and this case reads the computed style rather than the attribute: a rule that
			// loses to the paper at equal specificity — whatever order the two land in — fails here.
			// A card of this case's own, walked to Execute.
			const executing = await session.store.create({ title: "Settle refunds nightly", paths: [] }, CORE, NOW + 39_000);
			await advance(session.store, executing.id, "execute", { owner: CORE }, NOW + 39_500);
			await expect(board.cardRowById(executing.id)).toBeVisible();
			// The card arrived a moment ago, so it is news itself: fast-forward its window away,
			// so what this case reads is the card at rest rather than the mark it was born with.
			await board.clockFastForward(CHANGE_MS);
			await expect(board.cardRowById(executing.id)).not.toHaveAttribute("data-changed", "true");
			const resting = await board.cardStyleById(executing.id);
			// The note is the holder's: a card in a lane with an owner refuses anyone else's, and this card
			// was walked to Execute by billing-core.
			await session.mutate(executing.id, { kind: "note", text: "read by a peer" }, CORE, NOW + 40_000);
			// This card's own attribute, not the set: the frame that carries the note may still be the one
			// that carried the card's arrival, and the mark is about this card either way.
			await expect(board.cardRowById(executing.id)).toHaveAttribute("data-changed", "true");
			const marked = await board.cardStyleById(executing.id);
			// The paper is the lane's, before and after: the mark does not repaint the identity of the
			// card it marks, which is also what keeps it visible on the lane whose paper is its colour.
			expect(marked.background).toBe(resting.background);
			expect(marked.outline).toBe(`2px solid ${marked.outlineColor}`);
			expect(marked.outlineColor).not.toBe(marked.background);
			expect(marked.offset).toBe("-2px");
			// And the state leaves no ring behind once the window closes.
			await board.clockFastForward(CHANGE_MS);
			await expect(board.cardRowById(executing.id)).not.toHaveAttribute("data-changed", "true");
			expect((await board.cardStyleById(executing.id)).outline).toBe(resting.outline);
		});

		test("keeps the reader's card when a frame rebuilds its lane", async () => {
			const board = session.page;
			// j walks the drawn cards and reads the focused one, so a frame that took the focus
			// would restart the walk at the first card rather than moving on from this one.
			await board.press("j");
			expect(await board.focusedId()).toBe("card-title-1");
			await session.mutate("3", { kind: "note", text: "read by a peer" }, LEAD, NOW + 10_000);
			await expect(board.cardNotesChipById("3")).toContainText("1 note");
			// The lane was rebuilt whole, and the id outlived the node it named.
			expect(await board.focusedId()).toBe("card-title-1");
			await board.press("j");
			expect(await board.focusedId()).toBe("card-title-3");
		});

		test("draws no contract row a card still owes, and draws it when the line lands", async () => {
			const board = session.page;
			// The record a `contract` call leaves when it names some of the lines: the writer fills the
			// rest as empty, and the dialog's reason already names the owed one — so the row is not drawn.
			// An empty cell under a heading reads as a value that went missing, not one nobody wrote.
			const owed = await session.store.create({ title: "A line still owed", paths: [] }, LEAD, NOW + 20_000);
			await write(session.store, owed.id, { kind: "claim" }, LEAD, NOW + 20_001);
			const plan = { record: `${owed.id}.md` };
			await write(
				session.store,
				owed.id,
				{ kind: "contract", artifact: plan, goal: "G", scopeOut: "S" },
				LEAD,
				NOW + 20_002,
			);
			await board.openCardById(owed.id);
			await expect(board.dialog()).toBeVisible();
			await expect(board.dialogField("acceptance")).toBeHidden();
			await expect(board.dialogField("acceptance-label")).toBeHidden();
			await expect(board.dialogField("reason")).toContainText("missing acceptance");
			// The line arrives by the same writer; the dialog draws the row, and its label with it.
			await write(
				session.store,
				owed.id,
				{ kind: "contract", artifact: plan, acceptance: "A retried delivery leaves one order" },
				LEAD,
				NOW + 20_003,
			);
			await expect(board.dialogField("acceptance")).toBeVisible();
			await expect(board.dialogField("acceptance")).toHaveText("A retried delivery leaves one order");
			await expect(board.dialogField("acceptance-label")).toBeVisible();
		});

		test("draws the queue from the rollup the frame named by id", async () => {
			const board = session.page;
			const team = new TeamPage(board.page);
			// The asks are the band at the top of the works, so the tab the page opens on shows them: no switch to reach them.
			await expect(team.bandQueueRows().first()).toBeVisible();
			// The queue is built from the rollup, and the rollup on the wire is a list of card ids: a row
			// can only be drawn if `paintFrame` expanded those names against the lanes the same frame
			// carries. The seed's one ask is a contract nobody has read, so its title is what proves the
			// card itself arrived rather than a name nothing resolved.
			const drawn = await team.bandQueueRowTexts();
			expect(drawn.some((text) => text.includes("Round totals at the boundary"))).toBe(true);
		});

		test("writes the repository into the label's isolate, never over it", async () => {
			const board = session.page;
			// The header is the server's, so the isolate is in the document before any frame paints.
			expect(await board.repoIsolate()).toBe(true);
			const printed = await board.repoText();
			// A card arrives, which is a frame, and the frame rewrites the subject's name.
			const added = await session.store.create({ title: "A card the frame carries", paths: [] }, LEAD, NOW + 30_000);
			await expect(board.cardRowById(added.id)).toBeAttached();
			// The same name in the same isolate: a write over the span would leave the text and drop
			// the element, and a name opening with a dot would then be reordered by the row's rtl.
			expect(await board.repoText()).toBe(printed);
			expect(await board.repoIsolate()).toBe(true);
		});
	});
});

describe("a frame updates the open record's path collision", () => {
	test("repaints the dialog's path hint when a peer starts naming the same path", async () => {
		const live = await openTeamBoard({
			now: () => NOW,
			roster,
			seed: async (store, now) => {
				const mine = await store.create({ title: "Mine", paths: ["lib/surface"] }, LEAD, now);
				const claimed = await store.mutate(mine.id, { kind: "claim" }, LEAD, now);
				if (!claimed.ok) throw new Error(claimed.error);
				const theirs = await store.create({ title: "Theirs", paths: ["lib/other"] }, LEAD, now + 1);
				const held = await store.mutate(theirs.id, { kind: "claim" }, CORE, now + 1);
				if (!held.ok) throw new Error(held.error);
			},
		});
		const board = live.page;
		await expect(board.cardRowById("1")).toBeVisible({ timeout: WAIT_MS });
		await board.openCardById("1");
		await expect(board.dialog()).toBeVisible();
		const hint = board.page.locator("#card-dialog-path-list .bf-tag").first();
		await expect(hint).toHaveAttribute("title", "lib/surface");

		await live.mutate(
			"2",
			{ kind: "edit", title: undefined, paths: ["lib/surface/web"], priority: undefined },
			CORE,
			NOW + 10_000,
		);
		await expect(hint).toHaveAttribute("title", /also named by #2/);
	});
});
