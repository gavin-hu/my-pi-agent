/**
 * The board page and the served team board, over the paired fixture and the working seed.
 *
 * The shipped board cases carry the paired board fixture; the served-page cases cover lanes,
 * folding, keyboard tab switching, counters, card faces, notes, marks, live writes and the
 * footer. Static geometry is owned by the team-board visual cells, and the markup/CSS facts
 * lifted from this file live in the team view's Bun suites.
 */

import { beforeEach, describe, expect, test } from "../../../fixtures/test.ts";
import { join } from "node:path";
import { rmSync, writeFileSync } from "node:fs";
import { type BoardSession, CARDS, FLOW_CONTRACT, LEAD, openBoardSession } from "../../../fixtures/board.ts";
import { CORE, seedWorkingBoard } from "../../../fixtures/board-fixture.ts";
import { type TeamBoardSession, openTeamBoard } from "../../../fixtures/board.ts";

/** A fixed clock: the page prints ages, and a test that read the wall clock would drift. */
const NOW = 1_760_000_000_000;
const clock = { now: () => NOW };

const WHERE = "~/.pi/agent/board/behaviour";
const ROOT = "/Users/someone/my-pi-agent";
const REPO = "my-pi-agent";

describe("the shipped board page", () => {
	let session: BoardSession;

	beforeEach(async () => {
		session = await openBoardSession();
	});

	test("draws each lane with the seeded cards", async () => {
		const board = session.page;
		for (const lane of ["backlog", "plan", "execute", "blocked", "done"] as const) {
			await expect(board.laneSection(lane)).toBeVisible();
		}
		await expect(board.cardInLane("backlog", CARDS.flow)).toBeVisible();
		await expect(board.cardInLane("backlog", CARDS.backlog)).toBeVisible();
		await expect(board.cardInLane("execute", CARDS.working)).toBeVisible();
		await expect(board.cardInLane("done", CARDS.done)).toBeVisible();
		expect(await board.titlesIn("execute")).toEqual([CARDS.working]);
	});

	test("opens a card's record and closes it", async () => {
		const board = session.page;
		await board.openCard(CARDS.working);
		await expect(board.dialog()).toBeVisible();
		await expect(board.dialogTitle()).toHaveText(CARDS.working);
		await expect(board.dialogField("goal")).toHaveText("A webhook order is stored once");
		await expect(board.dialogField("acceptance")).toHaveText("A retried delivery leaves one order");
		await expect(board.dialogField("verify")).toHaveText(FLOW_CONTRACT.verify);
		await expect(board.dialogSign()).toContainText("approved by the person");

		await board.press("Escape");
		await expect(board.dialog()).toBeHidden();

		await board.openCard(CARDS.working);
		await expect(board.dialog()).toBeVisible();
		await board.closeCard();
		await expect(board.dialog()).toBeHidden();
	});

	test("shows a new card written to the store", async () => {
		const board = session.page;
		const before = await board.markDocument("__e2eMarker");
		expect(before).toBe(true);

		await session.store.create({ title: "Add CSV totals", paths: ["src/reports/totals"] }, LEAD, session.tick());
		await expect(board.cardInLane("backlog", "Add CSV totals")).toBeVisible();
		const sameDocument = await board.documentMarked("__e2eMarker");
		expect(sameDocument).toBe(true);
	});
});

describe("the served page", () => {
	let session: TeamBoardSession;

	beforeEach(async () => {
		session = await openTeamBoard({
			now: clock.now,
			seed: seedWorkingBoard,
			display: { repo: REPO, root: ROOT, where: WHERE },
		});
	});

	test("paints the initial snapshot from its island before a stream frame", async () => {
		await session.close();
		session = await openTeamBoard({
			now: clock.now,
			seed: seedWorkingBoard,
			display: { repo: REPO, root: ROOT, where: WHERE },
			deferInitialFrame: true,
		});
		const board = session.page;
		await expect(board.page.locator("#board-data")).toHaveCount(1);
		await expect(board.rowTitles("backlog")).toHaveCount(2);
		const frames = await board.page.evaluate(
			() => (globalThis as unknown as { bfBoard?: { frames?: number } }).bfBoard?.frames,
		);
		expect(frames).toBeUndefined();
	});

	test("loads the Mails desk module on the first Mails visit, once", async () => {
		const board = session.page;
		let deskRequests = 0;
		board.page.on("request", (request) => {
			if (request.url().endsWith("/desk.js")) deskRequests += 1;
		});
		expect(deskRequests).toBe(0);
		await board.switchView("mails");
		await expect(board.deskList()).toContainText("no mail yet");
		expect(deskRequests).toBe(1);
		await board.switchView("works");
		await board.switchView("mails");
		await expect(board.deskList()).toContainText("no mail yet");
		expect(deskRequests).toBe(1);
	});

	test("draws each lane with the rows the store holds", async () => {
		const board = session.page;
		await expect(board.rowTitles("backlog")).toHaveCount(2);
		const backlogTitles = await board.titlesIn("backlog");
		expect(backlogTitles.sort()).toEqual(["Export orders as CSV", "Invoice totals round the wrong way"]);
		await expect(board.rowTitles("execute")).toHaveText(["Billing webhook accepts orders"]);
		// Past six finished cards the lane starts folded, so its rows are in the document but hidden: a reader clicks the head to see them.
		await expect(board.laneHead("done")).toHaveAttribute("aria-expanded", "false");
		await expect(board.lane("done")).toBeHidden();
		// A folded lane wears the rail the stylesheet draws and the narrow layout sizes.
		await expect(board.laneSection("done")).toHaveAttribute("data-folded", "true");
	});

	test("names itself in the tab, and links the mark the header draws", async () => {
		const board = session.page;
		// A tab is read from a strip of other tabs: the repository's own name tells two boards apart, and the count is the reason a tab is read at
		// all. Both need the store, so the client paints them; the head's `team` is what a tab shows before the first frame.
		expect(await board.documentTitle()).toBe("team · my-pi-agent · 5 open");

		// The mark is the one the header draws, as a `data:` URI the page's own CSP allows.
		await expect(board.icons()).toHaveCount(2);
		const icons = await board.iconHrefs();
		for (const href of icons) expect(href.startsWith("data:image/svg+xml,")).toBe(true);

		// And the browser draws it under the page's own CSP: an icon it refused, or a URI it could not parse, would report no width at all.
		expect(await board.drawnIconWidth()).toBeGreaterThan(0);
	});

	test("switches the two tabs from the keyboard, with one in the Tab order", async () => {
		const board = session.page;
		// A strip is one stop in the Tab order, not two: the arrows walk the tabs from the selected one, so only it
		// takes a Tab and the other is reached by the key the widget documents.
		await expect(board.viewTab("works")).toHaveAttribute("tabindex", "0");
		await expect(board.viewTab("mails")).toHaveAttribute("tabindex", "-1");
		await expect(board.viewTab("works")).toHaveAttribute("aria-selected", "true");

		await board.focusViewTab("works");
		await board.press("ArrowRight");
		await expect(board.viewPanel("mails")).toBeVisible();
		await expect(board.viewTab("mails")).toHaveAttribute("aria-selected", "true");
		await expect(board.focused()).toHaveAttribute("id", "board-view-mails");

		await board.press("Home");
		await expect(board.viewPanel("mails")).toBeHidden();
		await expect(board.viewTab("works")).toHaveAttribute("aria-selected", "true");
	});

	test("filters on a note's words, which the tool's query reads too", async () => {
		const board = session.page;
		// Nothing on the card's face says "retries": the word lives in a note, and the filter runs the module's own predicate rather than a copy of
		// it.
		await board.filter("retries");
		await expect(board.rows("execute")).toHaveCount(1);
		await expect(board.rowTitles("execute")).toHaveText(["Billing webhook accepts orders"]);
		await expect(board.rows("backlog")).toHaveCount(0);
	});

	test("narrows the lanes from the one filter box", async () => {
		const board = session.page;
		await board.filter("invoice");
		await expect(board.rows("backlog")).toHaveCount(1);
		await expect(board.rowTitles("backlog")).toHaveText(["Invoice totals round the wrong way"]);
		await expect(board.rows("execute")).toHaveCount(0);
		// Clearing it puts the board back: the filter is a view, never a store read.
		await board.filter("");
		await expect(board.rows("backlog")).toHaveCount(2);
	});

	test("folds Done past six cards, and unfolds it on a click", async () => {
		const board = session.page;
		await board.toggleLane("done");
		await expect(board.rows("done")).toHaveCount(7);
		await expect(board.lane("done")).toBeVisible();
		await expect(board.laneHead("done")).toHaveAttribute("aria-expanded", "true");
		await expect(board.laneSection("done")).toHaveAttribute("data-folded", "false");

		await board.toggleLane("done");
		await expect(board.lane("done")).toBeHidden();
	});

	test("switches lanes from the tab rail when the board is one column", async () => {
		const board = session.page;
		await board.setViewport(860, 900);
		await expect(board.picker()).toBeVisible();
		// The rail is one button per lane, and it names the lane it is showing through aria-pressed; the other lanes are out of the document's flow:
		// one column, one lane.
		await expect(board.pickerButtons()).toHaveCount(5);
		await expect(board.pickerButton("backlog")).toHaveAttribute("aria-pressed", "true");
		await board.pickLane("execute");
		// The rail shows one lane; a lane's list is the fold's own state, so the wait is on the section a reader sees rather than on the list inside
		// it.
		await expect(board.laneSection("backlog")).toBeHidden();
		await expect(board.laneSection("execute")).toBeVisible();
		await expect(board.pickerButton("execute")).toHaveAttribute("aria-pressed", "true");
		await expect(board.pickerButton("backlog")).toHaveAttribute("aria-pressed", "false");
	});

	test("names a lane's count in words, so the heading is not one glued word", async () => {
		const board = session.page;
		await expect(board.laneHeading("backlog")).toHaveAttribute("aria-label", "Backlog, 2 cards");
		// A pulled lane says the count it holds and the limit: two planned cards of three.
		await expect(board.laneCount("plan")).toHaveText("2/3");
		await expect(board.laneHeading("plan")).toHaveAttribute("aria-label", /^Plan, 2 of 3/);

		// A filtered lane names what it shows against the rows it holds, not the limit.
		await board.filter("invoice");
		await expect(board.rows("backlog")).toHaveCount(1);
		await expect(board.laneCount("backlog")).toHaveText("1/2");
		await expect(board.laneHeading("backlog")).toHaveAttribute("aria-label", "Backlog, 1 of 2");

		// The round's columns count themselves the same way, each in its own noun. They sit in two hosts now —
		// the band's caption on the page and the roster sheet's Agents section heading in its dialog — and
		// both are always filled, so no tab hides one.
		await board.filter("");
		await expect(board.rows("backlog")).toHaveCount(2);
		const captions = await board.sectionCaptions();
		// The page carries more sections than it once did (the queue and the desk's columns), so each caption
		// is found by its name.
		expect(captions.some((caption) => /^Agents, \d+ agents?$/.test(caption))).toBe(false);
		const headings = await board.sectionHeadingLabels();
		expect(headings.some((label) => /^agents, \d+ agents?$/.test(label))).toBe(true);
		// The band is titled for its reader, and this page's session holds no seat: the caption is the plain one.
		expect(captions.some((caption) => /^Waiting, \d+ asks?$/.test(caption))).toBe(true);
		// The desk is loaded on the first Mails visit; switch there before reading its empty state.
		await board.switchView("mails");
		await expect(board.viewPanel("mails")).toBeVisible();
		// This bus holds no mail, so the desk draws no caption at all: it says so in its own words, and a
		// heading that counted nothing would be the glued word this case is about. The caption's unit —
		// threads — is asserted where the desk has mail to count, in `desk-query.test.ts`.
		await expect(board.deskList()).toContainText("no mail yet");
		expect(captions.some((caption) => /^mail, \d+ (messages?|rows?)$/.test(caption))).toBe(false);
	});

	test("says what a card's age is: the lane it entered, not its last write", async () => {
		const board = session.page;
		const age = board.firstAgeIn("execute");
		await expect(age).toBeVisible();
		await expect(age).toHaveText(/^\d+[mhd]$|^now$/);
		await expect(age).toHaveAttribute("title", /^in this lane (just now|\d+[mhd] ago)$/);
	});

	test("wears its kind, its priority and its paths as fields, not as prose", async () => {
		const board = session.page;
		// The executing card is the seeded one with a priority, so its head is the case: what kind of work it is leads, the order it is in sits beside
		// it, and who holds the card is a plain name on the note's last line, not the chip a path wears.
		const title = "Billing webhook accepts orders";
		await expect(board.cardKind(title)).toHaveText("feature · breaking");
		await expect(board.cardPriority(title)).toHaveText("high");
		await expect(board.cardOwner(title)).toHaveText("billing-core");
	});

	test("names the hints behind its +N chip, and lists them for a reader who never hovers", async () => {
		const hints = ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts", "src/e.ts"];
		const added = await session.store.create({ title: "A card with five hints", paths: hints }, CORE, clock.now());
		const board = session.page;
		const paths = board.cardPathListById(added.id);
		await expect(paths).toBeVisible();

		// The marker trails the row as a count, and the hints past the third live in the dialog until a reader hovers it — one per line, as the
		// tag's title.
		const rest = board.cardMoreChipById(added.id);
		await expect(rest).toHaveText("+2");
		await expect(rest).toHaveAttribute("title", "src/d.ts\nsrc/e.ts");

		// And they are in the list, as text a screen reader reads and the title describes.
		await expect(board.cardHiddenHintsById(added.id)).toHaveText(["src/d.ts", "src/e.ts"]);
		await expect(board.cardTitleById(added.id)).toHaveAttribute("aria-describedby", `card-paths-${added.id}`);
	});

	test("draws the state on the face and repeats it in the card's description, so the keyboard reaches it", async () => {
		const board = session.page;
		// The face draws the state a card owes somebody, and the title button carries the same sentence as its description, so focusing it — by walking
		// or by Tab — says what the card still needs without opening it.
		const id = await board.firstCardIdIn("execute");
		const line = board.cardReasonById(id);
		await expect(line).toBeVisible();
		await expect(line).not.toHaveText("");
		await expect(line).toHaveAttribute("data-tone", "muted");
		const title = board.cardTitleById(id);
		await expect(title).toHaveAttribute("aria-describedby", new RegExp(`card-reason-${id}`));
		await expect(line).toHaveAttribute("id", `card-reason-${id}`);
		await board.focusCardTitleById(id);
		await expect(board.focused()).toHaveClass(/bf-row__title/);
	});

	test("says how many notes a card carries, and the last note's age only when it adds a fact", async () => {
		// A note is itself a write, so the newest note is usually the newest stamp on the card: printing its age beside the updated one gave the
		// meta line two identical bare numbers.
		const quiet = await session.store.create(
			{ title: "A card whose note was its last write", paths: [], note: "one note" },
			CORE,
			clock.now(),
		);
		const busy = await session.store.create(
			{ title: "A card written again after its note", paths: [], note: "one note" },
			CORE,
			clock.now(),
		);
		// Two days on, so the claim's stamp and the note's read as different ages: the fixture's clock is fixed, and a difference of minutes would
		// round to the same day count.
		await session.mutate(busy.id, { kind: "claim" }, CORE, clock.now() + 2 * 86_400_000);

		const board = session.page;
		const quietChip = board.cardNotesChipById(quiet.id);
		await expect(quietChip).toBeVisible();
		await expect(quietChip).toHaveText("1 note");
		// No stamp of its own, so nothing to keep honest and nothing to hover for.
		await expect(board.cardNotesStampById(quiet.id)).toHaveCount(0);

		// A later write that is not a note leaves the two ages saying different things, so the note's own earns its place: it says when the
		// conversation went quiet, which the card's updated stamp cannot.
		const busyChip = board.cardNotesChipById(busy.id);
		await expect(busyChip).toBeVisible();
		await expect(busyChip).toHaveText(/^1 note \u00b7 \d+[a-z]+$/);
		const updated = await board.cardMetaAgeText(busy.id);
		const written = await board.cardNotesText(busy.id);
		expect(written).not.toBe(`1 note \u00b7 ${updated}`);
		await expect(board.cardNotesStampById(busy.id)).toHaveAttribute("data-at-title", "last note {age} by billing-core");

		// A card nobody has annotated draws nothing at all rather than "0 notes".
		const bare = await session.store.create({ title: "A card with no history", paths: [] }, CORE, clock.now());
		await expect(board.cardRowById(bare.id)).toBeVisible();
		await expect(board.cardNotesChipById(bare.id)).toHaveCount(0);
	});

	test("reads a note as the Markdown it was typed as, and refuses a target it should", async () => {
		// A note is the one field the page hands to a parser, so what it may become is worth pinning: the kit's inline renderer appends text and
		// four atoms, and a link is made only for a target its policy allows.
		const note =
			"see `retry.ts` and **do not** widen MAX_TRIES — https://example.com/notes and [x](javascript:alert(1))";
		const added = await session.store.create(
			{ title: "A card with Markdown in a note", paths: [], note },
			CORE,
			clock.now(),
		);
		const board = session.page;
		await board.openCardById(added.id);
		await expect(board.dialog()).toBeVisible();

		const text = board.dialogFirstNoteText();
		await expect(text).toBeVisible();
		// The atoms the note asked for, and their text without the delimiters that made them.
		await expect(board.dialogNoteCode()).toHaveText(["retry.ts"]);
		await expect(board.dialogNoteStrong()).toHaveText(["do not"]);
		const links = board.dialogNoteLinks();
		await expect(links).toHaveCount(1);
		await expect(links).toHaveText("https://example.com/notes");
		await expect(links).toHaveAttribute("href", "https://example.com/notes");
		// The renderer is the dialog's own: the page's globals stay the runtime's bodies, so a fragment cannot reach a helper the dialog happens to
		// carry.
		expect(await board.globalDefined("renderInline")).toBe(false);
		// The refused target is still readable, as the text it was: no anchor was made for it.
		await expect(text).toContainText("[x](javascript:alert(1))");
		await expect(board.dialogNoteJavascriptLinks()).toHaveCount(0);
		await board.press("Escape");
		await expect(board.dialog()).toBeHidden();
	});

	test("marks the card the reader is on, and the ones they have read", async () => {
		const board = session.page;
		const row1 = board.cardRowById("1");
		const row2 = board.cardRowById("2");

		// j lands on the first drawn card, and the mark follows focus rather than the key.
		await board.press("j");
		await expect(row1).toHaveAttribute("data-current", "true");
		await expect(row1).not.toHaveAttribute("data-visited", "true");

		// Opening it is reading it, and Esc leaves the reader where they were rather than at the top of the lane.
		await board.press("Enter");
		await expect(board.dialog()).toBeVisible();
		await board.press("Escape");
		await expect(board.dialog()).toBeHidden();
		await expect(row1).toHaveAttribute("data-current", "true");
		await expect(row1).toHaveAttribute("data-visited", "true");

		// The next step moves the mark one card on and leaves the read one behind it, which is the place a wrap used to lose.
		await board.press("j");
		await expect(row1).not.toHaveAttribute("data-current", "true");
		await expect(row1).toHaveAttribute("data-visited", "true");
		await expect(row2).toHaveAttribute("data-current", "true");
		await expect(row2).not.toHaveAttribute("data-visited", "true");

		// k walks back, and the card is current again with its read mark intact.
		await board.press("k");
		await expect(row1).toHaveAttribute("data-current", "true");
		await expect(row1).toHaveAttribute("data-visited", "true");
	});

	test("says an offer nobody took, in the words the queue uses", async () => {
		// The offer is `team`'s verb; what the page owes a lead is the age, because that is the difference between nobody having looked and nobody
		// taking it.
		await session.mutate("1", { kind: "offer" }, LEAD, clock.now() - 45_000);
		const board = session.page;
		const reason = board.cardReasonById("1");
		// The age is the browser's clock against the fixture's fixed one, so the test pins the sentence's shape and the fact; the age rule itself
		// is `formatAge`'s own unit test, which is the only place it can be pinned without a clock.
		await expect(reason).toHaveText(/^offered \d+[a-z] ago \u2014 nobody took it$/);
		// An offer is merely true of the card: the tone table draws it muted, not urgent.
		await expect(reason).toHaveAttribute("data-tone", "muted");
	});

	test("shows a card another session writes, without a reload", async () => {
		const board = session.page;
		// A marker on the document proves the card arrived without a navigation.
		expect(await board.markDocument("__teamE2eMarker")).toBe(true);
		const added = await session.store.create({ title: "A card another session added", paths: [] }, CORE, clock.now());
		await expect(board.cardInLane("backlog", "A card another session added")).toBeVisible();
		expect(await board.documentMarked("__teamE2eMarker")).toBe(true);
		expect(added.title).toBe("A card another session added");
	});

	test("names the store, its cards, and its size in the footer — and what it could not read", async () => {
		const board = session.page;
		const footer = board.where();
		await expect(footer).toContainText("cards");
		// The name is the header's fact, so the footer starts with the store: one owner per fact.
		await expect(footer).toContainText(`store ${WHERE}`);
		await expect(footer).not.toContainText(REPO);
		await expect(footer).toContainText("12 cards");
		await expect(footer).not.toContainText("could not be read");
		// Nothing is refused, so the line has no second statement to make on hover.
		expect(await board.whereTitle()).toBeNull();

		// A file this build cannot read is counted beside the size, and named on the hover with the reason the store refused it: a count alone is a
		// fact a reader cannot act on.
		const unreadable = join(session.store.dir, "cards", "0099.json");
		writeFileSync(unreadable, JSON.stringify({ v: 2, id: "99", title: "From a newer build" }));
		await session.sync();
		try {
			await expect(footer).toContainText("could not be read");
			await expect(footer).toContainText("1 file could not be read");
			const title = (await board.whereTitle()) ?? "";
			expect(title).not.toContain(ROOT);
			expect(title).toContain("0099.json");
			expect(title).toContain("not a card record");
		} finally {
			rmSync(unreadable, { force: true });
		}
	});
});
