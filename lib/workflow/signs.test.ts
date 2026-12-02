/**
 * The two signatures: who satisfies them, and what the session that does not is told.
 *
 * A card's gates are the board's one human judgement, so this answers the two actors the rule
 * accepts — the person at the keyboard, and a session spending a granted pen — and the holder it
 * refuses. The sentences a refusal is written with are `lead.test.ts`'s.
 */

import { describe, expect, test } from "bun:test";
import { type Card, MAX_NOTE } from "../board/card.ts";
import { PERSON_LABEL, PERSON_SIGN } from "../board/sign.ts";
import {
	accepted,
	applyOp,
	approved,
	approveOf,
	boardOf,
	CORE,
	DROPPED,
	doneOf,
	executing,
	finished,
	grantTo,
	LEAD,
	NOW,
	OTHER,
	PERSON,
	PERSON_BOARD,
	presentedApproval,
	presentedReview,
	provedFor,
	refusal,
	reviewed,
	stepOf,
	VERIFY,
	verifying,
	written,
} from "../../test/helpers/fixtures/board-rules.ts";

describe("a spot-check of a card whose contract names a command", () => {
	/** The run a case records: the contract's own command, unless the case is about another. */
	const run = (cmd = VERIFY, exit = 0) => ({ cmd, exit, at: NOW, sha: "1d3a8ce3" });

	test("records the run the signer's call made, and the card closes on it", () => {
		const card = verifying();
		const signed = stepOf(
			presentedReview(card, { ...run(), behind: { base: "origin/main", sha: "20fdf9c7" } }),
			{ kind: "review" },
			PERSON,
		);
		// The base rides the run rather than a second field, so a sign keeps the landing's warning.
		expect(signed.review?.verified).toEqual({ ...run(), behind: { base: "origin/main", sha: "20fdf9c7" } });
		// The run is what `done` reads, so the ordinary path stays open.
		expect(accepted(applyOp(signed, doneOf(signed), CORE, NOW, boardOf(signed))).card.lane).toBe("done");
	});

	test("refuses a sign with no run, because the contract asked for one", () => {
		const card = verifying();
		expect(
			refusal(applyOp(presentedReview(card, undefined), { kind: "review" }, PERSON, NOW, boardOf(card))),
		).toContain("carries no result");
	});

	test("refuses a run for a command the contract does not name", () => {
		const card = verifying();
		expect(
			refusal(applyOp(presentedReview(card, run("bun test")), { kind: "review" }, PERSON, NOW, boardOf(card))),
		).toContain(`contract names \`${VERIFY}\`, not \`bun test\``);
	});

	test("refuses a run that did not pass", () => {
		const card = verifying();
		// The check doing its job is not a signature: a red command leaves the card unreviewed.
		expect(
			refusal(applyOp(presentedReview(card, run(VERIFY, 1)), { kind: "review" }, PERSON, NOW, boardOf(card))),
		).toContain(`\`${VERIFY}\` exited 1`);
	});

	test("refuses an override on a card it could still spot-check, because an instruction is not a run", () => {
		// A close by instruction signs a card that is already done: a card in `execute` has a gate to
		// pass, and the instruction that waives it is typed at the keyboard rather than presented.
		const card = verifying();
		expect(
			refusal(applyOp(card, { kind: "review", override: "closed on my instruction" }, PERSON, NOW, boardOf(card))),
		).toContain("an override signs a card that is already done");
	});
});

describe("the run a done move reads", () => {
	test("passes over the announcement the sign owes, which is the sign's own write", () => {
		// #398's announcement lands after the review and bumps `updatedAt` past `review.at`: reading
		// the card's own clock alone would refuse the golden path.
		const signed = stepOf(presentedReview(verifying(), { cmd: VERIFY, exit: 0, at: NOW }), { kind: "review" }, PERSON);
		const announced = accepted(
			applyOp(signed, { kind: "announced", notice: "review" }, PERSON, NOW + 1, boardOf(signed)),
		).card;
		expect(announced.updatedAt).toBeGreaterThan(signed.review?.at ?? 0);
		expect(accepted(applyOp(announced, doneOf(announced), CORE, NOW + 2, boardOf(announced))).card.lane).toBe("done");
	});

	test("refuses a card whose state moved after the spot-check", () => {
		const signed = stepOf(presentedReview(verifying(), { cmd: VERIFY, exit: 0, at: NOW }), { kind: "review" }, PERSON);
		// The kind is a state write: it chooses the CHANGELOG section `land` writes, so an edit to it
		// outgrows the run as a lane move does (card #1078 keeps only the card-shaped four safe).
		const edited = accepted(applyOp(signed, { kind: "edit", type: "bug" }, CORE, NOW + 1, boardOf(signed))).card;
		expect(refusal(applyOp(edited, doneOf(edited), CORE, NOW + 2, boardOf(edited)))).toContain(
			"was written after its spot-check",
		);
	});

	test("refuses a state write added after the announcement too, which is a later write again", () => {
		const signed = stepOf(presentedReview(verifying(), { cmd: VERIFY, exit: 0, at: NOW }), { kind: "review" }, PERSON);
		const announced = accepted(
			applyOp(signed, { kind: "announced", notice: "review" }, PERSON, NOW + 1, boardOf(signed)),
		).card;
		const edited = accepted(applyOp(announced, { kind: "edit", type: "bug" }, CORE, NOW + 2, boardOf(announced))).card;
		expect(refusal(applyOp(edited, doneOf(edited), CORE, NOW + 3, boardOf(edited)))).toContain(
			"was written after its spot-check",
		);
	});

	test("keeps the sign a landing note cannot outgrow, so the note may be filed before the close", () => {
		// The flow #644 refused: the lead asks for the merge on the record, the note moves
		// `updatedAt`, and `done` must still open — a note is a message about the card, not a
		// change to what was checked.
		const signed = stepOf(presentedReview(verifying(), { cmd: VERIFY, exit: 0, at: NOW }), { kind: "review" }, PERSON);
		const announced = accepted(
			applyOp(signed, { kind: "announced", notice: "review" }, PERSON, NOW + 1, boardOf(signed)),
		).card;
		const noted = accepted(
			applyOp(announced, { kind: "note", text: "Landed: merge 11e73df7" }, CORE, NOW + 2, boardOf(announced)),
		).card;
		// The note is on the record and the sign still speaks for the card.
		expect(noted.notes.at(-1)?.text).toContain("Landed");
		expect(noted.updatedAt).toBeGreaterThan(noted.review?.at ?? 0);
		expect(accepted(applyOp(noted, doneOf(noted), CORE, NOW + 3, boardOf(noted))).card.lane).toBe("done");
	});
});

describe("approve", () => {
	test("records who approved the contract, when, and that the pen was the keyboard's", () => {
		const card = approved();
		expect(card.lane).toBe("plan");
		expect(card.contract?.approved).toEqual({ by: PERSON_SIGN, at: NOW, person: true });
	});

	test("refuses the session that holds the card", () => {
		const card = written();
		expect(refusal(applyOp(card, approveOf(card), CORE, NOW, boardOf(card)))).toBe(
			"#4 is held by billing-core. Its contract is signed by somebody who does not hold it.",
		);
		const own = written(DROPPED);
		expect(refusal(applyOp(own, approveOf(own), DROPPED, NOW, boardOf(own)))).toBe(
			"#4 is held by billing-lead. Its contract is signed by somebody who does not hold it.",
		);
		const lent = grantTo(own, DROPPED, "approve");
		expect(refusal(applyOp(lent, approveOf(lent), DROPPED, NOW, boardOf(lent)))).toBe(
			"#4 is held by billing-lead. Release the card before signing it: the pen is not also the holder's.",
		);
	});

	test("a seat signs on an unattended board, and is told the setting on a person's", () => {
		// The `board.authority` setting is the whole difference, and it is the same word the sign
		// records: `lead` is the board that runs unattended, `person` the one that waits for a keyboard.
		const card = written();
		expect(refusal(applyOp(card, approveOf(card), LEAD, NOW, boardOf(card), PERSON_BOARD))).toContain(
			"board.authority",
		);
		const signed = stepOf(presentedApproval(card), approveOf(card), LEAD);
		expect(signed.contract?.approved?.by).toBe(LEAD.label);
	});

	test("refuses a peer, and the person signs as `the person`, never the pronoun", () => {
		const card = written();
		expect(refusal(applyOp(card, approveOf(card), OTHER, NOW, boardOf(card)))).toContain("the pen is the person's");
		const personal = stepOf(presentedApproval(card), approveOf(card), PERSON);
		expect(personal.contract?.approved).toEqual({ by: PERSON_SIGN, at: NOW, person: true });
		expect(personal.contract?.approved?.by).not.toBe(PERSON_LABEL);
	});

	test("refuses a plan it was not shown, and one proved for a file the card does not name", () => {
		const card = written();
		// The doors prove the plan they hand in; a caller that skips that hands in nothing, and an
		// approval written on it would cover a file nobody looked at.
		expect(refusal(applyOp(presentedApproval(card), { kind: "approve" }, PERSON, NOW, boardOf(card)))).toBe(
			"#4's plan was not checked; record it with `contract`.",
		);
		// A fact proved for one path cannot open a card whose record names another, so a plan
		// re-recorded between the read and the sign is a card to read again.
		const other = { kind: "approve" as const, artifact: { record: "plans/other.md", recorded: "plans/other.md" } };
		expect(refusal(applyOp(presentedApproval(card), other, PERSON, NOW, boardOf(card)))).toBe(
			"#4's plan changed while it was being read; record it with `contract`.",
		);
	});

	test("refuses a lane other than plan", () => {
		const card = executing();
		expect(refusal(applyOp(card, approveOf(card), PERSON, NOW, boardOf(card)))).toBe(
			"#4 is in execute; a contract is approved in plan.",
		);
	});

	test("the person again is a no-op, and a session wearing the word has no pen", () => {
		const card = approved();
		expect(accepted(applyOp(card, approveOf(card), PERSON, NOW, boardOf(card))).changed).toBe(false);
		const next = stepOf(card, approveOf(card), PERSON);
		expect(next.contract?.approved).toEqual({ by: PERSON_SIGN, at: NOW, person: true });
		expect(accepted(applyOp(next, approveOf(next), PERSON, NOW, boardOf(next))).changed).toBe(false);
		// A session wearing the person's word has no pen at all: the gate names the two ways a hand
		// gets one, and asking is the first.
		const named = { id: "s-named", label: PERSON_SIGN };
		expect(refusal(applyOp(next, approveOf(next), named, NOW, boardOf(next)))).toContain("the pen is the person's");
	});

	test("records the note the signer wrote, in the same write", () => {
		// A signer is exactly the session `note` refuses on a held card, so the sign is the door a
		// caveat comes through: one line, its newline folded like any other note's.
		const drafted = written();
		const card = stepOf(
			presentedApproval(drafted),
			{ ...approveOf(drafted), text: "The acceptance is thin,\nthe plan is sound." },
			PERSON,
		);
		expect(card.contract?.approved).toEqual({ by: PERSON_SIGN, at: NOW, person: true });
		expect(card.notes.at(-1)).toEqual({
			by: PERSON.label,
			at: NOW,
			text: "The acceptance is thin, the plan is sound.",
		});
	});

	test("refuses a note it cannot record, and signs nothing", () => {
		const blank = presentedApproval(written());
		expect(refusal(applyOp(blank, { ...approveOf(blank), text: "   " }, PERSON, NOW, boardOf(blank)))).toBe(
			"note is required.",
		);
		const long = presentedApproval(written());
		expect(
			refusal(applyOp(long, { ...approveOf(long), text: "x".repeat(MAX_NOTE + 1) }, PERSON, NOW, boardOf(long))),
		).toBe(`note is ${MAX_NOTE + 1} characters; the limit is ${MAX_NOTE} — trim 1.`);
		// The gate's sentence is the one worth reading first, so it answers before the note does.
		const moving = executing();
		expect(refusal(applyOp(moving, { ...approveOf(moving), text: "" }, PERSON, NOW, boardOf(moving)))).toBe(
			"#4 is in execute; a contract is approved in plan.",
		);
	});

	test("a second sign by the person keeps the first stamp, and still records its note", () => {
		const first = approved();
		const card = stepOf(first, { ...approveOf(first), text: "one more look" }, PERSON);
		expect(card.contract?.approved).toEqual(first.contract?.approved);
		expect(card.notes.at(-1)?.text).toBe("one more look");
	});
});

describe("review", () => {
	const RUN = { cmd: VERIFY, exit: 0, at: NOW };

	test("records the spot-check, by the person rather than the holder", () => {
		expect(reviewed().review).toMatchObject({ by: PERSON_SIGN, at: NOW });
	});

	test("the person spot-checks as `the person`, and nobody reads it back as a pronoun", () => {
		const started = executing();
		const card = stepOf(presentedReview(started, RUN), { kind: "review" }, PERSON);
		expect(card.review).toMatchObject({ by: PERSON_SIGN, at: NOW, person: true });
		expect(accepted(applyOp(card, { kind: "review" }, PERSON, NOW, boardOf(card))).changed).toBe(false);
	});

	test("refuses the holder, a peer, and a lane other than execute", () => {
		const card = executing();
		const held = refusal(applyOp(card, { kind: "review" }, CORE, NOW, boardOf(card)));
		expect(held).toContain("spot-checked by somebody who does not hold it");
		expect(refusal(applyOp(card, { kind: "review" }, OTHER, NOW, boardOf(card)))).toContain("the pen is the person's");
		const own = approved(DROPPED);
		const running = stepOf(own, { kind: "move", lane: "execute", artifact: provedFor(own) }, DROPPED);
		expect(refusal(applyOp(running, { kind: "review" }, DROPPED, NOW, boardOf(running)))).toBe(
			"#4 is held by billing-lead. A card is spot-checked by somebody who does not hold it.",
		);
		const lent = grantTo(running, DROPPED, "review");
		expect(refusal(applyOp(lent, { kind: "review" }, DROPPED, NOW, boardOf(lent)))).toBe(
			"#4 is held by billing-lead. Release the card before spot-checking it: the pen is not also the holder's.",
		);
		const plan = approved();
		expect(refusal(applyOp(plan, { kind: "review" }, PERSON, NOW, boardOf(plan)))).toBe(
			"#4 is in plan; finished work is spot-checked in execute.",
		);
	});

	test("the same reviewer again is a no-op", () => {
		const card = reviewed();
		expect(accepted(applyOp(card, { kind: "review" }, PERSON, NOW, boardOf(card))).changed).toBe(false);
	});

	test("records the note the spot-checker wrote", () => {
		const started = executing();
		const card = stepOf(
			presentedReview(started, RUN),
			{ kind: "review", text: "Ships; the docs line is still wrong." },
			PERSON,
		);
		expect(card.review).toMatchObject({ by: PERSON_SIGN, at: NOW });
		expect(card.notes.at(-1)).toEqual({ by: PERSON.label, at: NOW, text: "Ships; the docs line is still wrong." });
	});
});

describe("a spot-check made by instruction", () => {
	/** A finished card with no sign on it: the record a close outside the gate leaves behind. */
	function closedByHand(): Card {
		return { ...finished(), review: undefined };
	}

	test("signs a finished card nobody signed, and keeps the line saying why", () => {
		const card = stepOf(closedByHand(), { kind: "review", override: "Closed on my instruction for 0.22.0." }, PERSON);
		expect(card.review).toEqual({
			by: PERSON_SIGN,
			at: NOW,
			person: true,
			byInstruction: "Closed on my instruction for 0.22.0.",
		});
	});

	test("refuses an override with no reason, and one on a card that is not finished", () => {
		const card = closedByHand();
		expect(refusal(applyOp(card, { kind: "review", override: "   " }, PERSON, NOW, boardOf(card)))).toBe(
			"override needs the one line saying why.",
		);
		const running = executing();
		expect(
			refusal(applyOp(running, { kind: "review", override: "shipped anyway" }, PERSON, NOW, boardOf(running))),
		).toBe("#4 is in execute; an override signs a card that is already done.");
	});

	test("keeps the holder out, and never rewrites a sign already there", () => {
		const card = closedByHand();
		expect(
			refusal(applyOp(card, { kind: "review", override: "closed on my instruction" }, CORE, NOW, boardOf(card))),
		).toContain("spot-checked by somebody who does not hold it");
		// Every card that finished through the gate carries a spot-check, so an override on one is
		// a second signature rather than a record of the close that happened.
		const gated = finished();
		expect(
			refusal(applyOp(gated, { kind: "review", override: "closed on my instruction" }, PERSON, NOW, boardOf(gated))),
		).toBe("#4 is already spot-checked by the person; an override signs a card that has no sign.");
	});

	test("the same signer saying it again writes nothing, and a note still lands", () => {
		const reason = "closed on my instruction";
		const closed = stepOf(closedByHand(), { kind: "review", override: reason }, PERSON);
		expect(accepted(applyOp(closed, { kind: "review", override: reason }, PERSON, NOW, boardOf(closed))).changed).toBe(
			false,
		);
		const noted = stepOf(closed, { kind: "review", override: reason, text: "for the record" }, PERSON);
		expect(noted.review).toEqual(closed.review);
		expect(noted.notes.at(-1)?.text).toBe("for the record");
	});
});

describe("the message a sign owes", () => {
	/** The card with its approval's `told` taken back off, as a send that never landed leaves it. */
	const untold = (card: Card): Card => {
		if (card.contract?.approved === undefined) return card;
		const { told: _told, ...rest } = card.contract.approved;
		return { ...card, contract: { ...card.contract, approved: rest } };
	};
	/** One operation, accepted, with the result's own facts — `accepted` keeps only card and change. */
	const step = (card: Card, op: Parameters<typeof applyOp>[1], actor = PERSON) => {
		const result = applyOp(card, op, actor, NOW, boardOf(card));
		if (!result.ok) throw new Error(result.error);
		return result;
	};

	test("a fresh stamp owes it", () => {
		const card = presentedApproval(written());
		const signed = step(card, approveOf(card));
		expect(signed.changed).toBe(true);
		expect(signed.notice).toBe("approve");
	});

	test("a repeat sign owes it while the sign is untold, and writes nothing while doing so", () => {
		const signed = stepOf(approved(), approveOf(approved()), PERSON);
		// Nothing recorded the announcement, so the repeat is the retry — and it stamps nothing.
		const again = step(untold(signed), approveOf(signed));
		expect(again.changed).toBe(false);
		expect(again.notice).toBe("approve");
	});

	test("a repeat whose sign was told owes nothing at all", () => {
		const signed = stepOf(approved(), approveOf(approved()), PERSON);
		const told: Card = {
			...signed,
			contract:
				signed.contract?.approved === undefined
					? signed.contract
					: { ...signed.contract, approved: { ...signed.contract.approved, told: { at: NOW } } },
		};
		const again = step(told, approveOf(told));
		expect(again.changed).toBe(false);
		expect(again.notice).toBeUndefined();
	});

	test("a note added by a repeat rides the same rule", () => {
		// The note is a write; the message is still the sign's, and an untold sign owes one whether or
		// not the caller also said something.
		const signed = untold(stepOf(approved(), approveOf(approved()), PERSON));
		const withNote = step(signed, { ...approveOf(signed), text: "read again" });
		expect(withNote.changed).toBe(true);
		expect(withNote.notice).toBe("approve");
	});
});
