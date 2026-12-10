/**
 * The `board` tool: the collection's four verbs, every refusal, and the state a refusal leaves behind.
 *
 * `board` never names a card: `read` shows the board or its archive, `state` prints the seat's line,
 * `add` makes one, and `archive` folds finished cards away. A case
 * that names an id is `card.test.ts`'s, and the gates a signature ends are `card-gates.test.ts`'s.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { BOARD_ACTIONS, BOARD_VERBS } from "../../lib/record/workflow/actions.ts";
import { buildRound } from "../../lib/record/board/round.ts";
import { actorOf } from "./card/session.ts";
import { advance, TEST_CONTRACT } from "../../test/helpers/board-flow.ts";
import { boardResultText } from "../../test/helpers/fixtures/board-cards.ts";
import {
	LEAD,
	LEAD_ID,
	LINES,
	NOW,
	joinBus,
	seed,
	tempTracker,
	toolsFactory,
	writePlan,
} from "../../test/helpers/board-tools.ts";
import { tempDir } from "../../test/helpers/env.ts";

const temps = tempTracker();
afterAll(() => temps.flush());

/** A board with both tools registered; `call` drives `board`, `callCard` drives `card`. */
const harness = toolsFactory(temps.track);

describe("the registration", () => {
	test("declares the surface the tool needs", () => {
		const { tool } = harness();
		expect(tool.name).toBe("board");
		expect(tool.promptSnippet.length).toBeGreaterThan(0);
		expect(tool.promptGuidelines.length).toBeGreaterThan(0);
		expect(tool.annotations).toEqual({ readOnlyHint: false, destructiveHint: true, openWorldHint: false });
		expect(tool.executionMode).toBe("sequential");
	});

	test("states every verb once, from the table that owns them", () => {
		const { tool } = harness();
		// The table is one owner: a verb without a doc would reach the model as a bare name.
		for (const verb of BOARD_ACTIONS) {
			expect(BOARD_VERBS.docs[verb].length, verb).toBeGreaterThan(0);
			expect(tool.description, verb).toContain(`\`${verb}\` `);
			expect(tool.promptSnippet).toContain(verb);
		}
		// The field publishes the choice, and the description publishes the meanings — one list, in one
		// place, because the copy that stood here offered a verb no table carried (#1315, #1418).
		expect(tool.parameters.properties.action.description).toBe("One of the verbs the description lists.");
	});

	test("publishes every verb the domain's own list names", () => {
		// One owner, `lib/record/workflow/actions.ts`: the schema is hand-written beside it, so what is
		// checked is that every verb reached the published parameters, not that two copies agree.
		const published = JSON.stringify(harness().tool.parameters);
		for (const verb of BOARD_ACTIONS) expect(published).toContain(`"${verb}"`);
	});

	test("names every group the lead's rollup reports", () => {
		const { tool } = harness();
		const spelled: Record<string, string> = { unapproved: "awaiting approval", unreviewed: "awaiting review" };
		const groups = Object.keys(buildRound([], NOW)).map((key) => spelled[key] ?? key);
		const described = `${BOARD_VERBS.docs.read} ${tool.parameters.properties.round?.description ?? ""}`.toLowerCase();
		for (const group of groups) expect(described, group).toContain(group);
	});

	test("refuses a verb it does not have, without throwing", async () => {
		const { call } = harness();
		const result = await call({ action: "reopen" });
		expect(result.isError).toBe(true);
		expect(result.details.error).toContain("unknown action");
	});
});

describe("a field the verb does not act on", () => {
	test("is refused, naming the verb that takes it, and writes nothing", async () => {
		const { call, callCard } = harness();
		// `add` used to accept this and drop it: the caller could not tell a recorded link from an
		// ignored one, and the card was written without it. `edit` is the card tool's verb now.
		const result = await call({ action: "add", title: "Export orders as CSV", dependsOn: ["31"] });
		expect(result.isError).toBe(true);
		expect(result.details.error).toBe("add does not act on dependsOn: card `edit` takes it.");
		expect(boardResultText(await call({ action: "read" }))).toBe("The board is empty.");
		// The same rule holds on the other surface, where the verb is the one that reads.
		const shown = await callCard({ action: "show", id: "1", title: "x" });
		expect(shown.details.error).toContain("does not act on title");
	});

	test("names every stray field and the verb that takes each", async () => {
		const { call } = harness();
		const result = await call({ action: "add", title: "x", goal: "why", mine: true });
		// Two strays, and each names the call that would take it: `goal` is the card tool's, so the
		// sentence names the tool, and `mine` is this tool's own read.
		expect(result.details.error).toBe("add does not act on goal, mine: card `contract` takes goal; `read` takes mine.");
		const lane = await call({ action: "read", lane: "execute", round: true });
		expect(lane.isError).toBeFalsy();
	});

	test("refuses a stray field before it touches a card, so a refused call writes nothing", async () => {
		const { call, runtime, ctx } = harness({ bus: true });
		// A member, because the round's rule answers first for a session that has not joined: this case
		// is about the argument, so it is asked from a session the surface is open to.
		await joinBus({ runtime, ctx }, LEAD_ID, LEAD);
		const refused = await call({ action: "add", title: "x", dependsOn: ["1"] });
		expect(refused.isError).toBe(true);
		expect(refused.details.error).toContain("does not act on dependsOn");
		// And nothing landed: the board still holds no card.
		const after = await call({ action: "read" });
		expect(after.details.cards ?? []).toEqual([]);
	});

	test("publishes no field that no verb acts on, and invents none", () => {
		const { tool } = harness();
		const published = Object.keys(tool.parameters.properties).filter((field) => field !== "action");
		const claimed = new Set(Object.values(BOARD_VERBS.fields).flat());
		expect(published.filter((field) => !claimed.has(field))).toEqual([]);
		expect([...claimed].filter((field) => !published.includes(field))).toEqual([]);
	});
});

describe("list", () => {
	test("says so when the board is empty", async () => {
		const { call } = harness();
		const result = await call({ action: "read" });
		expect(boardResultText(result)).toBe("The board is empty.");
		expect(result.details.cards).toEqual([]);
	});

	test("names a card file it cannot read, instead of calling the board empty", async () => {
		const agentDir = temps.track(tempDir("pi-agent-"));
		const { call, ctx, runtime, callCard } = harness({ agentDir });
		// A board written by a newer build: its file is there, and this build refuses it.
		const store = await runtime.store(ctx.cwd);
		await store.ensure();
		writeFileSync(join(store.dir, "cards", "0007.json"), JSON.stringify({ v: 4, id: "7", title: "Newer" }));

		const listed = await call({ action: "read" });
		// A refused file is still on the board, so the sentence names the state, not emptiness.
		expect(boardResultText(listed)).toStartWith("No open cards.\n");
		expect(boardResultText(listed)).toContain("1 file this build cannot read: 0007.json (version 4)");
		const missing = await callCard({ action: "show", id: "7" });
		expect(missing.isError).toBe(true);
		expect(boardResultText(missing)).toContain("#7 is there and this build cannot read it (0007.json: version 4)");
	});

	test("names the next step, because the claim is what commits the session to a plan", async () => {
		const { call, callCard } = harness();
		await call({ action: "add", title: "One" });
		const claimed = await callCard({ action: "take", id: "1" });
		expect(boardResultText(claimed)).toContain(
			"next: design it in plan mode, `plan` action `write`, then `contract` with the path it returned",
		);
		// Only a claim says it: the card's other writes do not repeat the instruction.
		expect(boardResultText(await callCard({ action: "release", id: "1" }))).not.toContain("next:");
	});

	test("lists in lane order, with the holder", async () => {
		const { call, callCard } = harness();
		const added = await call({ action: "add", title: "Billing webhook accepts orders", paths: ["src/billing"] });
		const id = added.details.card?.id ?? "";
		await callCard({ action: "take", id: id });
		const later = await call({ action: "add", title: "Retry branches merge cleanly" });
		expect(later.details.card?.id).toBe("2");
		const result = await call({ action: "read" });
		expect(result.details.cards?.map((card) => card.lane)).toEqual(["backlog", "plan"]);
		expect(boardResultText(result)).toContain("#2 backlog · Retry branches merge cleanly · unassigned");
		expect(boardResultText(result)).toContain(`#1 plan · Billing webhook accepts orders · ${LEAD}`);
	});

	test("shows one card, however the id is written", async () => {
		const { call, callCard } = harness();
		await call({ action: "add", title: "One", note: "why it exists" });
		for (const card of ["1", "#1"]) {
			const result = await callCard({ action: "show", id: card });
			expect(result.details.card?.id).toBe("1");
			expect(boardResultText(result)).toContain(`last note (${LEAD}): why it exists`);
		}
	});

	test("prints a plan under the home directory the way the plan tool names it", async () => {
		const board = harness();
		const { call, runtime, ctx, callCard } = board;
		await call({ action: "add", title: "One" });
		const store = await runtime.store(ctx.cwd);
		const me = actorOf(await runtime.who(ctx, ctx.cwd));
		await advance(store, "1", "plan", { owner: me }, NOW);
		// The card stores the path resolved, so a read of it is where the home directory
		// has to be elided: it is the same plan whoever reads the board, and the prefix is
		// not the part that says which one.
		const plan = join(homedir(), "plans", "one.md");
		await store.mutate("1", { kind: "contract", artifact: { record: plan }, ...TEST_CONTRACT }, me, NOW);
		const result = await callCard({ action: "show", id: "1" });
		expect(boardResultText(result)).toContain("plan: ~/plans/one.md");
		// Shortened on the line, absolute in the details: only the transcript elides.
		expect(result.details.card?.planPath).toBe(plan);
	});

	test("refuses an id that is not a card id, and one that is not there", async () => {
		const { callCard } = harness();
		expect(boardResultText(await callCard({ action: "show", id: "four" }))).toContain('"four" is not a card id.');
		expect(boardResultText(await callCard({ action: "show", id: "9" }))).toContain("#9 does not exist.");
	});

	test("names an owner who finished, with the count of what it finished", async () => {
		const board = harness();
		const { call } = board;
		await call({ action: "add", title: "One" });
		await seed(board, "1", "done");
		const result = await call({ action: "read", round: true });
		// The group survives its last card finishing, and the line says so plainly
		// instead of leaving a bare "0" next to a teammate who did the work.
		expect(result.details.round?.owners.map((group) => group.label)).toEqual([LEAD]);
		expect(boardResultText(result)).toContain(`${LEAD} (0 cards, 1 done)`);
	});

	test("leaves the owners a bus has no record of out of the rollup, and out of its count", async () => {
		const board = harness();
		const { call, callCard } = board;
		const store = await board.runtime.store(board.ctx.cwd);
		// A label the bus cannot answer for and that holds nothing is not a row: the set only grows
		// with every label that ever claimed a card, so it is left out rather than stated once.
		const finished: Array<[string, string]> = [
			["s-old", "billing-old"],
			["s-older", "billing-older"],
		];
		for (const [index, [id, label]] of finished.entries()) {
			const owner = { id, label };
			const card = await store.create({ title: `${label} shipped ${index}`, paths: [] }, owner, NOW);
			await advance(store, card.id, "done", { owner }, NOW);
		}
		// This session is on the bus, so its own row is kept — the rollup is the only read near it.
		await joinBus(board, LEAD_ID, LEAD);
		await call({ action: "add", title: "Held here" });
		await callCard({ action: "take", id: "3" });
		const result = await call({ action: "read", round: true });
		expect(boardResultText(result)).not.toContain("with no record");
		expect(boardResultText(result)).not.toContain("billing-old (0 cards, 1 done)");
		// The headline counts the owners the block names, so a count and its lines cannot disagree.
		const text = boardResultText(result);
		const rollup = text.slice(text.indexOf("\n\n") + 2);
		expect(rollup.startsWith("1 owner ")).toBe(true);
		expect(text).toContain(`${LEAD} (1 card): #3`);
		// The details are unchanged: which owners the rollup holds is not the text's question.
		expect(result.details.round?.owners.map((group) => group.label).sort()).toEqual(
			["billing-old", "billing-older", LEAD].sort(),
		);
	});

	test("filters one lane", async () => {
		const { call, callCard } = harness();
		await call({ action: "add", title: "One" });
		await call({ action: "add", title: "Two" });
		await callCard({ action: "take", id: "2" });
		const result = await call({ action: "read", lane: "plan" });
		expect(result.details.cards?.map((card) => card.id)).toEqual(["2"]);
	});

	test("shows only what this session holds, and nothing for one that holds nothing", async () => {
		const cwd = temps.track(tempDir("pi-repo-"));
		const agentDir = temps.track(tempDir("pi-agent-"));
		const lead = harness({ cwd, agentDir, sessionId: "s-lead" });
		const peer = harness({ cwd, agentDir, sessionId: "s-peer" });
		await lead.call({ action: "add", title: "Mine" });
		await lead.call({ action: "add", title: "Theirs" });
		await lead.callCard({ action: "take", id: "1" });
		await peer.callCard({ action: "take", id: "2" });
		expect((await lead.call({ action: "read", mine: true })).details.cards?.map((card) => card.id)).toEqual(["1"]);
		// The same rule a claim is checked against: a lane filter narrows it, it does not
		// widen it, and a session holding nothing gets an empty list rather than the board.
		expect((await lead.call({ action: "read", mine: true, lane: "backlog" })).details.cards).toEqual([]);
		const stranger = harness({ cwd, agentDir, sessionId: "s-other" });
		expect((await stranger.call({ action: "read", mine: true })).details.cards).toEqual([]);
	});

	test("filters by a query over the title, the holder, a path hint, the plan, or a note", async () => {
		const board = harness();
		const { call, callCard } = board;
		await call({ action: "add", title: "Billing webhook", paths: ["src/billing"] });
		await call({ action: "add", title: "Retry branches", paths: ["src/git"] });
		await callCard({ action: "take", id: "2" });
		await callCard({
			action: "contract",
			id: "2",
			path: await writePlan(board, "retry-branches.md"),
			...LINES,
		});
		await callCard({ action: "note", id: "1", note: "waiting on the gateway owner" });
		const ids = async (query: string) => (await call({ action: "read", query })).details.cards?.map((card) => card.id);
		expect(await ids("webhook")).toEqual(["1"]);
		expect(await ids("src/git")).toEqual(["2"]);
		expect(await ids(LEAD.toUpperCase())).toEqual(["2"]);
		// The two fields that hold a card's reasoning are two it can be found by.
		expect(await ids("gateway owner")).toEqual(["1"]);
		expect(await ids("retry-branches")).toEqual(["2"]);
		expect(await ids("nothing here")).toEqual([]);
	});

	test("leaves the finished cards out of a plain listing, and says how many", async () => {
		const board = harness();
		const { call } = board;
		await call({ action: "add", title: "Open one" });
		await call({ action: "add", title: "Finished one" });
		await seed(board, "2", "done");
		const result = await call({ action: "read" });
		// A finished card is history, not work: it is not in the rows, and the count is what
		// stops the listing from reading as a one-card board.
		expect(result.details.cards?.map((card) => card.id)).toEqual(["1"]);
		expect(boardResultText(result)).toContain("#1 backlog · Open one");
		expect(boardResultText(result)).not.toContain("Finished one");
		expect(boardResultText(result)).toContain('1 done card hidden; pass lane: "done" to read it.');
		// The escape is the lane that names it, and it lists nothing else.
		const finished = await call({ action: "read", lane: "done" });
		expect(finished.details.cards?.map((card) => card.id)).toEqual(["2"]);
		expect(boardResultText(finished)).toContain("#2 done · Finished one");
		expect(boardResultText(finished)).not.toContain("hidden");
	});

	test("reads a board that is all finished as no open cards, and a query alone hides them", async () => {
		const board = harness();
		const { call, callCard } = board;
		await call({ action: "add", title: "Finished one" });
		await seed(board, "1", "done");
		const all = await call({ action: "read" });
		expect(boardResultText(all)).toBe('No open cards.\n1 done card hidden; pass lane: "done" to read it.');
		// A query narrows the listing, it does not widen it past the lane rule: the card it
		// would have matched is one the listing left out, and the count says so.
		const queried = await call({ action: "read", query: "Finished" });
		expect(queried.details.cards).toEqual([]);
		expect(boardResultText(queried)).toContain("1 done card hidden");
		// An empty board says only that.
		const empty = harness();
		expect(boardResultText(await empty.call({ action: "read" }))).toBe("The board is empty.");
		// A card set aside is not a card gone: the note under this line says where it went, so
		// the sentence names the state instead of claiming the board is bare.
		await callCard({ action: "archive", id: "1" });
		expect(boardResultText(await call({ action: "read" }))).toBe(
			"No open cards.\n1 card is set aside in the archive; pass archived: true to read it.",
		);
	});

	test("adds the lead's rollup when asked, over the whole board", async () => {
		const { call, callCard } = harness();
		await call({ action: "add", title: "One" });
		await call({ action: "add", title: "Two" });
		await callCard({ action: "take", id: "2" });
		const result = await call({ action: "read", round: true, lane: "backlog" });
		expect(result.details.cards?.map((card) => card.id)).toEqual(["1"]);
		expect(result.details.round?.owners.map((group) => group.label)).toEqual([LEAD]);
		expect(result.details.round?.unassigned.map((card) => card.id)).toEqual(["1"]);
		expect(result.details.round?.unplanned.map((card) => card.id)).toEqual(["2"]);
		expect(boardResultText(result)).toContain(
			"1 owner · 2 features · 0 ready · 1 unassigned · 0 shelved · 1 unplanned",
		);
	});
});

describe("add", () => {
	test("creates a todo card held by nobody, with its first note", async () => {
		const { call } = harness();
		const result = await call({
			action: "add",
			title: "Billing webhook",
			paths: ["src/billing"],
			note: "from the lead",
		});
		expect(result.isError).toBeFalsy();
		expect(result.details.card).toMatchObject({ id: "1", lane: "backlog", paths: ["src/billing"] });
		expect(result.details.card?.notes).toHaveLength(1);
		expect(result.details.me.label).toBe(LEAD);
	});

	test("refuses an invalid title, path, or note", async () => {
		const { call } = harness();
		expect(boardResultText(await call({ action: "add", title: "  " }))).toContain("title is required.");
		expect(boardResultText(await call({ action: "add", title: "T", paths: ["/etc/passwd"] }))).toContain("is absolute");
		expect(boardResultText(await call({ action: "add", title: "T", note: "" }))).toContain("note is required.");
	});

	test("takes a priority, which orders its lane", async () => {
		const { call } = harness();
		await call({ action: "add", title: "later" });
		await call({ action: "add", title: "now", priority: "high" });
		const result = await call({ action: "read" });
		expect(result.details.cards?.map((card) => card.id)).toEqual(["2", "1"]);
		expect(boardResultText(result)).toContain("#2 backlog · now · unassigned · high");
		expect(boardResultText(await call({ action: "add", title: "T", priority: "urgent" }))).toContain(
			"priority must be one of high, normal, low.",
		);
	});
});
