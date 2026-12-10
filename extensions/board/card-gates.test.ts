/**
 * The `card` verbs a gate decides: the contract, the presentation, the closing, and the handoff.
 *
 * These are the cases whose subject is a person's signature or another session's inbox rather than a
 * field on the card: `contract` writes what a plan promises, `present` asks for the sign the lane
 * owes, `move` to `done` needs that sign, `land` is the seat's, and `hand` is a peer.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MAX_CONTRACT } from "../../lib/record/board/contract.ts";
import type { BoardDetails } from "./card/answer.ts";
import { notOnTeam } from "../../lib/record/team/join.ts";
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
import { boardHarness } from "../../test/helpers/board.ts";
import { registerTools } from "./tools.ts";
import { tempDir } from "../../test/helpers/env.ts";
import { boardResultText } from "../../test/helpers/fixtures/board-cards.ts";

const temps = tempTracker();
afterAll(() => temps.flush());

/** A board with both tools registered; `call` drives `board`, `callCard` drives `card`. */
const harness = toolsFactory(temps.track);

describe("the flow: contract, approval, spot-check", () => {
	test("writes the plan file and the three lines in one call", async () => {
		const board = harness();
		const { call, callCard } = board;
		await call({ action: "add", title: "One" });
		await callCard({ action: "take", id: "1" });
		const plan = await writePlan(board);
		const result = await callCard({
			action: "contract",
			id: "1",
			path: plan,
			goal: "An order is stored once",
			acceptance: "A retry leaves one order",
			scopeOut: "No refunds",
		});
		expect(result.isError).toBeFalsy();
		expect(result.details.card?.contract).toEqual({
			goal: "An order is stored once",
			acceptance: "A retry leaves one order",
			scopeOut: "No refunds",
		});
		// The card prints the plan by the name it records, so the store's key and the plans prefix — the
		// host-specific half — are not on the line at all.
		expect(boardResultText(result)).toContain("plan: one.md");
		expect(boardResultText(result)).toContain("approved: nobody yet");
	});

	test("refuses a contract with no plan, and a line past its cap", async () => {
		const board = harness();
		const { call, callCard } = board;
		await call({ action: "add", title: "One" });
		await callCard({ action: "take", id: "1" });
		const missingPlan = await callCard({ action: "contract", id: "1", ...LINES });
		expect(boardResultText(missingPlan)).toBe(
			"Error: contract needs the plan file #1 is executed against: pass `path` as `plan` action `write` returned it.",
		);
		const plan = await writePlan(board);
		expect(
			boardResultText(await callCard({ action: "contract", id: "1", path: plan, goal: "x".repeat(MAX_CONTRACT + 1) })),
		).toBe(`Error: goal is ${MAX_CONTRACT + 1} characters; the limit is ${MAX_CONTRACT} — trim 1.`);
	});

	test("execute is refused until the lead approves the contract", async () => {
		const cwd = temps.track(tempDir("pi-repo-"));
		const agentDir = temps.track(tempDir("pi-agent-"));
		const lead = harness({ cwd, agentDir, sessionId: "s-lead" });
		const peer = harness({ cwd, agentDir, sessionId: "s-peer" });
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		await peer.callCard({ action: "contract", id: "1", path: await writePlan(peer), ...LINES });
		// The holder may present, and the sign is the person's: the move waits for the pen.
		expect((await peer.callCard({ action: "present", id: "1" })).isError).toBeFalsy();
		expect(boardResultText(await peer.callCard({ action: "advance", id: "1" }))).toContain("is not approved yet");
		const approved = await peer.sign("1");
		expect(approved.ok && approved.card.contract?.approved?.by).toBe("the person");
		expect(approved.ok && approved.card.lane).toBe("execute");
	});

	test("refuses a plan that is not in this repository's store, and writes nothing", async () => {
		const board = harness({ cwd: temps.track(tempDir("pi-repo-")) });
		const { call, callCard } = board;
		await call({ action: "add", title: "One" });
		await callCard({ action: "take", id: "1" });
		const elsewhere = join(temps.track(tempDir("pi-elsewhere-")), "one.md");
		writeFileSync(elsewhere, "# elsewhere\n");
		const result = await callCard({ action: "contract", id: "1", path: elsewhere, ...LINES });
		expect(result.isError).toBe(true);
		expect(boardResultText(result)).toContain("is not in this repository's plan store");
		expect(boardResultText(result)).toContain("action `write`");
		// A refused call leaves the card exactly as it was.
		expect((await callCard({ action: "show", id: "1" })).details.card?.contract).toBeUndefined();
	});

	test("hears the ownership refusal before the plan's, so the first fix is the right one", async () => {
		const cwd = temps.track(tempDir("pi-repo-"));
		const agentDir = temps.track(tempDir("pi-agent-"));
		const lead = harness({ cwd, agentDir, sessionId: "s-lead" });
		const peer = harness({ cwd, agentDir, sessionId: "s-peer" });
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		// Both facts are wrong; the state machine's rule is the one a caller can act on.
		expect(
			boardResultText(await lead.callCard({ action: "contract", id: "1", path: "/tmp/nowhere.md", goal: "g" })),
		).toContain("Only its owner records a plan.");
	});

	test("refuses execute when the plan it recorded is gone", async () => {
		const cwd = temps.track(tempDir("pi-repo-"));
		const agentDir = temps.track(tempDir("pi-agent-"));
		const lead = harness({ cwd, agentDir, sessionId: "s-lead" });
		const peer = harness({ cwd, agentDir, sessionId: "s-peer" });
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		const plan = await writePlan(peer);
		await peer.callCard({ action: "contract", id: "1", path: plan, ...LINES });
		await peer.callCard({ action: "present", id: "1" });
		await peer.sign("1");
		unlinkSync(plan);
		const refused = await peer.callCard({ action: "advance", id: "1" });
		expect(refused.isError).toBe(true);
		expect(boardResultText(refused)).toContain("the plan recorded for #1 is gone");
		expect(boardResultText(refused)).toContain("record it with `contract`");
		// Re-recording a plan that is there is what the refusal asked for, and a different file
		// is a different promise: the old sign does not travel, so the lead reads it again.
		const again = await writePlan(peer, "again.md");
		const recontracted = await peer.callCard({ action: "contract", id: "1", path: again });
		expect(recontracted.details.card?.contract?.approved).toBeDefined();
		expect(recontracted.details.card?.contract?.request).toBeUndefined();
		await peer.callCard({ action: "present", id: "1" });
		await peer.sign("1");
		const moved = await peer.callCard({ action: "advance", id: "1" });
		expect(moved.details.card?.lane).toBe("execute");
	});

	test("tells a card already executing to come back to plan when its plan is gone", async () => {
		// `contract` is written in plan and nowhere else, so "record it again" alone would send
		// an executing card into a second refusal.
		const cwd = temps.track(tempDir("pi-repo-"));
		const agentDir = temps.track(tempDir("pi-agent-"));
		const lead = harness({ cwd, agentDir, sessionId: "s-lead" });
		const peer = harness({ cwd, agentDir, sessionId: "s-peer" });
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		const plan = await writePlan(peer);
		await peer.callCard({ action: "contract", id: "1", path: plan, ...LINES });
		await peer.callCard({ action: "present", id: "1" });
		await peer.sign("1");
		await peer.callCard({ action: "advance", id: "1" });
		await peer.callCard({ action: "present", id: "1" });
		await peer.sign("1", "review");
		unlinkSync(plan);
		const refused = await peer.callCard({ action: "advance", id: "1" });
		expect(refused.isError).toBe(true);
		expect(boardResultText(refused)).toContain("the plan recorded for #1 is gone");
		expect(boardResultText(refused)).toContain("record it with `contract`");
	});

	test("a re-pointed plan loses the sign, so execute waits for a new approval", async () => {
		const cwd = temps.track(tempDir("pi-repo-"));
		const agentDir = temps.track(tempDir("pi-agent-"));
		const lead = harness({ cwd, agentDir, sessionId: "s-lead" });
		const peer = harness({ cwd, agentDir, sessionId: "s-peer" });
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		const first = await writePlan(peer, "first.md");
		await peer.callCard({ action: "contract", id: "1", path: first, ...LINES });
		await peer.callCard({ action: "present", id: "1" });
		await peer.sign("1");
		// The same three lines, a different file: what the peer read is not what would run.
		const second = await writePlan(peer, "second.md");
		const recontracted = await peer.callCard({ action: "contract", id: "1", path: second });
		expect(recontracted.details.card?.planPath).toBe("second.md");
		expect(recontracted.details.card?.contract?.approved).toBeDefined();
		expect(recontracted.details.card?.contract?.request).toBeUndefined();
		expect(boardResultText(await peer.callCard({ action: "advance", id: "1" }))).toContain("is not approved yet");
	});

	test("done is refused until the lead records a spot-check", async () => {
		const cwd = temps.track(tempDir("pi-repo-"));
		const agentDir = temps.track(tempDir("pi-agent-"));
		const lead = harness({ cwd, agentDir, sessionId: "s-lead" });
		const peer = harness({ cwd, agentDir, sessionId: "s-peer" });
		await lead.call({ action: "add", title: "One" });
		await peer.callCard({ action: "take", id: "1" });
		await peer.callCard({ action: "contract", id: "1", path: await writePlan(peer), ...LINES });
		await peer.callCard({ action: "present", id: "1" });
		await peer.sign("1");
		await peer.callCard({ action: "advance", id: "1" });
		// The lead may present a run, and the close still waits for the pen: an ask is not a sign.
		expect((await lead.callCard({ action: "present", id: "1" })).details.card?.review).toBeUndefined();
		expect(boardResultText(await peer.callCard({ action: "advance", id: "1" }))).toContain(
			"has no spot-check recorded",
		);
		await peer.callCard({ action: "present", id: "1" });
		await peer.sign("1", "review");
		expect((await peer.callCard({ action: "advance", id: "1" })).details.card?.lane).toBe("done");
	});
});

describe("archive", () => {
	test("sets a finished card aside and names the way to read it again", async () => {
		const board = harness();
		const { call, callCard } = board;
		await call({ action: "add", title: "Finished one", note: "kept" });
		await call({ action: "add", title: "Open one" });
		await seed(board, "1", "done");
		const result = await callCard({ action: "archive", id: "1" });
		expect(result.details.archive?.moved).toEqual(["1"]);
		expect(boardResultText(result)).toBe(
			"1 card archived: #1 — out of the board, its notes and plan still readable with archived: true.",
		);
		// The board no longer pays for it, and a listing that left it out says so rather
		// than reading as history somebody deleted.
		const listed = await call({ action: "read" });
		expect(listed.details.cards?.map((card) => card.id)).toEqual(["2"]);
		expect(boardResultText(listed)).toContain("1 card is set aside in the archive; pass archived: true to read it.");
		// Set aside and gone are different answers — and `show` is the one read that reaches both piles,
		// which is why it answers with the card and says which pile it came from.
		const miss = await callCard({ action: "show", id: "1" });
		expect(miss.isError).toBeFalsy();
		expect(boardResultText(miss)).toContain("archived: the record is read-only");
		const pile = await call({ action: "read", archived: true });
		expect(pile.details.cards?.map((card) => card.id)).toEqual(["1"]);
		expect(boardResultText(pile)).toContain(`#1 done · Finished one · ${LEAD}`);
	});

	test("names a card the sweep could not set aside, instead of dropping it from the report", async () => {
		const board = boardHarness({ now: NOW, track: temps.track });
		// A store where one card changes underneath the sweep: the refusal is the case the
		// report must not swallow, because "every finished card" would read as fewer.
		const inner = board.runtime;
		const refuseOnce = { refused: false };
		const racing = {
			...inner,
			store: async (cwd: string) => {
				const store = await inner.store(cwd);
				return {
					...store,
					mutate: async (...args: Parameters<typeof store.mutate>) => {
						const [id, op] = args;
						if (id === "2" && op.kind === "archive" && !refuseOnce.refused) {
							refuseOnce.refused = true;
							return { ok: false as const, error: "#2 kept changing while it was written; read it again." };
						}
						return store.mutate(...args);
					},
				};
			},
		};
		registerTools(board.fake.pi, racing as typeof inner, { defer: board.defer });
		const tool = board.fake.pi.tools.get("board");
		if (!tool) throw new Error("the board tool was not registered");
		const call = async (args: Record<string, unknown>) =>
			(await tool.execute("call-1", args, undefined, undefined, board.ctx)) as {
				content: Array<{ text: string }>;
				details: BoardDetails;
			};

		for (const title of ["One", "Two", "Three"]) await call({ action: "add", title });
		await seed({ runtime: board.runtime, ctx: board.ctx }, "1", "done");
		await seed({ runtime: board.runtime, ctx: board.ctx }, "2", "done");
		await seed({ runtime: board.runtime, ctx: board.ctx }, "3", "plan");

		const result = await call({ action: "archive" });
		expect(result.details.archive?.moved).toEqual(["1"]);
		expect(result.details.archive?.failed).toEqual([
			{ card: "2", error: "#2 kept changing while it was written; read it again." },
		]);
		expect(boardResultText(result)).toContain("1 card archived: #1");
		expect(boardResultText(result)).toContain(
			"#2 was not archived (#2 kept changing while it was written; read it again.)",
		);
		// And the card is still on the board, in its lane: a refusal never half-applies.
		expect((await call({ action: "read", lane: "done" })).details.cards?.map((card) => card.id)).toEqual(["2"]);
	});

	test("sets every finished card aside when no card is named", async () => {
		const board = harness();
		const { call } = board;
		for (const title of ["One", "Two", "Three"]) await call({ action: "add", title });
		await seed(board, "1", "done");
		await seed(board, "2", "done");
		await seed({ runtime: board.runtime, ctx: board.ctx }, "3", "plan");
		const result = await call({ action: "archive" });
		expect(result.details.archive?.moved).toEqual(["1", "2"]);
		expect(boardResultText(result)).toContain("2 cards archived: #1, #2");
		expect((await call({ action: "read" })).details.cards?.map((card) => card.id)).toEqual(["3"]);
		expect((await call({ action: "read", archived: true })).details.cards?.map((card) => card.id)).toEqual(["1", "2"]);
		// Nothing finished left to move is an answer, not a failure.
		expect(boardResultText(await call({ action: "archive" }))).toBe("No finished cards to archive.");
	});

	test("refuses a card that has not finished, and one that is already aside", async () => {
		const board = harness();
		const { call, callCard } = board;
		await call({ action: "add", title: "One" });
		const refused = await callCard({ action: "archive", id: "1" });
		expect(refused.isError).toBe(true);
		expect(refused.details.error).toBe("#1 is in backlog; only a finished card can be archived.");
		await seed(board, "1", "done");
		await callCard({ action: "archive", id: "1" });
		expect(boardResultText(await callCard({ action: "archive", id: "1" }))).toBe("#1 is already archived.");
	});

	test("keeps the id spent, so the next card takes a new one", async () => {
		const board = harness();
		const { call, callCard } = board;
		await call({ action: "add", title: "One" });
		await seed(board, "1", "done");
		await callCard({ action: "archive", id: "1" });
		const added = await call({ action: "add", title: "Two" });
		expect(added.details.card?.id).toBe("2");
	});

	test("refuses a lane and a rollup, which an out-of-board pile has no answer for", async () => {
		const { call } = harness();
		const lane = await call({ action: "read", archived: true, lane: "done" });
		expect(lane.isError).toBe(true);
		expect(lane.details.error).toBe(
			"archived does not read lane: the archive is one pile of finished cards, out of the board.",
		);
		expect((await call({ action: "read", archived: true, round: true })).details.error).toContain("round");
	});

	test("counts what it left aside under the rollup too, and reads one archived card by id", async () => {
		const board = harness();
		const { call, callCard } = board;
		await call({ action: "add", title: "One" });
		await seed(board, "1", "done");
		await callCard({ action: "archive", id: "1" });
		const round = await call({ action: "read", round: true });
		expect(boardResultText(round)).toContain("0 features");
		expect(boardResultText(round)).toContain("1 card is set aside in the archive");
		const one = await callCard({ action: "show", id: "1" });
		expect(one.details.card?.id).toBe("1");
		expect(boardResultText(one)).toContain("#1 done · One");
		// The other direction: `show` reads the board and the archive, so an id neither holds does not
		// exist rather than being "not in the archive".
		expect((await callCard({ action: "show", id: "9" })).details.error).toBe("#9 does not exist.");
	});
});

describe("the team", () => {
	test("a claim writes under the team's name, not the bus's address", async () => {
		const { call, runtime, ctx, callCard } = harness({ bus: true });
		// The join comes first, because the surface is closed to a session on no team (#1621): the card
		// is claimed inside a round or not at all, and the round is what gives the name.
		// The record's label is the derived address and a card is owned by the team's name (#1059).
		await joinBus({ runtime, ctx }, LEAD_ID, "core-claims");
		await call({ action: "add", title: "One" });
		const { owner } = (await callCard({ action: "take", id: "1" })).details.card ?? {};
		expect([owner?.id, owner?.label]).toEqual([LEAD_ID, (await runtime.who(ctx, ctx.cwd)).name]);
	});

	test("a session on no team cannot even add, and writes nothing while it is off it", async () => {
		const { call, callCard } = harness({ bus: true });
		const refused = await call({ action: "add", title: "One" });
		expect(refused.isError).toBe(true);
		expect(boardResultText(refused)).toContain(notOnTeam({ kind: "absent" }));
		// Nothing exists to claim, so the second door says the same thing rather than "does not exist".
		const claimed = await callCard({ action: "take", id: "1" });
		expect(claimed.isError).toBe(true);
		expect(boardResultText(claimed)).toContain(notOnTeam({ kind: "absent" }));
	});

	test("a refused claim leaves the card alone, so the next door is the team and not a retry", async () => {
		const { call, callCard } = harness({ bus: true });
		await call({ action: "add", title: "One" });
		await callCard({ action: "take", id: "1" });
		const retried = await callCard({ action: "take", id: "1" });
		// Still the same refusal: nothing about the first attempt landed.
		expect(retried.isError).toBe(true);
		expect(boardResultText(retried)).toContain(notOnTeam({ kind: "absent" }));
	});

	test("a solo board claims as it always has: with no bus loaded there is no team to be on", async () => {
		const { call, callCard } = harness();
		await call({ action: "add", title: "One" });
		const claimed = await callCard({ action: "take", id: "1" });
		expect(claimed.isError).toBeFalsy();
		// The name its id derives, which is what a session with no record writes as.
		expect(claimed.details.card?.owner).toEqual({ id: LEAD_ID, label: LEAD });
	});

	test("every verb of both tools is refused on no team, reads included", async () => {
		const { call, callCard } = harness({ bus: true });
		const refused = [
			await call({ action: "read" }),
			await call({ action: "read", round: true }),
			await call({ action: "add", title: "One" }),
			await callCard({ action: "show", id: "1" }),
			await callCard({ action: "note", id: "1", note: "looked at it" }),
		];
		// The rule is the surface's, not a verb's: a closed board is closed to a read too, and every one
		// of these says the same sentence, with the door in it.
		for (const result of refused) {
			expect(result.isError).toBe(true);
			expect(boardResultText(result)).toContain(notOnTeam({ kind: "absent" }));
		}
	});
});
