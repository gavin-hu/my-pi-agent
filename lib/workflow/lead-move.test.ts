/**
 * The lead's two moves: `plan → execute`, the lane its own approval opened, and `execute → done` for a
 * card whose holder the bus has lost.
 *
 * `#544`'s rule split out of `rules.test.ts`, which is at its bar: a card the lead does not hold is
 * still the holder's for `note`, `edit` and every other lane change, and this suite is the whole of
 * the allowance — two transitions, their gates unchanged, and the sentences for the rest.
 */

import { describe, expect, test } from "bun:test";
import { PERSON_SIGN } from "../board/sign.ts";
import { type BoardConfig, boardConfig } from "./config.ts";
import {
	accepted,
	applyOp,
	approved,
	boardOf,
	CORE,
	doneOf,
	executing,
	LEAD,
	NOW,
	OTHER,
	PERSON_BOARD,
	provedFor,
	ready,
	refusal,
	reviewed,
	written,
} from "../../test/helpers/fixtures/board-rules.ts";

describe("the lead's move", () => {
	/** The transition itself: an approved contract, a lead that does not hold the card. */
	test("opens `execute` on a card it does not hold, and leaves the owner alone", () => {
		const card = approved();
		const opened = accepted(
			applyOp(card, { kind: "move", lane: "execute", artifact: provedFor(card) }, LEAD, NOW, boardOf(card)),
		);
		expect(opened.card.lane).toBe("execute");
		expect(opened.card.owner).toEqual(card.owner);
	});

	test("is refused every other verb, with a sentence that names the door it does have", () => {
		const card = executing();
		// Re-planning somebody else's card is still theirs: the pen opens `execute` and parks, and
		// nothing else it does not hold.
		expect(refusal(applyOp(card, { kind: "move", lane: "plan" }, LEAD, NOW, boardOf(card)))).toBe(
			"#4 is held by billing-core. The seat opens `execute` by approving the contract; moving it stays the holder's.",
		);
		// A peer is not the pen, so it hears the older sentence and has no allowance at all.
		const opening = { kind: "move", lane: "execute", artifact: provedFor(approved()) } as const;
		expect(refusal(applyOp(approved(), opening, OTHER, NOW, boardOf(approved())))).toContain(
			"Only its owner can move it.",
		);
	});

	test("parks a card it does not hold, and the park records whose brake it was", () => {
		// #1133: the pen's stop. It takes no card and spends no slot — the holder keeps both — and the
		// record says who parked it, which is what makes the holder's own resume a refusal.
		const card = executing();
		const parked = { kind: "move", lane: "blocked", blocker: "decision", blockedBy: "the schema changed" } as const;
		const stopped = accepted(applyOp(card, parked, LEAD, NOW, boardOf(card))).card;
		expect(stopped).toMatchObject({ lane: "blocked", blocked: { kind: "decision", by: LEAD.label } });
		expect(stopped.owner).toEqual(card.owner);
		expect(refusal(applyOp(stopped, { kind: "move", lane: "plan" }, CORE, NOW, boardOf(stopped)))).toBe(
			`#4 was parked by ${LEAD.label}, and only that session or the person resumes it.`,
		);
	});

	/**
	 * The decision a parked card waits on: what the pen answers, and what it refuses to answer.
	 *
	 * The verb is a `move` by design — the lane, the limits and the crossing are the record's — so these
	 * cases are about the three things it adds: the required ruling, the block's kind, and the hand that
	 * may answer.
	 */
	test("answers a decision with the ruling recorded, in the lane the card resumes in", () => {
		// Parked out of `plan`, so the resume is `plan` — the lane the record's own gates let it walk.
		const started = approved();
		const stopped = accepted(
			applyOp(
				started,
				{ kind: "move", lane: "blocked", blocker: "decision", blockedBy: "the schema changed" },
				LEAD,
				NOW,
				boardOf(started),
			),
		).card;
		const answered = accepted(
			applyOp(stopped, { kind: "decide", lane: "plan", why: "keep the old schema" }, LEAD, NOW, boardOf(stopped)),
		);
		expect(answered.card.lane).toBe("plan");
		expect(answered.card.blocked).toBeUndefined();
		// The ruling is the record: a decision nobody wrote down is the silent unblock the brake stops.
		expect(answered.card.notes.at(-1)).toEqual({ by: LEAD.label, at: NOW, text: "decided: keep the old schema" });
	});

	test("is the pen's: a person's board refuses the lead, and a worker never answers", () => {
		const parked = (): ReturnType<typeof accepted>["card"] =>
			accepted(
				applyOp(
					executing(),
					{ kind: "move", lane: "blocked", blocker: "decision", blockedBy: "which schema?" },
					LEAD,
					NOW,
					boardOf(executing()),
				),
			).card;
		const card = parked();
		const op = { kind: "decide", lane: "execute", why: "the new one" } as const;
		expect(refusal(applyOp(card, op, LEAD, NOW, boardOf(card), PERSON_BOARD))).toContain("only the pen answers");
		// The holder is not asked first, which is where this differs from every other lane change.
		expect(refusal(applyOp(card, op, CORE, NOW, boardOf(card)))).toContain("only the pen answers");
	});

	test("refuses a card that is not parked, a block of another kind, and a ruling nobody wrote", () => {
		const card = executing();
		expect(refusal(applyOp(card, { kind: "decide", lane: "plan", why: "x" }, LEAD, NOW, boardOf(card)))).toContain(
			"`decide` answers a card parked in `blocked`",
		);
		const contract = accepted(
			applyOp(
				card,
				{ kind: "move", lane: "blocked", blocker: "contract", blockedBy: "scope changed" },
				LEAD,
				NOW,
				boardOf(card),
			),
		).card;
		expect(
			refusal(applyOp(contract, { kind: "decide", lane: "plan", why: "x" }, LEAD, NOW, boardOf(contract))),
		).toContain("blocked on contract, not on a decision");
		const parked = accepted(
			applyOp(
				card,
				{ kind: "move", lane: "blocked", blocker: "decision", blockedBy: "why?" },
				LEAD,
				NOW,
				boardOf(card),
			),
		).card;
		expect(
			refusal(applyOp(parked, { kind: "decide", lane: "plan", why: "   " }, LEAD, NOW, boardOf(parked))),
		).toContain("`decide` needs a reason");
	});

	/**
	 * One session id, two names: the card recorded `billing-core` when it was claimed, and the bus now
	 * shows that id as `renamed-core`. The sentence a `done` is refused with is where a reader decides
	 * whether a holder is alive, so it prints the bus's name — and nothing stored is rewritten, so the
	 * record keeps the label it captured.
	 */
	test("names the holder by the label the bus shows for that id, not the one the record kept", () => {
		const card = executing();
		const replan = { kind: "move", lane: "plan", ownerLabel: "renamed-core" } as const;
		expect(refusal(applyOp(card, replan, LEAD, NOW, boardOf(card)))).toBe(
			"#4 is held by renamed-core. The seat opens `execute` by approving the contract; moving it stays the holder's.",
		);
		expect(card.owner).toEqual({ id: "s-core", label: "billing-core" });
	});

	test("falls back to the record's label, and to the id when the record has none", () => {
		const card = executing();
		const replan = { kind: "move", lane: "plan" } as const;
		// No name from the bus: the record's own label, as it was before this card.
		expect(refusal(applyOp(card, replan, LEAD, NOW, boardOf(card)))).toContain("is held by billing-core.");
		// A record whose label is empty still names the holder: the id, never a phrase.
		const unlabelled: typeof card = { ...card, owner: { id: "s-core", label: "" } };
		expect(refusal(applyOp(unlabelled, replan, LEAD, NOW, boardOf(unlabelled)))).toContain("is held by s-core.");
	});

	test("the seat opens `execute`, though its label is not the lead's", () => {
		// #825, the other door of the same defect: `mayMove` compared the label in its power check
		// *and* in the sentence it chose, so a session holding the seat read `plan → execute` as
		// somebody else's card. The case above is the control: the same actor without the seat hears
		// "Only its owner can move it." and is not let through.
		const card = approved();
		const seat = { ...OTHER, seat: "held" as const };
		const opened = accepted(
			applyOp(card, { kind: "move", lane: "execute", artifact: provedFor(card) }, seat, NOW, boardOf(card)),
		);
		expect(opened.card.lane).toBe("execute");
		expect(opened.card.owner).toEqual(card.owner);
	});

	test("closes a signed card whose holder the bus has lost, and only then", () => {
		// #657: the holder's session ended while the card was signed and landed, so the holder could not
		// close it and the lead could not sign it. The close is bookkeeping — the review is the
		// signature — so the lead may make it, and only when the bus says the holder is gone.
		const card = reviewed();
		const owner = card.owner;
		if (owner === undefined) throw new Error("the fixture card has no owner");
		for (const state of ["gone", "absent"] as const) {
			const closed = accepted(applyOp(card, { ...doneOf(card), holder: { owner, state } }, LEAD, NOW, boardOf(card)));
			expect(closed.card.lane, state).toBe("done");
			expect(closed.card.review?.by, state).toBe(PERSON_SIGN);
		}
		// Quiet is not gone: a long turn reads the same, and that holder can still close its own card.
		for (const state of ["quiet", "live"] as const) {
			expect(
				refusal(applyOp(card, { ...doneOf(card), holder: { owner, state } }, LEAD, NOW, boardOf(card))),
				state,
			).toContain("moving it stays the holder's");
		}
		// No fact is "cannot tell" — a bus that did not answer, and a fact about somebody else.
		expect(refusal(applyOp(card, doneOf(card), LEAD, NOW, boardOf(card)))).toContain("stays the holder's");
		const stale = { owner: { label: OTHER.label, id: "s-other" }, state: "gone" as const };
		expect(refusal(applyOp(card, { ...doneOf(card), holder: stale }, LEAD, NOW, boardOf(card)))).toContain(
			"stays the holder's",
		);
		// The holder's own close never needed the fact, and still does not.
		expect(accepted(applyOp(card, doneOf(card), CORE, NOW, boardOf(card))).card.lane).toBe("done");
	});

	test("still answers the gates: no approval, and no room, refuse the lead like anybody", () => {
		const unapproved = written();
		const opening = { kind: "move", lane: "execute", artifact: provedFor(unapproved) } as const;
		expect(refusal(applyOp(unapproved, opening, LEAD, NOW, boardOf(unapproved)))).toContain("not approved yet");
		// One card in `execute` and a limit of one: the lead's move is the second card.
		const narrow: BoardConfig = boardConfig({ wip: { perOwner: 1, plan: 3, execute: 1 }, authority: "lead" });
		const holding = executing(ready("8", CORE));
		const waiting = approved();
		const move = { kind: "move", lane: "execute", artifact: provedFor(waiting) } as const;
		expect(refusal(applyOp(waiting, move, LEAD, NOW, boardOf(holding, waiting), narrow))).toContain(
			"cannot enter execute",
		);
	});
});

describe("a person's brake", () => {
	/** A card a human took off the round: the park's own record says who, and that it was a person. */
	function heldCard(): ReturnType<typeof accepted>["card"] {
		const card = approved();
		return accepted(
			applyOp(
				card,
				{ kind: "move", lane: "blocked", blocker: "decision", blockedBy: "waiting on legal" },
				{ id: "person:you", label: "you" },
				NOW,
				boardOf(card),
			),
		).card;
	}

	test("records that a person parked it, which is what no label could say", () => {
		expect(heldCard().blocked).toEqual({ kind: "decision", note: "waiting on legal", by: "you", byPerson: true });
		// A session's park of the same card carries no such word: the pen may lift its own.
		const card = approved();
		const parked = accepted(
			applyOp(card, { kind: "move", lane: "blocked", blocker: "decision", blockedBy: "x" }, LEAD, NOW, boardOf(card)),
		).card;
		expect(parked.blocked?.byPerson).toBeUndefined();
	});

	test("no session lifts it — not the holder, and not the pen", () => {
		const card = heldCard();
		// The holder is refused even though every other park of its own card is its to resume.
		expect(refusal(applyOp(card, { kind: "move", lane: "plan" }, CORE, NOW, boardOf(card)))).toContain(
			"parked by a person, and only a person lifts that",
		);
		// And the pen is not the person: autonomy decides around a human decision, never through it.
		expect(refusal(applyOp(card, { kind: "move", lane: "plan" }, LEAD, NOW, boardOf(card)))).toContain(
			"parked by a person",
		);
		expect(refusal(applyOp(card, { kind: "decide", lane: "plan", why: "x" }, LEAD, NOW, boardOf(card)))).toContain(
			"parked by a person",
		);
	});

	test("the pen lifts the park it made, which is the way out of a stop", () => {
		const card = approved();
		const parked = accepted(
			applyOp(card, { kind: "move", lane: "blocked", blocker: "decision", blockedBy: "x" }, LEAD, NOW, boardOf(card)),
		).card;
		expect(accepted(applyOp(parked, { kind: "move", lane: "plan" }, LEAD, NOW, boardOf(parked))).card.lane).toBe(
			"plan",
		);
	});
});
