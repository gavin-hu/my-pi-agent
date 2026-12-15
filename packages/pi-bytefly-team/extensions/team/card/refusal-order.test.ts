/**
 * A refusal answers before the work it would waste.
 *
 * A sign and a contract each ask something cheap before something expensive: a review's note
 * before the command its contract names runs, a contract's four lines before its plan is proved.
 * The order *is* the capability — a refusal that arrives afterwards has already spent the run or
 * the read — so every case here asserts the work was never asked for, never that it was quick.
 *
 * The other door is `extensions/board/gate-before-run.test.ts`, which drives a real session and
 * counts processes; this suite is the state machine's half, where the proof is a thunk a case can
 * count instead. Split from `rules.test.ts` because that suite is at its named height and this is
 * one capability rather than one more lifecycle case.
 */

import { describe, expect, test } from "bun:test";
import {
	applyOp,
	boardOf,
	claimed,
	CORE,
	created,
	executing,
	LEAD,
	PERSON,
	NOW,
	OTHER,
	proved,
	refusal,
	written,
} from "../../../../../test/helpers/fixtures/board-rules.ts";
import { MAX_NOTE } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { MAX_CONTRACT } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { MAX_WAITING } from "@gavin-hu/pi-bytefly/lib/record/board/lane.ts";
import { reviewGate } from "./lead.ts";

describe("a review's note", () => {
	const card = executing();

	test("is asked before the run, so a note the card cannot keep refuses", () => {
		expect(reviewGate(card, PERSON, undefined, "x".repeat(MAX_NOTE + 2))).toEqual({
			error: `note is ${MAX_NOTE + 2} characters; the limit is ${MAX_NOTE} — trim 2.`,
		});
	});

	test("is not the first word: the gate's own refusal still answers before it", () => {
		const planned = written();
		expect(reviewGate(planned, PERSON, undefined, "x".repeat(MAX_NOTE + 2))).toEqual({
			error: "#4 is in plan; finished work is spot-checked in execute.",
		});
	});

	test("leaves a sign the card can take alone, and answers which office may make it", () => {
		expect(reviewGate(card, PERSON, undefined, "the check is green")).toEqual({ authority: "person" });
		expect(reviewGate(card, PERSON)).toEqual({ authority: "person" });
	});
});

describe("the reviewer office", () => {
	const card = executing();

	test("answers for a non-holder session with an id, apart from the seat or the keyboard", () => {
		expect(reviewGate(card, OTHER)).toEqual({ authority: "reviewer" });
		// The seat still spends the pen's own office on a lead board, and the keyboard stays the person's.
		expect(reviewGate(card, LEAD, undefined, undefined, undefined, "lead")).toEqual({ authority: "lead" });
		// A contract's authority governs the pen, never vetoing the independent reviewer office.
		const personal: typeof card = {
			...card,
			contract: { goal: "g", acceptance: "a", scopeOut: "s", verify: "bun run check", authority: "person" },
		};
		expect(reviewGate(personal, OTHER, undefined, undefined, undefined, "lead")).toEqual({ authority: "reviewer" });
	});

	test("refuses the holder, a label-only actor, and a reviewer's waiver attempt", () => {
		expect(reviewGate(card, CORE)).toMatchObject({ error: expect.stringContaining("does not hold it") });
		expect(reviewGate(card, { label: "no-id" })).toMatchObject({ error: expect.stringContaining("the pen is") });
		const waiving: typeof card = {
			...card,
			contract: {
				goal: "g",
				acceptance: "a",
				scopeOut: "s",
				verify: "bun run check",
				waiver: "lead",
				request: { by: CORE.label, at: NOW },
			},
		};
		const waived = reviewGate(waiving, OTHER, "the merge is the proof", undefined, undefined, "lead", "lead");
		expect(waived).toMatchObject({ error: expect.stringContaining("the pen is the seat's") });
	});
});

describe("a contract's lines", () => {
	test("are refused before the plan is proved", () => {
		const card = claimed();
		// The proof is the stat a door hands in as a thunk, so counting its calls is what says the
		// refusal arrived without one: a line the card cannot keep costs no read.
		let asked = 0;
		const artifact = () => {
			asked++;
			return proved();
		};
		expect(
			refusal(
				applyOp(card, { kind: "contract", artifact, goal: "x".repeat(MAX_CONTRACT + 1) }, CORE, NOW, boardOf(card)),
			),
		).toBe(`goal is ${MAX_CONTRACT + 1} characters; the limit is ${MAX_CONTRACT} — trim 1.`);
		expect(asked).toBe(0);
	});
});

describe("a block's sentence", () => {
	test("names how far over the cap it is, so the retry is one edit", () => {
		const card = executing();
		expect(
			refusal(
				applyOp(card, { kind: "move", lane: "blocked", why: "x".repeat(MAX_WAITING + 3) }, CORE, NOW, boardOf(card)),
			),
		).toBe(`why is ${MAX_WAITING + 3} characters; the limit is ${MAX_WAITING} — trim 3.`);
	});
});

describe("a presentation's gate", () => {
	/** The stat a door hands in as a thunk, so a case can count whether the plan was ever read. */
	function counting() {
		let asked = 0;
		return {
			asked: () => asked,
			artifact: () => {
				asked += 1;
				return proved();
			},
		};
	}

	test("asks who is asking before it reads anything, so a stranger costs no stat", () => {
		const card = written();
		const proof = counting();
		expect(
			refusal(
				applyOp(
					card,
					{ kind: "present", sign: "approve", artifact: proof.artifact, text: "x".repeat(MAX_NOTE + 2) },
					OTHER,
					NOW,
					boardOf(card),
				),
			),
		).toContain("is presented by its holder or the seat");
		expect(proof.asked()).toBe(0);
	});

	test("refuses a lane that owes no sign before the account is read", () => {
		const card = created();
		expect(
			refusal(
				applyOp(card, { kind: "present", sign: "review", text: "x".repeat(MAX_NOTE + 2) }, CORE, NOW, boardOf(card)),
			),
		).toBe("#4 is in backlog; finished work is spot-checked in execute.");
	});

	test("asks for the contract before it proves the plan, because a card without one has no plan to lose", () => {
		const card = claimed();
		const proof = counting();
		expect(
			refusal(applyOp(card, { kind: "present", sign: "approve", artifact: proof.artifact }, CORE, NOW, boardOf(card))),
		).toContain("has no contract to present yet");
		expect(proof.asked()).toBe(0);
	});
});
