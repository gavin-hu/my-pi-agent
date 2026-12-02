/**
 * A presentation: who may ask for a sign, what the ask records, and when it stops speaking.
 *
 * The cases are the request's own — the card's contract carries it, the run and the account ride the
 * same write, and the two refusals a person's sign reads are this module's. What a sign *is* stays
 * `signs.test.ts`'s, and the sentences a refusal is written with are `lead.test.ts`'s.
 */

import { answered, liveRequest, requestRefusal, signOfLane } from "./signs.ts";
import { describe, expect, test } from "bun:test";
import { type Card } from "../board/card.ts";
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
} from "../../test/helpers/fixtures/board-rules.ts";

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
		const card = approved();
		expect(refusal(applyOp(card, presentOf(card), LEAD, NOW, boardOf(card)))).toBe(
			"#4's contract is already approved.",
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
	test("a fresh presentation speaks, and a stale one does not", () => {
		const card = written();
		const presented = stepOf(card, presentOf(card), CORE);
		expect(liveRequest(presented)?.by).toBe(CORE.label);
		// One write after the presentation is the card outgrowing it: `signStale` is the compare, so a
		// case proves it with a clock rather than a second rule. The write is the kind, a state write
		// because it chooses the CHANGELOG section `land` writes (card #1078).
		const moved = applyOp(presented, { kind: "edit", type: "bug" }, CORE, NOW + 1, boardOf(presented));
		expect(moved.ok).toBe(true);
		expect(liveRequest(moved.ok ? moved.card : card)).toBeUndefined();
	});

	test("the person's word is refused before anything was presented, naming the call that would", () => {
		expect(requestRefusal(written())).toBe(
			"#4 has nothing presented: `board` action `approve` presents it, and this word signs it.",
		);
	});

	test("a sign that arrives after the card moved names the presenter and the call that re-presents it", () => {
		const card = written();
		const presented = stepOf(card, presentOf(card), CORE);
		const moved = applyOp(presented, { kind: "edit", type: "bug" }, CORE, NOW + 1, boardOf(presented));
		const stale = moved.ok ? moved.card : presented;
		expect(requestRefusal(stale)).toBe(
			`#4 changed since ${CORE.label} presented it — \`board\` action \`approve\` presents it again.`,
		);
	});

	test("a sign clears the presentation it answered, and a card without one is left alone", () => {
		const card = written();
		const presented = stepOf(card, presentOf(card), CORE);
		const asked = presented.contract as NonNullable<typeof presented.contract>;
		expect(asked.request).toBeDefined();
		expect(answered(asked).request).toBeUndefined();
		expect(answered(asked).goal).toBe(asked.goal);
	});
});

describe("the presentation", () => {
	test("is a write like any other: one revision, the writer's name, and the moment a sign speaks for", () => {
		const card = written();
		const presented = stepOf(card, { kind: "present", sign: "approve", artifact: provedFor(card) }, CORE);
		expect(presented.rev).toBe(card.rev + 1);
		expect(presented.by).toBe(CORE.label);
		expect(presented.stateAt).toBe(NOW);
		expect(presented.lane).toBe(card.lane);
	});

	test("leaves the approval it is waiting for alone, because the ask is not the pen", () => {
		const card = written();
		expect(
			stepOf(card, { kind: "present", sign: "approve", artifact: provedFor(card) }, CORE).contract?.approved,
		).toBeUndefined();
	});
});
