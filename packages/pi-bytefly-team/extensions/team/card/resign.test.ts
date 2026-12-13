/**
 * The re-sign: one write that drops the spot-check a moved trunk outgrew.
 *
 * A sign covers a commit, not a branch, so a base that moves after a spot-check leaves a run nobody
 * can land. The repair used to be a lane bounce — `park` then `resume` — which said "my tree changed"
 * in the lane meant to say "waiting on a person" and deleted the review on the way out. These cases
 * pin the replacement: one call, one fact, and everything the run did not own left standing.
 */

import { describe, expect, test } from "bun:test";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import {
	accepted,
	applyOp,
	boardOf,
	CORE,
	doneOf,
	executing,
	finished,
	NOW,
	OTHER,
	refusal,
	reviewed,
	stepOf,
} from "../../../../../test/helpers/fixtures/board-rules.ts";
import { claimed, created } from "../../../../../test/helpers/fixtures/board-rules.ts";

/** The commit the superseded run covered: the one fact the note has to keep. */
const SHA = "1d3a8ce3";

/** A spot-checked card whose run named the commit it read: the shape a re-sign exists for. */
function checked(): Card {
	const card = reviewed();
	const record = card.review;
	const run = record?.verified;
	if (record === undefined || run === undefined) throw new Error("the fixture must carry a run");
	return { ...card, review: { ...record, verified: { ...run, sha: SHA } } };
}

/** The card a re-sign leaves, through the operation a tool call applies. */
function resigned(card: Card = checked(), actor = CORE): Card {
	return accepted(applyOp(card, { kind: "resign" }, actor, NOW, boardOf(card))).card;
}

describe("re-signing a spot-check the trunk outgrew", () => {
	test("drops the review and keeps the contract, its approval and the owner", () => {
		const card = checked();
		const signed = resigned(card);
		expect("review" in signed).toBe(false);
		expect(signed.contract).toEqual(card.contract);
		expect(signed.owner).toEqual(card.owner);
		expect(signed.paths).toEqual(card.paths);
		// The lane is derived from the approval this write left speaking, so the holder is back in
		// `execute` with nothing to present — which is what `present` then answers.
		expect(signed.lane).toBe("execute");
	});

	test("keeps what the dropped run covered in the history, naming its commit", () => {
		const signed = resigned();
		expect(signed.notes.at(-1)?.text).toBe(`re-signs: the spot-check at ${SHA.slice(0, 7)} is superseded`);
		expect(signed.notes.at(-1)?.by).toBe(CORE.label);
	});

	test("makes room for the new run: the same card presents again", () => {
		// The whole point of the verb. A review that still speaks refuses a second presentation, which
		// is why the bounce dropped it as a side effect; a re-sign drops it on purpose and says so.
		const card = checked();
		expect(refusal(applyOp(card, { kind: "present", sign: "review" }, CORE, NOW, boardOf(card)))).toContain(
			"already spot-checked",
		);
		const again = stepOf(resigned(card), { kind: "present", sign: "review", verified: card.review?.verified }, CORE);
		expect(again.contract?.request?.by).toBe(CORE.label);
	});

	test("leaves a park to resume: a blocked card is told the door that answers it", () => {
		const parked = stepOf(checked(), { kind: "move", lane: "blocked", why: "waiting on legal" }, CORE);
		expect(refusal(applyOp(parked, { kind: "resign" }, CORE, NOW, boardOf(parked)))).toContain("`advance` it first");
	});

	test("refuses a card this session does not hold", () => {
		expect(refusal(applyOp(checked(), { kind: "resign" }, OTHER, NOW, boardOf(checked())))).toContain(
			`is held by ${CORE.label}`,
		);
	});

	test("refuses a card with no spot-check to drop, naming the call that makes one", () => {
		const card = executing();
		expect(refusal(applyOp(card, { kind: "resign" }, CORE, NOW, boardOf(card)))).toContain("`present` it");
	});

	test("refuses the lanes a spot-check cannot be in", () => {
		const cases: Array<[Card, string]> = [
			[created(), "is in backlog"],
			[claimed(), "is in plan"],
			[finished(), "is done"],
		];
		for (const [card, said] of cases) {
			// The lane is the first fact a reader meets, and each one names what that lane owes instead:
			// a claim in the pool, an approval in `plan`, and nothing at all once it is done.
			expect(refusal(applyOp(card, { kind: "resign" }, CORE, NOW, boardOf(card)))).toContain(said);
		}
	});

	test("is one write, and a card that never had a run is offered no shortcut", () => {
		const card = checked();
		const signed = resigned(card);
		expect(signed.rev).toBe(card.rev + 1);
		// Nothing else moved: a re-sign is not a lane change, and it answers no park.
		expect(signed.log).toEqual(card.log);
		// And it leaves the `done` gate owed, which is the state `present` is asked in.
		expect(refusal(applyOp(signed, doneOf(signed), CORE, NOW, boardOf(signed)))).toContain("no spot-check recorded");
	});
});
