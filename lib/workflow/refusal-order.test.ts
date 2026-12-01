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
	approved,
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
} from "../../test/helpers/fixtures/board-rules.ts";
import { MAX_NOTE } from "../board/card.ts";
import { MAX_CONTRACT } from "../board/contract.ts";
import { MAX_BLOCKED } from "../board/lanes.ts";
import { reviewGate } from "./lead.ts";

describe("a review's note", () => {
	const card = executing();

	test("is asked before the run, so a note the card cannot keep refuses", () => {
		expect(reviewGate(card, PERSON, LEAD.label, NOW, undefined, "x".repeat(MAX_NOTE + 2))).toEqual({
			error: `note is ${MAX_NOTE + 2} characters; the limit is ${MAX_NOTE} — trim 2.`,
		});
	});

	test("is not the first word: the gate's own refusal still answers before it", () => {
		const planned = approved();
		expect(reviewGate(planned, PERSON, LEAD.label, NOW, undefined, "x".repeat(MAX_NOTE + 2))).toEqual({
			error: "#4 is in plan; finished work is spot-checked in execute.",
		});
	});

	test("leaves a sign the card can take alone, as an absent one does", () => {
		expect(reviewGate(card, PERSON, LEAD.label, NOW, undefined, "the check is green")).toEqual({});
		expect(reviewGate(card, PERSON, LEAD.label, NOW)).toEqual({});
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
				applyOp(
					card,
					{ kind: "move", lane: "blocked", blocker: "decision", blockedBy: "x".repeat(MAX_BLOCKED + 3) },
					CORE,
					NOW,
					boardOf(card),
				),
			),
		).toBe(`blockedBy is ${MAX_BLOCKED + 3} characters; the limit is ${MAX_BLOCKED} — trim 3.`);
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
		).toContain("is presented by its holder or the lead");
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
