/**
 * The `card` tool: one card, by the id every one of its verbs names.
 *
 * `show` reads it, `edit` and `note` change what it says, `take`/`release` change who holds it,
 * `resume` and `close` change its lane, `drop` and `park` take it out of the round, and a refusal here hands
 * back the card it did not change. The gates a signature ends are `card-gates.test.ts`'s; the
 * collection is `board.test.ts`'s.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { MAX_NOTES } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { LEAD, LINES, PEER, seed, tempTracker, toolsFactory, writePlan } from "../../../../test/helpers/board-tools.ts";
import { seatedHarness } from "../../../../test/helpers/board.ts";
import { tempDir } from "../../../../test/helpers/env.ts";
import { boardResultText } from "../../../../test/helpers/fixtures/board-cards.ts";

const temps = tempTracker();
afterAll(() => temps.flush());

/** A board with both tools registered; `call` drives `board`, `callCard` drives `card`. */
const harness = toolsFactory(temps.track);

describe("a listing narrowed to one card", () => {
	test("refuses the filters that would only narrow a listing", async () => {
		const { call, callCard } = harness();
		await call({ action: "add", title: "One" });
		// Each of these changes nothing about a one-card answer, and a dropped field is what
		// `strayField` refuses one level up — so the call hears about it instead of the filter
		// disappearing.
		for (const filter of [{ lane: "backlog" }, { query: "One" }, { mine: true }, { round: true }]) {
			const result = await callCard({ action: "show", id: "1", ...filter });
			expect(result.isError, JSON.stringify(filter)).toBe(true);
			// The stray-field rule owns this one and names the verb that takes the field, which is
			// better than the sentence this case used to assert: it says where the field belongs.
			expect(result.details.error).toContain(`show does not act on ${Object.keys(filter)[0]}`);
		}
		// The archive answers the same way for the two fields it would otherwise drop, and a
		// card `show` does not name a pile: it reads the board and then the archive.
		const narrowed = await callCard({ action: "show", id: "1", archived: true, mine: true });
		expect(narrowed.details.error).toBe(
			"show does not act on archived, mine: `list` takes archived; `list` takes mine.",
		);
		const missing = await callCard({ action: "show", id: "1", archived: true });
		expect(missing.details.error).toBe("show does not act on archived: `list` takes it.");
		// The one read that needs no field at all: the id decides, and both piles are searched.
		expect((await callCard({ action: "show", id: "1" })).isError).toBeFalsy();
	});
});

describe("claim, release, resume and close", () => {
	test("claim takes the card for this session", async () => {
		const { call, ctx, callCard } = harness();
		await call({ action: "add", title: "One" });
		const result = await callCard({ action: "take", id: "1" });
		expect(result.details.card).toMatchObject({
			lane: "plan",
			owner: { id: ctx.sessionManager.getSessionId(), label: LEAD },
		});
	});

	test("a claim another session made is refused with that session's name", async () => {
		const cwd = temps.track(tempDir("pi-repo-"));
		const agentDir = temps.track(tempDir("pi-agent-"));
		const lead = harness({ cwd, agentDir, sessionId: "s-lead" });
		const peer = harness({ cwd, agentDir, sessionId: "s-peer" });
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		const result = await lead.callCard({ action: "take", id: "1" });
		expect(result.isError).toBe(true);
		expect(boardResultText(result)).toContain(`#1 is held by ${PEER}.`);
		expect(result.details.card?.owner?.label).toBe(PEER);
	});

	test("release returns it to the pool with no owner left", async () => {
		const { call, callCard } = harness();
		await call({ action: "add", title: "One" });
		await callCard({ action: "take", id: "1" });
		const result = await callCard({ action: "release", id: "1" });
		expect(result.details.card?.lane).toBe("backlog");
		expect(result.details.card?.owner).toBeUndefined();
	});

	test("park sets a card aside, and resume answers it", async () => {
		const { call, callCard } = harness();
		await call({ action: "add", title: "One" });
		await callCard({ action: "take", id: "1" });
		expect((await callCard({ action: "park", why: "parked", id: "1" })).details.card?.lane).toBe("blocked");
		const resumed = await callCard({ action: "resume", id: "1" });
		expect(resumed.details.card?.lane).toBe("plan");
		expect(resumed.details.card?.waiting).toBeUndefined();
		// A card that is not parked owes no answer.
		// A card that is not parked owes no answer: `resume` is the lane's own move, and the contract gate
		// is what a second call meets.
		expect(boardResultText(await callCard({ action: "resume", id: "1" }))).toContain("its contract needs");
	});

	test("`resign` is published, and reaches the rule rather than an unknown action", async () => {
		const { call, callCard } = harness();
		await call({ action: "add", title: "One" });
		await callCard({ action: "take", id: "1" });
		// The refusal is the lane's own, which is what says the verb the schema offered is dispatched.
		expect(boardResultText(await callCard({ action: "resign", id: "1" }))).toContain("a re-sign drops the spot-check");
	});

	test("a finished card's line names the commit, and a blocked card's names its reason", async () => {
		const board = harness();
		const { call, callCard } = board;
		await call({ action: "add", title: "Blocked one" });
		await call({ action: "add", title: "Finished one" });
		await callCard({ action: "take", id: "1" });
		await callCard({ action: "park", id: "1", why: "legal has to sign" });
		await seed(board, "2", "done");
		const listing = boardResultText(await call({ action: "list" }));
		expect(listing).toContain("blocked: legal has to sign");
		// A plain listing leaves the finished card out, so its line is read from the lane that
		// asks for it.
		const finished = boardResultText(await call({ action: "list", lane: "done" }));
		expect(finished).toContain(`#2 done · Finished one · ${LEAD}`);
	});

	test("a block records what it waits on, and the listing says so", async () => {
		const { call, callCard } = harness();
		await call({ action: "add", title: "One" });
		await callCard({ action: "take", id: "1" });
		const blocked = await callCard({ action: "park", id: "1", why: "legal has to sign" });
		expect(blocked.details.card?.waiting).toMatchObject({ why: "legal has to sign" });
		expect(boardResultText(blocked)).toContain("blocked: legal has to sign");
		expect(boardResultText(await call({ action: "list" }))).toContain("blocked: legal has to sign");
		// Releasing clears it: a park is a fact about an owned card, so a card back in the pool carries
		// none, and the transition log keeps what the park was.
		expect((await callCard({ action: "release", id: "1" })).details.card?.waiting).toBeUndefined();
		expect(boardResultText(await call({ action: "list" }))).not.toContain("blocked: legal has to sign");
	});

	test("every card verb needs the id the schema requires of each one", async () => {
		const { callCard } = harness();
		// The schema requires `id` of every verb, so a call without one is the one shape a suite has to
		// reach past the host for: the dispatch refuses it by name rather than answering for a card
		// nobody named.
		for (const action of ["show", "take", "release", "resume", "park", "note", "contract", "present", "drop"]) {
			expect(boardResultText(await callCard({ action })), action).toContain("card needs an id");
		}
	});

	test("release from the holder takes the card back from whoever holds it, and keeps its notes", async () => {
		const cwd = temps.track(tempDir("pi-repo-"));
		const agentDir = temps.track(tempDir("pi-agent-"));
		const lead = harness({ cwd, agentDir, sessionId: "s-lead" });
		await seatedHarness({ ...lead, cwd, now: 50_000 });
		const peer = harness({ cwd, agentDir, sessionId: "s-peer" });
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		await peer.callCard({ action: "note", id: "1", note: "half done" });
		// `from` names the holder, and the rule decides who may take it: the lead from anyone.
		const result = await lead.callCard({ action: "release", id: "1", from: PEER });
		expect(result.details.card).toMatchObject({ lane: "backlog" });
		expect(result.details.card?.owner).toBeUndefined();
		expect(result.details.card?.notes.map((note) => note.text)).toEqual(["half done"]);
	});
});

describe("edit and the links between cards", () => {
	test("fixes a title and a path hint anyone can reach while nobody holds it", async () => {
		const { call, callCard } = harness();
		await call({ action: "add", title: "Billing webhok" });
		const result = await callCard({ action: "edit", id: "1", title: "Billing webhook", paths: ["src/billing"] });
		expect(result.details.card).toMatchObject({ title: "Billing webhook", paths: ["src/billing"] });
		expect(boardResultText(result)).toContain("#1 backlog · Billing webhook");
	});

	test("refuses an edit with nothing to change, and one another session holds", async () => {
		const cwd = temps.track(tempDir("pi-repo-"));
		const agentDir = temps.track(tempDir("pi-agent-"));
		const lead = harness({ cwd, agentDir, sessionId: "s-lead" });
		const peer = harness({ cwd, agentDir, sessionId: "s-peer" });
		await lead.call({ action: "add", title: "One" });
		expect(boardResultText(await lead.callCard({ action: "edit", id: "1" }))).toContain(
			"edit needs a title, paths, type, breaking, priority, or dependsOn.",
		);
		await peer.callCard({ action: "take", id: "1" });
		const refused = await lead.callCard({ action: "edit", id: "1", title: "mine now" });
		expect(refused.isError).toBe(true);
		expect(boardResultText(refused)).toContain(`#1 is held by ${PEER}. Only its owner can edit it.`);
		expect(refused.details.card?.title).toBe("One");
	});

	test("records what a card waits for, and refuses the claim until that lands", async () => {
		const { call, callCard } = harness();
		await call({ action: "add", title: "Retry branches" });
		await call({ action: "add", title: "Billing webhook" });
		const linked = await callCard({ action: "edit", id: "2", dependsOn: ["1"] });
		expect(linked.details.card?.dependsOn).toEqual(["1"]);
		// The dependency is named; its lane is `list`'s to add, because the edit answer
		// does not read the whole board.
		expect(boardResultText(linked)).toContain("waits on: #1");
		expect(boardResultText(await callCard({ action: "show", id: "2" }))).toContain("waits on: #1 (backlog)");
		// The blocker's own answer names what it holds up, which is the half a card cannot say
		// about itself: it is the cost of leaving #1 undone.
		expect(boardResultText(await callCard({ action: "show", id: "1" }))).toContain("waited on by 1 card: #2 (backlog)");
		await call({ action: "add", title: "Third" });
		await callCard({ action: "edit", id: "3", dependsOn: ["1"] });
		expect(boardResultText(await callCard({ action: "show", id: "1" }))).toContain(
			"waited on by 2 cards: #2 (backlog), #3 (backlog)",
		);
		const refused = await callCard({ action: "take", id: "2" });
		expect(refused.isError).toBe(true);
		expect(boardResultText(refused)).toContain("#2 waits on #1 (backlog).");
		const board = harness({ cwd: tempDir("pi-repo-") });
		await board.call({ action: "add", title: "Retry branches" });
		await board.call({ action: "add", title: "Billing webhook" });
		await board.callCard({ action: "edit", id: "2", dependsOn: ["1"] });
		await seed(board, "1", "done");
		expect((await board.callCard({ action: "take", id: "2" })).details.card?.lane).toBe("plan");
	});

	test("refuses a link to a card that is not there, to itself, and around a loop", async () => {
		const { call, callCard } = harness();
		await call({ action: "add", title: "One" });
		await call({ action: "add", title: "Two" });
		expect(boardResultText(await callCard({ action: "edit", id: "1", dependsOn: ["9"] }))).toContain(
			"#9 does not exist.",
		);
		expect(boardResultText(await callCard({ action: "edit", id: "1", dependsOn: ["1"] }))).toContain(
			"#1 cannot wait on itself.",
		);
		await callCard({ action: "edit", id: "2", dependsOn: ["1"] });
		expect(boardResultText(await callCard({ action: "edit", id: "1", dependsOn: ["2"] }))).toContain(
			"#1 cannot wait on #2: that would make a loop.",
		);
	});

	test("says when a card was offered and nobody took it", async () => {
		const { call, runtime, ctx, callCard } = harness();
		const added = await call({ action: "add", title: "Retry branches" });
		const id = added.details.card?.id ?? "";
		// The offer is `team`'s verb, written by the rules: seed it where a lead's offer would
		// leave it, and read the card back through the tool.
		const store = await runtime.store(ctx.cwd);
		await store.mutate(id, { kind: "offer" }, { label: "billing-lead" }, 55_000);
		expect(boardResultText(await callCard({ action: "show", id: id }))).toContain(
			"offered: 1m ago, and nobody took it",
		);
		// A claim answers it, so the line goes with the record.
		await callCard({ action: "take", id: id });
		expect(boardResultText(await callCard({ action: "show", id: id }))).not.toContain("offered:");
	});

	test("refuses to drop a card another one waits on", async () => {
		const { call, callCard } = harness();
		await call({ action: "add", title: "One" });
		await call({ action: "add", title: "Two" });
		await callCard({ action: "edit", id: "2", dependsOn: ["1"] });
		const refused = await callCard({ action: "drop", id: "1" });
		expect(refused.isError).toBe(true);
		expect(boardResultText(refused)).toContain("#1 is waited on by #2; drop that card first.");
	});
});

describe("note and plan", () => {
	test("note appends, and the oldest drop past the cap", async () => {
		const { call, callCard } = harness();
		await call({ action: "add", title: "One" });
		await callCard({ action: "take", id: "1" });
		for (let index = 0; index < MAX_NOTES + 1; index++)
			await callCard({ action: "note", id: "1", note: `note ${index}` });
		const result = await callCard({ action: "note", id: "1", note: "last" });
		expect(result.details.card?.notes).toHaveLength(MAX_NOTES);
		expect(result.details.card?.notesDropped).toBe(2);
	});

	test("plan records the file, and only the owner may", async () => {
		const cwd = temps.track(tempDir("pi-repo-"));
		const agentDir = temps.track(tempDir("pi-agent-"));
		const lead = harness({ cwd, agentDir, sessionId: "s-lead" });
		const peer = harness({ cwd, agentDir, sessionId: "s-peer" });
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		expect(boardResultText(await lead.callCard({ action: "contract", id: "1", path: "p.md", ...LINES }))).toContain(
			"Only its owner records a plan.",
		);
		const plan = await writePlan(peer, "one.md");
		const result = await peer.callCard({ action: "contract", id: "1", path: plan, ...LINES });
		// The card keeps the plan's name in this repository's store, so another host can join it to its own.
		expect(result.details.card?.planPath).toBe("one.md");
	});
});

describe("drop", () => {
	test("removes a todo card and reports the id", async () => {
		const { call, callCard } = harness();
		await call({ action: "add", title: "One" });
		const result = await callCard({ action: "drop", id: "1" });
		expect(result.details.dropped).toBe("1");
		expect(boardResultText(result)).toBe("#1 dropped, with its notes.");
	});

	test("refuses a live card another session holds", async () => {
		const cwd = temps.track(tempDir("pi-repo-"));
		const agentDir = temps.track(tempDir("pi-agent-"));
		const lead = harness({ cwd, agentDir, sessionId: "s-lead" });
		const peer = harness({ cwd, agentDir, sessionId: "s-peer" });
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		const result = await lead.callCard({ action: "drop", id: "1" });
		expect(result.isError).toBe(true);
		expect(boardResultText(result)).toContain("cannot be dropped while someone holds it");
		expect(result.details.card?.id).toBe("1");
	});
});

describe("the details a refusal carries", () => {
	test("name the action and keep the card, so a retry starts from the truth", async () => {
		const { call, callCard } = harness();
		await call({ action: "add", title: "One" });
		await callCard({ action: "take", id: "1" });
		const refused = await callCard({ action: "take", id: "1" });
		expect(refused.isError).toBeFalsy();
		// Claiming what you already hold is a no-op, not a failure.
		expect(refused.details.card?.rev).toBe(2);
	});
});

/** Two sessions over one board: the state #1323 was reported from, staged down to its ingredients. */
const twoSessions = async () => {
	const cwd = temps.track(tempDir("take-cwd-"));
	const agentDir = temps.track(tempDir("take-agent-"));
	const open = harness({ cwd, agentDir, sessionId: "s-kate" });
	const peer = harness({ cwd, agentDir, sessionId: "s-sam" });
	return { cwd, kate: open, sam: peer, store: await open.runtime.store(cwd) };
};

describe("a refusal a reader can act on", () => {
	test("a take names the revision it read, so two panes can tell which read disagreed", async () => {
		// #1323: `show` and `take` disagreed about one owner, and the refusal named only the holder.
		// The rev is what makes the next report usable — it says which read the sentence came from.
		const { kate, sam } = await twoSessions();
		await kate.call({ action: "add", title: "One" });
		await kate.callCard({ action: "take", id: "1" });
		const refused = await sam.callCard({ action: "take", id: "1" });
		expect(refused.isError).toBe(true);
		expect(boardResultText(refused)).toMatch(/#1 is held by s-kate\. Read at rev \d+\./);
	});
});

describe("a released card stays takeable", () => {
	test("carries a live approval, a worktree path and an offer after the release, and the other session takes it", async () => {
		// The ingredients the three probes against #1323 skipped: a card carrying a contract and an
		// approval, a `.pi/worktrees` hint, and an offer written *between* the release and the take —
		// the one order where the delete-list a release writes and the owner a claim reads can part.
		const { kate, sam, store } = await twoSessions();
		await kate.call({ action: "add", title: "One", paths: [".pi/worktrees/x"] });
		await kate.callCard({ action: "take", id: "1" });
		await kate.callCard({
			action: "contract",
			id: "1",
			path: await writePlan(kate, "one.md"),
			goal: "g",
			acceptance: "a",
			scopeOut: "s",
			verify: "true",
		});
		await kate.callCard({ action: "release", id: "1" });
		await store.mutate("1", { kind: "offer", to: { id: "s-sam", label: "sam" } }, { id: "s-kate", label: "kate" }, 4);
		const taken = await sam.callCard({ action: "take", id: "1" });
		expect(taken.isError, boardResultText(taken)).toBeFalsy();
		expect(taken.details.card?.owner?.id).toBe("s-sam");
		// The contract survives the pool: what a release keeps is the plan, not the holder.
		expect(taken.details.card?.contract?.goal).toBe("g");
	});
});
