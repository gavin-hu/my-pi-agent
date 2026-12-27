/**
 * The card face and the team surfaces it shares: kinds, rings, shared path hints, activity words,
 * and the vacant seat. Static geometry and typography are owned by the team-board/team-desk visual
 * matrix and the view's Bun suites; this journey keeps the behaviour a reader drives.
 */

import { beforeEach, describe, expect, test } from "../../../fixtures/test.ts";
import type { Actor } from "@gavin-hu/pi-bytefly-team/extensions/team/board/contract.ts";
import { laneSince } from "@gavin-hu/pi-bytefly-team/extensions/team/board/card.ts";
import { AGE_TICK_MS } from "@gavin-hu/pi-bytefly-team/extensions/team/view/client.ts";
import type { RosterSession } from "@gavin-hu/pi-bytefly-team/extensions/team/session/roster.ts";
import { NOW, type PageDisplay, type TeamBoardSession, openTeamBoard } from "../../../fixtures/board.ts";
import { advance, CORE, LEAD, seatFor, seedWorkingBoard } from "../../../fixtures/board-fixture.ts";
import type { BoardPage } from "../../../pages/board.page.ts";
import { TeamPage } from "../../../pages/team.page.ts";

/** How long a visible fact the page owes may take to appear. */
const WAIT_MS = 10_000;

/** How long before the read the working session's turn began. */
const TURN_MS = 120_000;

const clock = { now: () => NOW };

const DISPLAY_FACE: PageDisplay = {
	repo: "my-pi-agent",
	root: "/Users/someone/my-pi-agent",
	where: "~/.pi/agent/board/face",
};

const DISPLAY_KIND: PageDisplay = {
	repo: "my-pi-agent",
	root: "/Users/someone/my-pi-agent",
	where: "~/.pi/agent/board/kind",
};

const DISPLAY_RING: PageDisplay = {
	repo: "my-pi-agent",
	root: "/Users/someone/my-pi-agent",
	where: "~/.pi/agent/board/card-ring",
};

const DISPLAY_PATHS: PageDisplay = {
	repo: "my-pi-agent",
	root: "/Users/someone/my-pi-agent",
	where: "~/.pi/agent/board/paths",
};

const DISPLAY_AGE: PageDisplay = {
	repo: "my-pi-agent",
	root: "/Users/someone/my-pi-agent",
	where: "~/.pi/agent/board/agent-age",
};

/** The roster the card-ring suite reads: one session inside a turn, one live outside, one quiet. */
const RING_SESSIONS = (now: number): RosterSession[] => [
	{ id: String(CORE.id), label: CORE.label, mode: "tui", lastSeen: now - 5_000, mail: 0, turnAt: now - TURN_MS },
	{ id: "s-idle", label: "billing-idle", mode: "tui", lastSeen: now - 10_000, mail: 0 },
	{
		id: "s-quiet",
		label: "billing-quiet",
		mode: "tui",
		lastSeen: now - 20 * 60_000,
		mail: 0,
		turnAt: now - 30 * 60_000,
	},
];

/** The roster the Agents column draws: one session at work, one quiet, two live outside a turn. */
const AGE_SESSIONS = (now: number): RosterSession[] => [
	{ id: "s-peer", label: "billing-peer", mode: "tui", lastSeen: now - 20_000, mail: 0 },
	// A heartbeat older than the bus's ten-minute window: the quiet branch, whose age is a minute count.
	// It carries a turn stamp, which is what a process that died mid-run leaves behind — and the case
	// below holds that a stale stamp is not a session at work.
	{
		id: "s-quiet",
		label: "billing-quiet",
		mode: "tui",
		lastSeen: now - 20 * 60_000,
		turnAt: now - 30 * 60_000,
		mail: 0,
	},
	// The executing card's owner, inside a turn: the one row whose pill has an age to print — and the
	// one row whose asks have sat past the bound, which the column draws as its own chip.
	{
		id: "s-core",
		label: "billing-core",
		mode: "tui",
		lastSeen: now - 5_000,
		mail: 0,
		turnAt: now - TURN_MS,
		overdue: { count: 2, age: "2h" },
	},
	// A record written before the bus carried a turn's clock: the word alone, and no age invented.
	{ id: "s-lead", label: "billing-lead", mode: "tui", lastSeen: now, mail: 0 },
];

/** The sessions the path-holds suite holds cards with, and one the roster does not hold at all. */
const ROW: Actor = { id: "s-lead", label: "ops-lead" };
const PEER: Actor = { id: "s-peer", label: "ops-peer" };
const GONE: Actor = { id: "s-gone", label: "ops-gone" };

/** The roster for the shared-path suite: two sessions here now, and no record for `s-gone`. */
const PATH_SESSIONS = (now: number): RosterSession[] => [
	{ id: "s-peer", label: "ops-peer", mode: "tui", lastSeen: now, mail: 0 },
	{ id: "s-lead", label: "ops-lead", mode: "tui", lastSeen: now, mail: 0 },
];

/** One card, held by `actor`: a card nobody holds never wears a mark, so every case claims its own. */
async function held(session: TeamBoardSession, title: string, paths: readonly string[], actor: Actor): Promise<string> {
	const card = await session.store.create({ title, paths: [...paths] }, actor, session.now());
	await session.mutate(card.id, { kind: "claim" }, actor, session.now());
	return card.id;
}

/** The hint chips one card draws, once its paths have painted. */
async function hintsOf(board: BoardPage, id: string) {
	await expect(board.cardPathListById(id).getByRole("listitem").first()).toBeVisible({ timeout: WAIT_MS });
	return board.cardHints(id);
}

/** The "paths overlap" hovers the roster sheet draws, which is the same rule read on the other surface. */
async function overlapChips(team: TeamPage): Promise<string[]> {
	await team.openRoster();
	await expect(team.agents().first()).toBeVisible({ timeout: WAIT_MS });
	return team.overlapTitles();
}

describe("the card face", () => {
	let session: TeamBoardSession;

	beforeEach(async () => {
		session = await openTeamBoard({
			now: clock.now,
			seed: seedWorkingBoard,
			display: DISPLAY_FACE,
		});
	});

	test("draws a state row on every card, and keeps a note's words for the description", async () => {
		const board = session.page;
		await expect(board.allRows().first()).toBeVisible({ timeout: WAIT_MS });
		const nothing = await session.store.create({ title: "Nothing owed", paths: [] }, LEAD, clock.now());
		await session.reload();
		await expect(board.cardRowById(nothing.id)).toBeVisible({ timeout: WAIT_MS });
		// #3 owes a spot-check: the row draws the sentence, on one line.
		const owed = await board.reasonFaceById("3");
		expect(owed.height).toBeGreaterThan(12);
		expect(owed.prose.length).toBeGreaterThan(10);
		expect(owed.hover).toBe(owed.prose);
		// #1's reason is its last note: the row is still there, and the prose inside it is a
		// one-pixel span — the hover and the description read it, the face does not.
		const noted = await board.reasonFaceById("1");
		expect(noted.height).toBeGreaterThan(12);
		expect(noted.prose.length).toBeGreaterThan(10);
		expect(noted.hover).toBe(noted.prose);
		expect(noted.innerWidth).toBeLessThanOrEqual(1);
		// A card that owes nothing reserves the same row and says nothing in it: no words, no hover,
		// and nothing to describe the title with. The row is as tall as the sentence it draws, so a
		// blank one is never taller than the card that owes somebody something.
		const blank = await board.reasonFaceById(nothing.id);
		expect(blank.height).toBeLessThanOrEqual(owed.height);
		expect(blank.prose).toBe("");
		expect(blank.hover).toBe("");
		const described = await board.cardDescribedBy(nothing.id);
		expect(described).not.toContain(`card-reason-${nothing.id}`);
		// The two rows that do say something describe the title with the same words they draw or hide.
		const owedDescribed = await board.cardDescribedBy("3");
		expect(owedDescribed).toContain("card-reason-3");
		const notedDescribed = await board.cardDescribedBy("1");
		expect(notedDescribed).toContain("card-reason-1");
	});

	test("lets a state row finish its sentence instead of ellipsising it", async () => {
		const board = session.page;
		await expect(board.allRows().first()).toBeVisible({ timeout: WAIT_MS });
		// The failure this rule exists for (#1327): the row was one line with an ellipsis, so a
		// blocked card's obligation read "waiting on the gateway owner to …" at the card's width.
		const why = "the gateway owner has not answered the retry question, and the fixture cannot be pinned until they do";
		const heldCard = await session.store.create({ title: "Held on a schema", paths: [] }, LEAD, clock.now());
		// A pool card is nobody's, and only an owned card parks: claim it, then set it aside.
		await session.mutate(heldCard.id, { kind: "claim" }, LEAD, clock.now());
		await session.mutate(heldCard.id, { kind: "move", lane: "blocked", why, reason: "judgment" }, LEAD, clock.now());
		await session.reload();
		const reason = board.cardReasonById(heldCard.id);
		await expect(reason).toBeVisible({ timeout: WAIT_MS });
		const row = await board.reasonFaceById(heldCard.id);
		// The record's words, whole: the holder, the kind of hand, and the reason it is parked.
		expect(row.prose).toBe("held by " + LEAD.label + " (a session): " + why);
		expect(row.hover).toBe(row.prose);
		// Nothing is hidden: the row gives the sentence every column it asks for, which is the fact an
		// ellipsis would break, and the card that holds it is still never taller than its content.
		expect(row.scroll).toBeLessThanOrEqual(row.client + 1);
		expect(await board.clippedCardFaces()).toEqual([]);
	});

	test("reads ready for a pool card that met its last dependency, and yields to a shelf and an offer", async () => {
		const board = session.page;
		await expect(board.allRows().first()).toBeVisible({ timeout: WAIT_MS });
		const finished = await session.store.create({ title: "Landed first", paths: [] }, LEAD, clock.now());
		await advance(session.store, finished.id, "done", { owner: LEAD }, clock.now());
		const met = await session.store.create(
			{ title: "Next one", paths: [], note: "a note the order outranks" },
			LEAD,
			clock.now(),
		);
		await session.mutate(met.id, { kind: "edit", dependsOn: [finished.id] }, LEAD, clock.now());
		const reload = async () => {
			await session.reload();
			await expect(board.cardReasonById(met.id)).toBeVisible({
				timeout: WAIT_MS,
			});
		};

		await reload();
		// The dependency is named the way the waiting line names one, and the note gives up the row
		// to it: readiness is the decision, a note is history. Muted, because it asks nothing.
		const ready = await board.reasonFaceById(met.id);
		expect(ready.prose).toBe(`ready \u2014 waited on #${finished.id}`);
		expect(ready.hover).toBe(ready.prose);
		expect(ready.tone).toBe("muted");

		// The two decisions the record puts ahead of it keep their own sentence.
		await session.mutate(met.id, { kind: "shelve", note: "after the release" }, LEAD, clock.now());
		await reload();
		expect((await board.reasonFaceById(met.id)).prose).toBe("shelved \u2014 after the release");
		await session.mutate(met.id, { kind: "unshelve" }, LEAD, clock.now());
		await session.mutate(met.id, { kind: "offer" }, LEAD, clock.now());
		await reload();
		const offered = await board.reasonFaceById(met.id);
		expect(offered.prose).toContain("offered");
		expect(offered.prose).not.toContain("ready");
	});

	test("names the holder once on a closed card, and not at all on a pool card", async () => {
		const board = session.page;
		await expect(board.allRows().first()).toBeVisible({ timeout: WAIT_MS });
		// A closed card: the meta line carries the name, and the state row above it says only that the
		// card is done — it used to say "done by <the same name>", two lines apart on one card.
		await board.toggleLane("done");
		await expect(board.cardRowById("6")).toBeVisible({ timeout: WAIT_MS });
		const closed = await board.cardOwnerAndReasonById("6");
		expect(closed.owner).toBe("billing-core");
		expect(closed.reason).toBe("\u2713 done");
		// The pool: no holder word at all, because the lane is the one that says nobody holds it — and
		// every card in it wore the same word. Every other lane holds a card somebody took.
		await expect(board.laneOwners("backlog")).toHaveCount(0);
		await expect(board.laneOwners("execute")).toHaveText("billing-core");
	});

	test("dates a card from the lane it entered, and dates the last note beside it", async () => {
		// A card claimed three days ago and noted five minutes ago: the write age reads 5m and looks fresh.
		const now = clock.now();
		const aged = await session.store.create({ title: "Sitting in plan", paths: [] }, LEAD, now - 3 * 86_400_000);
		await session.store.mutate(aged.id, { kind: "claim" }, LEAD, now - 3 * 86_400_000);
		await session.store.mutate(aged.id, { kind: "note", text: "still waiting on the review" }, LEAD, now - 300_000);
		await session.reload();
		const board = session.page;
		await expect(board.cardRowById(aged.id)).toBeVisible({ timeout: WAIT_MS });
		const face = await board.cardMetaFactsById(aged.id);
		const record = await session.store.read(aged.id);
		// The lane's moment, not the write's: the stamp is the transition this card entered its lane on,
		// in the dialog's own words, so one fact has one phrase on both surfaces.
		expect(face.wording).toBe("in this lane {age}");
		expect(face.at).toBe(laneSince(record as NonNullable<typeof record>) ?? -1);
		expect(face.at).not.toBe(record?.updatedAt);
		// And the note is a different fact, so it appears beside it rather than replacing it: the count's own
		// stamp names the note's age, and its hover says whose note it was.
		expect(face.notes).toContain("1 note");
		expect(face.noteWording.startsWith("last note {age} by ")).toBe(true);
	});
});

describe("the kind on the served page", () => {
	let session: TeamBoardSession;

	beforeEach(async () => {
		session = await openTeamBoard({
			now: clock.now,
			seed: seedWorkingBoard,
			display: DISPLAY_KIND,
		});
	});

	test("labels the executing card with its kind, and breaks it inside the label", async () => {
		const board = session.page;
		const kind = board.laneKind("execute");
		await expect(kind).toBeVisible({ timeout: WAIT_MS });
		await expect(kind).toHaveText("feature \u00b7 breaking");
		// The word keeps the record's own case: the row's chrome is mono and quiet, and a kind
		// that shouted would read as a second mark beside the person's.
		expect(await board.kindTextTransform("execute")).toBe("none");
	});

	test("draws no kind on a card that recorded none", async () => {
		const board = session.page;
		await expect(board.cardRowById("1")).toBeVisible({ timeout: WAIT_MS });
		await expect(board.cardKindById("1")).toHaveCount(0);
	});

	test("wears the same label in the lead's queue", async () => {
		const board = session.page;
		const team = new TeamPage(board.page);
		await board.switchView("works");
		await expect(team.bandQueueRows().first()).toBeVisible({ timeout: WAIT_MS });
		const labels = await team.queueKindLabels();
		expect(labels).toContain("feature \u00b7 breaking");
	});

	test("is a word the filter box matches, so a label a reader sees finds its card", async () => {
		// The executing card's title has no `feature` in it: the only thing that answers is the
		// kind it recorded, which is the point of teaching `matchesQuery` the word.
		const board = session.page;
		await expect(board.rows("execute").first()).toBeVisible({ timeout: WAIT_MS });
		await board.typeFilter("feature");
		await expect(board.rows("execute")).toHaveCount(1);
		await expect(board.rows("backlog")).toHaveCount(0);
	});
});

describe("a card's ring", () => {
	let session: TeamBoardSession;

	beforeEach(async () => {
		session = await openTeamBoard({
			now: clock.now,
			seed: seedWorkingBoard,
			roster: RING_SESSIONS,
			display: DISPLAY_RING,
		});
	});

	test("turns on the card whose holder is inside a turn, and on nothing else", async () => {
		const board = session.page;
		await expect(board.allRows().first()).toBeVisible({ timeout: WAIT_MS });
		// One turn holding two cards turns both: wait for the kit's ring to be on both marks.
		await expect(board.workingSpinMarks()).toHaveCount(2, { timeout: WAIT_MS });
		const marks = await board.cardRings();
		// The fixture's executing card is held by the session inside a turn, and so is the plan card that
		// session claimed: one turn holding two cards turns both — the imprecision the card states, drawn
		// here so a reader of this file sees it rather than discovering it on the page.
		const turning = marks.filter((ring) => ring.working !== null);
		expect(turning.map((ring) => ring.lane).sort()).toEqual(["execute", "plan"]);
		// The ornament is a mark, never a word: the sentence is the row's description below. And the
		// mark is the kit's ring, on — the class the sheet animates, not a page rule of this page's.
		expect(turning.every((ring) => ring.spin && ring.on && ring.text === "")).toBe(true);
		// Nothing in the pool draws one at all, and no card is inked without a turn.
		expect(marks.filter((ring) => ring.lane === "backlog").every((ring) => !ring.spin)).toBe(true);
		expect(marks.filter((ring) => ring.working === null).every((ring) => !ring.on && ring.text === "")).toBe(true);
	});

	test("says who is working in the row's description, from the column's own words", async () => {
		const board = session.page;
		const working = board.workingNote();
		await expect(working).toBeVisible({ timeout: WAIT_MS });
		const clause = await board.workingNoteText();
		// The name the roster answers to, then the word the Agents column prints for the same row — with
		// the turn's own age, because that is the course the two surfaces share (#1357). The number reads as
		// years here, which is what every age on a fixture page is: the browser's clock against this clock.
		expect(clause).toMatch(/billing-core \u2014 working \d+[a-z]+( ago)?$/);
		// And the row reaches it: the description names the clause, so a keyboard reader hears it.
		const described = await board.workingRowDescribedBy();
		const ids = described.split(" ");
		const id = await board.workingNoteId();
		expect(ids).toContain(id);
	});
});

describe("the mark a shared path hint wears", () => {
	let session: TeamBoardSession;

	beforeEach(async () => {
		session = await openTeamBoard({
			now: clock.now,
			seed: async () => {},
			roster: PATH_SESSIONS,
			display: DISPLAY_PATHS,
		});
	});

	test("marks a nested hint on both faces, and names the card on the other side", async () => {
		const mine = await held(session, "Surface table", ["lib/surface"], ROW);
		const theirs = await held(session, "Web under it", ["lib/surface/web"], PEER);
		await session.reload();
		const board = session.page;
		// Containment rather than equality: a card claiming a directory is the collision a reader hits,
		// and lib/surface under lib/surface/web is the same directory in the end.
		const one = (await hintsOf(board, mine))[0];
		const other = (await hintsOf(board, theirs))[0];
		expect(one.className).toContain("bf-tone--warn");
		expect(other.className).toContain("bf-tone--warn");
		// The sentence says *names*, never *holds*: the page draws the cards, and the claim is the door's
		// own sentence. The lane rides along, because plan's hint is intent and execute's is work.
		expect(one.title).toBe(`lib/surface \u2014 also named by #${theirs} (ops-peer, Plan)`);
		expect(other.title).toBe(`lib/surface/web \u2014 also named by #${mine} (ops-lead, Plan)`);
		// The accessibility half is the same sentence: a mark only a colour carries is a mark a reader
		// without a pointer never hears.
		expect(one.note).toBe(`also named by #${theirs} (ops-peer, Plan)`);
		expect(other.note).toBe(`also named by #${mine} (ops-lead, Plan)`);
	});

	test("draws plain for a session the roster no longer holds", async () => {
		const mine = await held(session, "Routes table", ["lib/routes"], ROW);
		const dead = await held(session, "Routes under it", ["lib/routes/web"], GONE);
		await session.reload();
		const board = session.page;
		// The claim this card still holds on the bus is exactly what a stale mark would draw: a name for
		// a session that is not here. The page reads the roster, so the hint stays a path.
		const one = (await hintsOf(board, mine))[0];
		const other = (await hintsOf(board, dead))[0];
		expect(one.className).not.toContain("bf-tone--warn");
		expect(one.title).toBe("lib/routes");
		expect(one.note).toBe("");
		expect(other.title).toBe("lib/routes/web");
	});

	test("leaves one session's two nested cards unmarked, on both tabs", async () => {
		const one = await held(session, "Seats table", ["lib/seats"], ROW);
		const two = await held(session, "Seats under it", ["lib/seats/deep"], ROW);
		await session.reload();
		const board = session.page;
		const team = new TeamPage(board.page);
		// The bus grants one session a path twice, so a mark here would refuse nothing and mean nothing.
		expect((await hintsOf(board, one))[0].className).not.toContain("bf-tone--warn");
		expect((await hintsOf(board, two))[0].className).not.toContain("bf-tone--warn");
		// And the Team tab answers the same way, because the two surfaces share one pair rule.
		const named = (await overlapChips(team)).flatMap((title) =>
			title
				.replace(/^.*paths: /, "")
				.split(", ")
				.map((part) => part.replace(/^#/, "")),
		);
		expect(named).not.toContain(one);
		expect(named).not.toContain(two);
	});

	test("leaves a card nobody holds out of the collision", async () => {
		const mine = await held(session, "Polls table", ["lib/polls"], ROW);
		const pooled = await session.store.create({ title: "Polls under it", paths: ["lib/polls/web"] }, PEER, clock.now());
		await session.reload();
		const board = session.page;
		// A card in the pool is work to pick up, not a collision: it is held by nobody.
		expect((await hintsOf(board, mine))[0].className).not.toContain("bf-tone--warn");
		expect((await hintsOf(board, pooled.id))[0].className).not.toContain("bf-tone--warn");
	});
});

describe("a session's activity word", () => {
	let session: TeamBoardSession;

	beforeEach(async () => {
		session = await openTeamBoard({
			now: clock.now,
			seed: seedWorkingBoard,
			roster: AGE_SESSIONS,
			display: DISPLAY_AGE,
		});
	});

	test("says how long the turn has run, on a stamp the ticker owns", async () => {
		const board = session.page;
		const team = new TeamPage(board.page);
		await team.openRoster();
		await expect(team.statePills().first()).toBeVisible({ timeout: WAIT_MS });
		const drawnPills = await team.stateReadings();
		const working = drawnPills.filter((pill) => pill.text.startsWith("working"));
		// One row is inside a turn, and the word carries the turn's own age beside it: the age is a
		// stamp rather than text, which is what lets a minute pass without the column repainting.
		expect(working).toHaveLength(1);
		const pill = working[0];
		// A duration, not a moment: the words carry the age the eye reads, so "for" and "ago" are gone
		// from the text, the hover and the spoken name alike.
		expect(pill?.text).toMatch(/^working \d+[a-z]+$/);
		expect(pill?.at).toBe(String(clock.now() - TURN_MS));
		expect(pill?.title).toBe(pill?.text);
		expect(pill?.label).toBe(pill?.text);
		// Every other row keeps the word it had and claims no clock: two live sessions outside a turn,
		// and the owner the fixture leaves holding a card no record answers to.
		const others = drawnPills.filter((entry) => !entry.text.startsWith("working") && !entry.text.startsWith("quiet"));
		expect(others.map((entry) => entry.text).filter((text) => text === "free")).toHaveLength(2);
		expect(others.map((entry) => entry.at)).toEqual(others.map(() => null));
		// The quiet branch reads the same grammar: a heartbeat past the bus's window, its age in the
		// words the stamp draws rather than a moment phrase.
		const quiet = drawnPills.find((entry) => entry.text.startsWith("quiet"));
		expect(quiet?.text).toMatch(/^quiet \d+[a-z]+$/);
		expect(quiet?.title).toBe(quiet?.text);
		expect(quiet?.label).toBe(quiet?.text);
	});

	test("draws presence and the turn as two attributes, so the paper stays presence's", async () => {
		const board = session.page;
		const team = new TeamPage(board.page);
		await team.openRoster();
		await expect(team.agents().first()).toBeVisible({ timeout: WAIT_MS });
		const cards = await team.agentCards();
		const of = (name: string) => cards.find((card) => card.name === name);
		// A session inside a turn is `live`, and the turn is a second fact in an attribute of its own:
		// that split is what lets the card's paper answer presence alone, which is what the card's
		// stylesheet has claimed since it first painted a mid-turn paper it could never reach.
		expect(of("billing-core")).toEqual({ name: "billing-core", state: "live", working: "1" });
		// The stamp a dead or sleeping process left behind is not a turn, and the page says nothing it
		// was not handed: the row is `quiet`, and claims no work.
		expect(of("billing-quiet")?.state).toBe("quiet");
		expect(of("billing-quiet")?.working ?? null).toBeNull();
		// No card's state is ever the turn's word: the attribute carries presence, and a page that wrote
		// `working` there is the rule this case exists to keep out of the stylesheet.
		expect(cards.map((card) => card.state)).not.toContain("working");
	});

	test("says the same word on the ask row that names the session", async () => {
		const board = session.page;
		const team = new TeamPage(board.page);
		await team.openRoster();
		await expect(team.queueOwners().first()).toBeAttached({ timeout: WAIT_MS });
		await expect(team.statePills().first()).toBeVisible({ timeout: WAIT_MS });
		const read = await team.ownerStateReading();
		const wordOf = (text: string) => text.trim().split(" ")[0] ?? "";
		const agentPills: Record<string, string> = {};
		for (const pill of read.pills) agentPills[pill.who.trim()] = wordOf(pill.word);
		const cells = read.cells.filter((cell) => cell.title !== "");
		expect(cells.length, "owner cells carrying a state").toBeGreaterThan(0);
		for (const cell of cells) {
			const word = agentPills[cell.label];
			expect(word, `an agent card for ${cell.label}`).toBeDefined();
			// One word, read by both columns: the cell's title is the name and the word its card prints.
			expect(cell.title, `owner cell for ${cell.label}`).toBe(`${cell.label}, ${word}`);
		}
		// The one session inside a turn says so in the column that names it as well as on its card: the
		// row used to read `free` off the state table while the card read `working 4m` (#1357).
		expect(cells.find((cell) => cell.label === "billing-core")?.title).toBe("billing-core, working");
	});

	test("rings the card a turn is running on, and no other", async () => {
		const board = session.page;
		const team = new TeamPage(board.page);
		await team.openRoster();
		await expect(team.agents().first()).toBeVisible({ timeout: WAIT_MS });
		// The box the sheet promises, read painted rather than declared: a rule a later one overrides draws
		// nothing at all, which is exactly what the mark's predecessor shipped — a comment promising an
		// accent ground that no fragment could select. The ring is the one a card a peer's write just
		// moved wears (`[data-changed]`), held here for the whole turn.
		const cards = await team.agentOutlines();
		const of = (name: string) => cards.find((card) => card.name === name);
		// The one session inside a turn is boxed, at the geometry the lane's arriving-write ring states.
		expect(of("billing-core")?.outline).toEqual({ style: "solid", width: "2px", offset: "-2px" });
		for (const card of cards.filter((entry) => entry.name !== "billing-core")) {
			expect(card.outline.style, `${card.name} is not inside a turn`).toBe("none");
		}
	});

	test("draws how far behind a session is, in one chip whose title names the age", async () => {
		const board = session.page;
		const team = new TeamPage(board.page);
		await team.openRoster();
		await expect(team.agents().first()).toBeVisible({ timeout: WAIT_MS });
		// The word is the terminal's own, so a reader comparing the two surfaces sees one fact; the
		// count is what the column is scanned for and the age — no room in a chip row that already
		// carries a state pill — is the title.
		const chip = team.agentMail("billing-core");
		await expect(chip).toHaveText("2 overdue");
		await expect(chip).toHaveAttribute("title", "2 asks past the bound \u00b7 oldest 2h");
		// The sessions that named no asks carry no chip, rather than one reading zero.
		const peers = await team.agentMailChipsExcept("billing-core").allTextContents();
		expect(peers).toEqual([]);
	});

	test("does not repaint the Agents column when a finished card leaves the board", async () => {
		const board = session.page;
		const team = new TeamPage(board.page);
		await team.openRoster();
		await expect(team.agents().first()).toBeVisible({ timeout: WAIT_MS });
		const before = await team.agentsSignature();
		// A finished card this session holds: archiving it moves the owner's landed count and nothing
		// the column draws, so a signature carrying that count rebuilds a column whose pixels did not
		// change — which is exactly what the entry's removal says it should not.
		const doneCount = board.laneCount("done");
		const counted = await doneCount.textContent();
		const archived = await session.store.mutate("6", { kind: "archive" }, CORE, clock.now() + 60_000);
		if (!archived.ok) throw new Error(archived.error);
		expect(archived.archived).toBe(true);
		// The frame has landed once the done lane counts something else: the write's own news, rather
		// than a sleep asserting the machine was fast enough.
		await expect(doneCount).not.toHaveText(counted ?? "", { timeout: WAIT_MS });
		expect(await team.agentsSignature()).toBe(before);
	});

	test("speaks the age it draws, and moves with it", async () => {
		const board = session.page;
		const team = new TeamPage(board.page);
		await team.openRoster();
		await expect(team.stateStamps().first()).toBeVisible({
			timeout: WAIT_MS,
		});
		const before = (await team.stateReadings()).find((pill) => pill.text.startsWith("working"));
		expect(before).toBeDefined();
		// One clock at the paint: the pill is spoken from the stamp beside its word, so the label is the
		// sentence the stamp's own hover carries.
		expect(before?.label).toBe(before?.title);
		// The clock is folded rather than waited on: moving the stamp an hour back is what a minute of a
		// loaded machine would otherwise have to pass for, and the boundary is one this case chose.
		const workingPill = team.agentState("billing-core");
		await team.rewindWorkingAge(90 * 24 * 3_600_000);
		// The ticker's next pass rewrites the drawn age: advance one age tick and read the text move.
		await board.clockFastForward(AGE_TICK_MS);
		await expect(workingPill).not.toHaveText(before?.text ?? "", { timeout: WAIT_MS });
		const after = (await team.stateReadings()).find((pill) => pill.text.startsWith("working"));
		// The drawn age moved, and the spoken one moved with it: a label written once at build keeps the
		// age it was built with, which is the defect this case exists for.
		expect(after?.text).not.toBe(before?.text);
		expect(after?.title).not.toBe(before?.title);
		expect(after?.label).toBe(after?.title);
		expect(after?.label).toBe(after?.text);
	});
});

describe("the seat with nobody in it", () => {
	let session: TeamBoardSession;

	beforeEach(async () => {
		session = await openTeamBoard({
			now: clock.now,
			// Taken long enough ago that the lease is over: a lapse is the ordinary case — ten minutes
			// after the holder stops renewing — and it was the one the column drew as silence (#1329).
			seed: async (store, now) => {
				await seedWorkingBoard(store, now);
				await seatFor(store, "s-peer", now - 30 * 60_000);
			},
			roster: AGE_SESSIONS,
			display: DISPLAY_AGE,
		});
	});

	test("says the office is free, where the lead's row would have been", async () => {
		const board = session.page;
		const team = new TeamPage(board.page);
		await team.openRoster();
		const vacant = team.vacantSeat();
		await expect(vacant).toBeVisible({ timeout: WAIT_MS });
		// No row wears the lead's mark, because the lease that made one is over — and that is the state
		// the page used to draw as nothing at all, over a queue only that office can clear.
		expect(await team.leadAgents().count()).toBe(0);
		// The vacancy takes the column's first place, where the lead's card would have been — and it is
		// not one of the cards: the column counts sessions, and this row is the office they would hold.
		const order = await team.agentRowSeats();
		expect(order[0]).toBe("vacant");
		// The vacancy is not one of the cards: the column counts sessions, and this row is the office
		// they would hold.
		expect(await team.seatAgents().count()).toBe(0);
		await expect(team.vacantName()).toHaveText("no one holds the seat");
		// Its pill is what a record that is not there wears — a ring and a word, never a hue — and its
		// age is the lease's own end, which is what tells a reader how long the queue has waited.
		const pill = await team.vacantStateReadings();
		expect(pill[0]?.text.startsWith("unheld ")).toBe(true);
		expect(Number(pill[0]?.at)).toBeLessThan(clock.now());
	});
});
