/**
 * The board's record: what a finished card costs the board, and what a cap costs the card.
 *
 * Two facts a reader needed and could not see — how much history a sweep may fold away, and
 * which cards lost notes or transitions to a cap — so the sweep, the word that runs it, and
 * the two lines that name it are pinned here. The outcome the sweep reports is here too, for
 * the same reason: `tools.test.ts` and `commands.test.ts` are both named at their height in
 * `test/gates/rules/suite-sizes.ts`, which is why this suite exists.
 */

import { afterAll, describe, expect, test } from "bun:test";
import type { Card } from "../../lib/record/board/card.ts";
import type { Actor } from "../../lib/record/board/contract.ts";
import { buildRound } from "../../lib/record/board/round.ts";
import { formatRound } from "../../lib/record/team/round-text.ts";
import type { BoardSession } from "./card/session.ts";
import { boardHarness } from "../../test/helpers/board.ts";
import { advance } from "../../test/helpers/board-flow.ts";
import { boardCard, numberedCard, boardResultText } from "../../test/helpers/fixtures/board-cards.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import { sweepFinished, sweepText } from "./card/archive.ts";
import { formatBoard, formatCard } from "./card/row.ts";
import { promiseEvidence } from "../../lib/record/board/sign.ts";
import { registerTools } from "./tools.ts";
import { BOARD_TOOL, CARD_TOOL } from "../../lib/host/tool-names.ts";
import type { BoardDetails } from "./card/answer.ts";
import { stubDeferred } from "../../test/helpers/board.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 50_000;
const ME: Actor = { id: "s-lead", label: "billing-core" };

/** A board with a store, and the session a command or a tool works as. */
function board() {
	const harness = boardHarness({ now: NOW, track: temps.track, sessionId: ME.id, sessionName: ME.label });
	// The session wears the project's lead name, the way `/lead` leaves it: the words that are the
	// lead's read the name the slot gives, and the config is where that name comes from.
	const session: BoardSession = {
		defer: stubDeferred(),
		store: (cwd: string) => harness.runtime.store(cwd),
		planDir: (cwd: string) => harness.runtime.planDir(cwd),
		busDir: (cwd: string) => harness.runtime.busDir(cwd),
		roster: (cwd: string) => harness.runtime.roster(cwd),
		ownRoster: (cwd: string) => harness.runtime.ownRoster(cwd),
		bus: (cwd: string) => harness.runtime.bus(cwd),
		holder: (cwd: string, card: Card) => harness.runtime.holder(cwd, card),
		holderLabel: (cwd: string, raw: string | undefined) => harness.runtime.holderLabel(cwd, raw),
		now: () => NOW,
		primeRules: () => harness.runtime.primeRules(),
		rules: () => harness.runtime.rules(),
		host: () => harness.runtime.host(),
		who: async () => ({ id: ME.id, name: ME.label }),
		team: { last: () => undefined, record: () => {} },
		cross: async () => undefined,
	};
	return { harness, session };
}

describe("the sweep", () => {
	test("keeps a finished card an open card still waits on, and says why", async () => {
		const { harness, session } = board();
		const store = await harness.runtime.store(harness.ctx.cwd);
		const first = await store.create({ title: "Finished one", paths: [] }, ME, NOW);
		const second = await store.create({ title: "Waiting one", paths: [] }, ME, NOW);
		await advance(store, first.id, "done", { owner: ME }, NOW);
		await advance(store, second.id, "plan", { owner: ME }, NOW);
		await store.mutate(second.id, { kind: "edit", dependsOn: [first.id] }, ME, NOW);

		const swept = await sweepFinished(store, ME, NOW);
		// Archiving is one way, so the card an open card names stays: the record would lose
		// the target of a link `list` still prints.
		expect(swept.moved).toEqual([]);
		expect(swept.kept).toEqual([first.id]);
		expect(sweepText(swept)).toContain(`1 card kept: an open card still waits on #${first.id}.`);
		expect(await session.store(harness.ctx.cwd).then((s) => s.list())).toHaveLength(2);
	});
});

describe("dropped history", () => {
	/** A card that lost three notes and two lane changes to the caps. */
	function capped(overrides: Partial<Card> = {}): Card {
		return numberedCard("49", { lane: "plan", notesDropped: 3, logDropped: 2, notes: [], log: [], ...overrides });
	}

	test("a contract line the record still owes prints as owed, not as a blank", () => {
		// `mergedContract` records the line a call did not name as empty, and the transcript used to
		// print it bare — `  acceptance: ` with nothing after it, which reads as a value that failed
		// to arrive rather than as a line nobody has written yet.
		const half = numberedCard("8", { lane: "plan", contract: { goal: "G", acceptance: "", scopeOut: "S" } });
		const said = formatCard(half, undefined, NOW);
		expect(said).toContain("  goal: G");
		expect(said).toContain("  acceptance: missing");
		expect(said).toContain("  scope out: S");
	});

	test("a live sign nobody heard says so, and a finished card's sign is history", () => {
		// The record is the retry's fact: an untold approval on an open card is the state a reader has
		// to catch, and every sign written before the field existed has no record of its message. The
		// evidence is the promise the sign covers, which is what makes it speak for the lines beside it.
		const lines = { goal: "g", acceptance: "a", scopeOut: "s", verify: "bun run check" };
		const evidence = promiseEvidence({ contract: lines });
		const live = numberedCard("7", {
			lane: "plan",
			contract: { ...lines, approved: { by: "lead", at: NOW, evidence } },
		});
		const told = {
			...lines,
			approved: { by: "lead", at: NOW, told: { at: NOW }, evidence },
		};
		expect(formatCard(live, undefined, NOW)).toContain("approved: lead · not told");
		expect(formatCard({ ...live, contract: told }, undefined, NOW)).toContain("approved: lead");
		expect(formatCard({ ...live, lane: "done" }, undefined, NOW)).not.toContain("not told");
	});

	test("an owner whose handoff was never told says so, and a claimed one does not", () => {
		// The handoff lives on the owner, so its presence is what says a message was owed: a claim
		// draws nothing, a released card has no owner to draw from, and a finished card is history.
		const handed = (handoff: { at: number; told?: { at: number } }, overrides: Partial<Card> = {}) =>
			numberedCard("7", { lane: "plan", owner: { id: "s-core", label: "api-core", handoff }, ...overrides });
		expect(formatCard(handed({ at: NOW }), undefined, NOW)).toContain("owner: api-core · not told");
		expect(formatCard(handed({ at: NOW, told: { at: NOW } }), undefined, NOW)).toContain("owner: api-core\n");
		expect(formatCard(numberedCard("7", { lane: "plan", owner: { label: "api-core" } }), undefined, NOW)).toContain(
			"owner: api-core\n",
		);
		expect(formatCard(handed({ at: NOW }, { lane: "done" }), undefined, NOW)).not.toContain("not told");
	});

	test("a plan whose file is gone says so on the line that names it", () => {
		// The caller stat'ed it: a card block is one read of one card, which is the one place the
		// transcript can afford the answer before the reader calls `move`.
		const planned = capped({ planPath: "/Users/gavin/.pi/agent/plans/abc123/webhook.md" });
		expect(formatCard(planned, undefined, NOW)).not.toContain("· gone");
		expect(formatCard(planned, undefined, NOW, true)).toContain("· gone");
	});

	test("a card read says what the lane cap took, beside what the note cap took", () => {
		const text = formatCard(capped(), undefined, NOW);
		expect(text).toContain("0 notes (3 earlier dropped)");
		expect(text).toContain("2 earlier lane changes dropped");
	});

	test("the rollup names the cards, because a count on the card is where nobody looks", () => {
		const cards = [capped(), boardCard("7")];
		const text = formatRound(cards, buildRound(cards, NOW));
		expect(text).toContain("dropped history: #49 — the card keeps the count, not the text");
		// A card that lost nothing is not named: the line is about the loss, not the board.
		expect(text).not.toContain("#7 (");
	});

	test("says nothing at all on a board that dropped nothing", () => {
		const cards = [boardCard("7")];
		expect(formatRound(cards, buildRound(cards, NOW))).not.toContain("dropped history");
	});
});

describe("a card set aside", () => {
	const SHELF = { why: "waiting on the release", by: "billing-lead", at: NOW };

	test("the listing names the reason, so an unassigned row is not read as work to pick up", () => {
		const text = formatBoard([boardCard("7", { waiting: SHELF })], { hiddenDone: 0, archived: 0, skipped: [] });
		expect(text).toContain("#7 backlog · Card 7 · unassigned · shelved: waiting on the release");
	});

	test("the card's own line carries the reason, and how long is left when it was bounded", () => {
		expect(formatCard(boardCard("7", { waiting: SHELF }), undefined, NOW)).toContain("shelved: waiting on the release");
		const bounded = boardCard("7", { waiting: { ...SHELF, until: NOW + 86_400_000 } });
		expect(formatCard(bounded, undefined, NOW)).toContain("due in 1d");
		// A bound that passed is a sentence and not a write: nothing on this board wakes a card.
		expect(formatCard(boardCard("7", { waiting: { ...SHELF, until: NOW - 1 } }), undefined, NOW)).toContain(
			"its date has passed",
		);
	});
});

describe("a card's listing line", () => {
	test("names every dependency it waits on, in the order the card named them", () => {
		// The clause had no case of its own: the detail line's `waits on: #1` reads like the same
		// fact, and it is a different sentence. The separator is the input that makes this fail,
		// and `cardRefs` is the one body that decides it.
		const cards = [boardCard("2"), boardCard("3"), boardCard("7", { dependsOn: ["3", "2"] })];
		const text = formatBoard(cards, { hiddenDone: 0, archived: 0, skipped: [] });
		expect(text).toContain("#7 backlog · Card 7 · unassigned · waits on #3, #2");
	});
});

describe("the archivable count", () => {
	test("counts the finished cards nothing open waits on", () => {
		const done = boardCard("1", { lane: "done" });
		const waited = boardCard("2", { lane: "done" });
		const open = boardCard("3", { lane: "plan", dependsOn: ["2"] });
		const round = buildRound([done, waited, open], NOW);
		expect(round.done.map((card) => card.id)).toEqual(["1", "2"]);
		expect(round.archivable.map((card) => card.id)).toEqual(["1"]);
	});

	test("a finished card another finished card names is archivable", () => {
		const first = boardCard("1", { lane: "done" });
		const second = boardCard("2", { lane: "done", dependsOn: ["1"] });
		const round = buildRound([first, second], NOW);
		// The dependent is finished too: nothing is held up, so nothing is kept.
		expect(round.archivable.map((card) => card.id)).toEqual(["1", "2"]);
	});
});

describe("the archive result", () => {
	/** Both tools over this suite's harness: the details a call hands the transcript block. */
	async function archiveTool() {
		const suite = board();
		registerTools(suite.harness.fake.pi, suite.harness.runtime, { defer: stubDeferred() });
		const tool = suite.harness.fake.pi.tools.get(BOARD_TOOL);
		if (!tool) throw new Error("the board tool was not registered");
		const cardTool = suite.harness.fake.pi.tools.get(CARD_TOOL);
		if (!cardTool) throw new Error("the card tool was not registered");
		const store = await suite.harness.runtime.store(suite.harness.ctx.cwd);
		const callOn = (definition: typeof tool) => async (args: Record<string, unknown>) =>
			(await definition.execute("call-1", args, undefined, undefined, suite.harness.ctx)) as {
				content: Array<{ type: string; text: string }>;
				details: BoardDetails;
			};
		return { call: callOn(tool), callCard: callOn(cardTool), store };
	}

	test("states what it moved, and the card a second call found aside", async () => {
		const { call, callCard, store } = await archiveTool();
		const card = await store.create({ title: "Finished", paths: [] }, ME, NOW);
		await advance(store, card.id, "done", { owner: ME }, NOW);
		const moved = await callCard({ action: "archive", id: card.id });
		expect(moved.details.archive?.moved).toEqual([card.id]);
		// Asked twice is one state: the outcome names the card already aside, and the sweep after
		// it is an empty answer — the two calls that used to draw `0 cards` over their sentence.
		const again = await callCard({ action: "archive", id: card.id });
		expect(again.details.archive).toEqual({ moved: [], kept: [], held: [], failed: [], already: card.id });
		const empty = await call({ action: "archive" });
		expect(boardResultText(empty)).toBe("No finished cards to archive.");
		expect(empty.details.archive).toEqual({ moved: [], kept: [], held: [], failed: [] });
	});

	test("states a card a live link kept, and what the sweep failed on", async () => {
		const { call, store } = await archiveTool();
		const kept = await store.create({ title: "Finished, still waited on", paths: [] }, ME, NOW);
		const waiting = await store.create({ title: "Waiting one", paths: [] }, ME, NOW);
		await advance(store, kept.id, "done", { owner: ME }, NOW);
		await store.mutate(waiting.id, { kind: "edit", dependsOn: [kept.id] }, ME, NOW);
		const swept = await call({ action: "archive" });
		// The hold is a fact the block draws, not only a sentence in the text.
		expect(swept.details.archive).toEqual({ moved: [], kept: [kept.id], held: [], failed: [] });
		expect(boardResultText(swept)).toContain(`1 card kept: an open card still waits on #${kept.id}.`);
	});

	test("refuses by name the card a live link kept, so the two doors agree", async () => {
		const { callCard, store } = await archiveTool();
		const kept = await store.create({ title: "Finished, still waited on", paths: [] }, ME, NOW);
		const waiting = await store.create({ title: "Waiting one", paths: [] }, ME, NOW);
		await advance(store, kept.id, "done", { owner: ME }, NOW);
		await store.mutate(waiting.id, { kind: "edit", dependsOn: [kept.id] }, ME, NOW);
		// The sweep keeps it, so naming it must not be the way round the same rule: archiving here
		// would leave a `dependsOn` pointing at a card no read of the board opens.
		const named = await callCard({ action: "archive", id: kept.id });
		expect(named.details.error).toBe(
			`#${kept.id} is finished, and #${waiting.id} (backlog) still waits on it: clear the link first, or the dependency would name a card the board no longer opens.`,
		);
		// Nothing half-applied, and the way out is one edit by the card that waits.
		expect((await store.list()).map((card) => card.id)).toContain(kept.id);
		await store.mutate(waiting.id, { kind: "edit", dependsOn: [] }, ME, NOW);
		expect((await callCard({ action: "archive", id: kept.id })).details.archive?.moved).toEqual([kept.id]);
	});

	test("closes an archived card's record, and keeps the one write it takes", async () => {
		const { callCard, store } = await archiveTool();
		const card = await store.create({ title: "Finished", paths: [] }, ME, NOW);
		await advance(store, card.id, "done", { owner: ME }, NOW);
		await callCard({ action: "archive", id: card.id });
		// A card set aside is history: the three operations that used to apply to one are refused,
		// and each names the one that is left. The refusal is the pile's, asked before any step, so
		// it stands even where the step would have refused for a reason of its own.
		for (const args of [
			{ action: "note", id: card.id, note: "late" },
			{ action: "edit", id: card.id, title: "Restated" },
			{ action: "take", id: card.id },
		]) {
			const refused = await callCard(args);
			expect(refused.details.error).toBe(
				`#${card.id} is archived: its record is read-only, and \`drop\` removes it for good.`,
			);
		}
		// Asked again is the quiet no-op, and `drop` still ends it — nothing un-archives, so that is
		// the one way out a card set aside by mistake has.
		expect((await callCard({ action: "archive", id: card.id })).details.archive?.already).toBe(card.id);
		expect((await callCard({ action: "drop", id: card.id })).details.dropped).toBe(card.id);
	});
});

describe("a session that cannot say who it is", () => {
	test("is refused carrying the tool's name, not thrown", async () => {
		const { harness } = board();
		// The roster is a file, so reading it fails like any other read: a tool that throws is a call
		// the transcript cannot draw, and the refusal is the same failure with somewhere to put it.
		const blind: BoardSession = {
			...harness.runtime,
			who: async () => {
				throw new Error("the roster is unreadable");
			},
		};
		registerTools(harness.fake.pi, blind, { defer: stubDeferred() });
		const tool = harness.fake.pi.tools.get(BOARD_TOOL);
		if (!tool) throw new Error("the board tool was not registered");
		const result = (await tool.execute("call-1", { action: "read" }, undefined, undefined, harness.ctx)) as {
			content: Array<{ type: string; text: string }>;
			details: BoardDetails;
		};
		expect(result.details.error).toBe("the roster is unreadable");
		expect(result.details.me.label).toBe(BOARD_TOOL);
	});
});
