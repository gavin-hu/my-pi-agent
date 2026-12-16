/**
 * A presentation: who may ask for a sign, what the ask records, and when it stops speaking.
 *
 * The cases are the request's own — the card's contract carries it, the run and the account ride the
 * same write, and the two refusals a person's sign reads are this module's. What a sign *is* stays
 * `signs.test.ts`'s, and the sentences a refusal is written with are `lead.test.ts`'s.
 */

import { withoutRequest, liveRequest, requestRefusal, signOfLane } from "./signs.ts";
import { describe, expect, test } from "bun:test";
import { type Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import {
	applyOp,
	approved,
	boardOf,
	claimed,
	CORE,
	created,
	executing,
	LEAD,
	NOW,
	OTHER,
	provedFor,
	refusal,
	reviewed,
	stepOf,
	VERIFY,
	verifying,
	written,
} from "../../../../../test/helpers/fixtures/board-rules.ts";

/** The run a case presents: the contract's own command, and the commit it ran at. */
const run = (cmd = VERIFY, exit = 0) => ({ cmd, exit, at: NOW, sha: "1d3a8ce3" });

/** The op that presents `card`, with the proof its lane's sign covers. */
function presentOf(card: Card, extra: Record<string, unknown> = {}) {
	return { kind: "present" as const, sign: "approve" as const, artifact: provedFor(card), ...extra };
}

describe("a presentation", () => {
	test("the holder of a plan card records who is asking, and signs nothing", () => {
		const card = written();
		const presented = stepOf(card, presentOf(card), CORE);
		expect(presented.contract?.request).toEqual({ id: CORE.id, by: CORE.label, at: NOW });
		expect(presented.contract?.approved).toBeUndefined();
		expect(presented.lane).toBe("plan");
	});

	test("the lead may present a card it does not hold, because the ask is not the pen", () => {
		const card = written();
		expect(stepOf(card, presentOf(card), LEAD).contract?.request?.by).toBe(LEAD.label);
	});

	test("the account it carries is a note in the same write, attributed to the presenter", () => {
		const card = written();
		const presented = stepOf(card, presentOf(card, { text: "ran it in the worktree" }), CORE);
		expect(presented.notes.at(-1)).toEqual({ by: CORE.label, at: NOW, text: "ran it in the worktree" });
		expect(presented.contract?.request).toBeDefined();
	});

	test("a review's presentation carries the run and leaves the spot-check to the pen", () => {
		const card = verifying();
		const presented = stepOf(card, { kind: "present", sign: "review", verified: run() }, CORE);
		expect(presented.contract?.request?.verified).toEqual(run());
		expect(presented.review).toBeUndefined();
	});

	test("an edit that moves the merge subject ends the ask the run was made for", () => {
		// The run is evidence for one sentence, and a retitle derives another: the ask goes with the words it
		// signed rather than waiting for a pen the landing door would then refuse (#1540).
		const card = verifying();
		const presented = stepOf(card, { kind: "present", sign: "review", verified: run() }, CORE);
		const retitled = stepOf(presented, { kind: "edit", title: "another outcome" }, CORE);
		expect(liveRequest(retitled)).toBeUndefined();
		expect(requestRefusal(retitled)).toContain("has nothing presented");
	});

	test("refuses a session that is neither the holder nor the lead, because a queue is not a postbox", () => {
		const card = written();
		expect(refusal(applyOp(card, presentOf(card), OTHER, NOW, boardOf(card)))).toContain(
			"is presented by its holder or the seat",
		);
	});

	test("refuses a lane that owes no signature, naming the lane", () => {
		const card = created();
		expect(refusal(applyOp(card, { kind: "present", sign: "review" }, CORE, NOW, boardOf(card)))).toBe(
			"#4 is in backlog; finished work is spot-checked in execute.",
		);
	});

	test("refuses a gate somebody has already signed", () => {
		// An approved card is already in `execute`: the approval is the fact that opens the lane, so
		// a second approval is refused by the lane rather than by a second sign.
		const card = approved();
		expect(refusal(applyOp(card, presentOf(card), LEAD, NOW, boardOf(card)))).toBe(
			"#4 is in execute; a contract is approved in plan.",
		);
		const done = reviewed();
		expect(refusal(applyOp(done, { kind: "present", sign: "review" }, CORE, NOW, boardOf(done)))).toBe(
			"#4 is already spot-checked.",
		);
	});

	test("refuses a contract that is not written, naming the lines the sign would cover", () => {
		const card = claimed();
		expect(refusal(applyOp(card, { kind: "present", sign: "approve" }, CORE, NOW, boardOf(card)))).toContain(
			"has no contract to present yet: goal, acceptance, scopeOut, verify are missing",
		);
	});

	test("refuses a presentation whose plan the caller did not prove", () => {
		const card = written();
		expect(refusal(applyOp(card, { kind: "present", sign: "review" }, CORE, NOW, boardOf(card)))).toContain("plan");
	});

	test("refuses a run this build cannot read, rather than presenting a claim without evidence", () => {
		const card = verifying();
		expect(
			refusal(applyOp(card, { kind: "present", sign: "review", verified: { cmd: VERIFY } }, CORE, NOW, boardOf(card))),
		).toBe("#4's presentation carries a run this board cannot read.");
	});

	test("a lane names its sign, and a lane without one names nothing", () => {
		expect(signOfLane(written())).toBe("approve");
		expect(signOfLane(executing())).toBe("review");
		expect(signOfLane(created())).toBeUndefined();
	});
});

describe("the request a sign answers", () => {
	test("a fresh presentation speaks until the promise it covers changes", () => {
		const card = written();
		const presented = stepOf(card, presentOf(card), CORE);
		expect(liveRequest(presented)?.by).toBe(CORE.label);
		// A card-shaped edit is not a change to the promise the presentation was read against, so the
		// ask stays open; a contract write is, and drops it with the wording.
		const edited = stepOf(presented, { kind: "edit", type: "bug" }, CORE);
		expect(liveRequest(edited)?.by).toBe(CORE.label);
		const replanned = stepOf(
			presented,
			{ kind: "contract", artifact: provedFor(presented), goal: "a new promise" },
			CORE,
		);
		expect(liveRequest(replanned)).toBeUndefined();
	});

	test("a request speaks only in a lane that can write its sign", () => {
		// A card in the pool, a park or the history has no signature to give (`signOfLane` answers nothing
		// for those lanes), so the present it still carries is not an ask a reader may answer: the round's
		// `requested` and the seat's `OWED:` line count what can be signed, never what a record happens to
		// hold (#1332). A parked card's ask comes back with it, which is why this is the lane and not a
		// deletion.
		const card = written();
		const asked = stepOf(card, presentOf(card), CORE);
		expect(liveRequest(asked)?.by).toBe(CORE.label);
		for (const lane of ["backlog", "blocked", "done"] as const) {
			expect(liveRequest({ ...asked, lane })).toBeUndefined();
		}
	});

	test("the person's word is refused before anything was presented, naming the call that would", () => {
		expect(requestRefusal(written())).toBe(
			"#4 has nothing presented: `card` action `present` asks, and this word signs it.",
		);
	});

	test("a contract edit drops the presentation, so the next sign is told to present it again", () => {
		const card = written();
		const presented = stepOf(card, presentOf(card), CORE);
		const replanned = stepOf(
			presented,
			{ kind: "contract", artifact: provedFor(presented), goal: "a new promise" },
			CORE,
		);
		expect(requestRefusal(replanned)).toBe(
			"#4 has nothing presented: `card` action `present` asks, and this word signs it.",
		);
	});

	test("a release takes the present with it, and leaves the contract and its approval", () => {
		// The ask is the lane's, so the pool may not keep it (#1332). What travels is the contract and the
		// approval the pre-approval pattern needs — and nothing a pen could mistake for an unspent request.
		const card = written();
		const back = stepOf(stepOf(card, presentOf(card), CORE), { kind: "release" }, CORE);
		expect(back.lane).toBe("backlog");
		expect(back.contract?.request).toBeUndefined();
		expect(back.contract?.goal).toBe(card.contract?.goal);
		expect(back.planPath).toBe(card.planPath);
		// A card approved in plan keeps its signature on the way back, which is what a claim can act on.
		const signed = approved();
		expect(stepOf(signed, { kind: "release" }, CORE).contract?.approved).toBeDefined();
		// And a re-claim cannot advertise a spot-check for a run this execution never made: the request is
		// gone, so there is nothing for the lane to start speaking again.
		expect(stepOf(back, { kind: "claim", artifact: provedFor(back) }, OTHER).contract?.request).toBeUndefined();
	});

	test("a sign clears the presentation it withoutRequest, and a card without one is left alone", () => {
		const card = written();
		const presented = stepOf(card, presentOf(card), CORE);
		const asked = presented.contract as NonNullable<typeof presented.contract>;
		expect(asked.request).toBeDefined();
		expect(withoutRequest(asked).request).toBeUndefined();
		expect(withoutRequest(asked).goal).toBe(asked.goal);
	});
});

describe("the presentation", () => {
	test("is a write like any other: one revision and the writer's name", () => {
		const card = written();
		const presented = stepOf(card, { kind: "present", sign: "approve", artifact: provedFor(card) }, CORE);
		expect(presented.rev).toBe(card.rev + 1);
		expect(presented.by).toBe(CORE.label);
		expect(presented.lane).toBe(card.lane);
	});

	test("leaves the approval it is waiting for alone, because the ask is not the pen", () => {
		const card = written();
		expect(
			stepOf(card, { kind: "present", sign: "approve", artifact: provedFor(card) }, CORE).contract?.approved,
		).toBeUndefined();
	});
});
