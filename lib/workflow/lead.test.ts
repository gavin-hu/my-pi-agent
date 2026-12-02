/**
 * Who may sign a card's two gates, and the sentences the other sessions are refused with.
 *
 * The gate is the person's, or a session spending a granted pen, so what matters here is that both
 * are accepted and that every refusal names the way out: `/board sign` at the keyboard, and
 * `/board lend` for the session that would sign.
 */

import { describe, expect, test } from "bun:test";
import { numberedCard } from "../../test/helpers/fixtures/board.ts";
import {
	accepted,
	applyOp,
	boardOf,
	CORE,
	doneOf,
	executing,
	grantTo,
	NOW,
	PERSON,
	provedFor,
	refusal,
	VERIFY,
	verifying,
} from "../../test/helpers/fixtures/board-rules.ts";
import { type Card } from "../board/card.ts";
import { landedBeforeExecute } from "./landing.ts";
import {
	failedSpotCheck,
	holderRefusal,
	missingSign,
	penRefusal,
	signRefusal,
	staleSpotCheck,
	unverifiedSpotCheck,
} from "./lead.ts";
import { isPerson, PERSON_LABEL, PERSON_SIGN, personActor, signedAs, signMark, signRecord } from "../board/sign.ts";
import { announced, owesAnnouncement } from "./signs.ts";
import { signedText } from "./notice.ts";
import type { Actor } from "../board/contract.ts";

const PEER: Actor = { id: "s-peer", label: "api-core" };
const OTHER: Actor = { id: "s-other", label: "Team-Lead" };
const CARD = numberedCard("4");

/** A card this suite signs, so a case names only the fields the sign reads. */
const card = (overrides: Partial<Card> = {}) => numberedCard("4", overrides);

describe("isPerson", () => {
	test("the person is the actor no session can be", () => {
		expect(isPerson(personActor())).toBe(true);
		expect(isPerson(PEER)).toBe(false);
		expect(personActor()).toEqual({ id: "person:you", label: PERSON_LABEL });
	});
});

describe("signMark and signedAs", () => {
	test("the person signs as `the person`, and the mark says the key wrote it", () => {
		expect(signMark(personActor())).toEqual({ by: PERSON_SIGN, person: true });
		expect(signMark(PEER)).toEqual({ by: PEER.label });
	});

	test("a sign a session made carries no mark, so the two are told apart", () => {
		const personal = { by: PERSON_SIGN, at: 1, person: true } as const;
		const sessionSign = { by: OTHER.label, at: 1 } as const;
		expect(signedAs(personal, personActor())).toBe(true);
		expect(signedAs(sessionSign, OTHER)).toBe(true);
		// The person's word is not a name a session can wear: the mark is what a person is.
		expect(signedAs(personal, { id: "s-other", label: PERSON_SIGN })).toBe(false);
		expect(signedAs(sessionSign, personActor())).toBe(false);
		expect(signedAs(undefined, personActor())).toBe(false);
	});

	test("a record written before the name left the config is still the person's", () => {
		// The old build wrote the lead's name beside the mark; the mark, not the word, is the identity.
		expect(signedAs({ by: "gavin", at: 1, person: true }, personActor())).toBe(true);
		// And the same word without it is that session's own sign, not the person's.
		expect(signedAs({ by: "gavin", at: 1 }, personActor())).toBe(false);
	});
});

describe("penRefusal", () => {
	test("the person always may, and a peer never", () => {
		expect(penRefusal(personActor(), "person")).toBeUndefined();
		expect(penRefusal(personActor(), "lead")).toBeUndefined();
		expect(penRefusal(PEER, "person")).toContain("the pen is the person's, or the lead's");
		expect(penRefusal(PEER, "lead")).toContain("the pen is the person's, or the lead's");
	});

	test("the seat may on an unattended board, and is told the setting when it may not", () => {
		const seated = { ...OTHER, seat: "held" as const };
		expect(penRefusal(seated, "lead")).toBeUndefined();
		// The remedy is one of two things, and a session cannot type either: it names them both.
		expect(penRefusal(seated, "person")).toContain("board.authority");
		expect(penRefusal(seated, "person")).toContain("/board sign <id>");
	});
});

describe("signRefusal", () => {
	test("the person signs both words on any board", () => {
		expect(signRefusal(CARD, personActor(), "approve", NOW, "person")).toBeUndefined();
		expect(signRefusal(CARD, personActor(), "review", NOW, "lead")).toBeUndefined();
	});

	test("a session with no pen is told whose signature the gate takes, and how to ask", () => {
		expect(signRefusal(CARD, PEER, "approve", NOW, "person")).toContain("the pen is the person's, or the lead's");
		expect(signRefusal(CARD, PEER, "review", NOW, "lead")).toContain("api-core");
	});

	test("the seat signs on a board whose authority is the lead, and only there", () => {
		const seated = { ...OTHER, seat: "held" as const };
		expect(signRefusal(CARD, seated, "approve", NOW, "lead")).toBeUndefined();
		expect(signRefusal(CARD, seated, "approve", NOW, "person")).toContain("board.authority");
	});

	test("a session spending a granted pen passes the same gate", () => {
		const lent = grantTo(
			card({ lane: "plan", contract: { goal: "g", acceptance: "a", scopeOut: "s", verify: "bun run check" } }),
			PEER,
			"approve",
		);
		expect(signRefusal(lent, PEER, "approve", NOW, "person")).toBeUndefined();
		// The pen buys one word and lapses: the same session is refused the other, and this one after.
		expect(signRefusal(lent, PEER, "review", NOW, "person")).toContain("the pen is the person's");
		expect(signRefusal(lent, PEER, "approve", NOW + 1, "person")).toContain("the pen is the person's");
	});
});

describe("holderRefusal", () => {
	test("a holder with a pen is told to release the card, and one without is told whose sign it is", () => {
		const held = card({
			lane: "plan",
			contract: { goal: "g", acceptance: "a", scopeOut: "s", verify: "bun run check" },
		});
		expect(holderRefusal(grantTo(held, PEER, "approve"), PEER, "approve", NOW)).toBe(
			"Release the card before signing it: the pen is not also the holder's.",
		);
		expect(holderRefusal(grantTo(held, PEER, "review"), PEER, "review", NOW)).toBe(
			"Release the card before spot-checking it: the pen is not also the holder's.",
		);
		expect(holderRefusal(CARD, PEER, "approve", NOW)).toBe("Its contract is signed by somebody who does not hold it.");
		expect(holderRefusal(CARD, PEER, "review", NOW)).toBe("A card is spot-checked by somebody who does not hold it.");
	});
});

describe("missingSign", () => {
	test("a lane that needs a sign names the keyboard, and the presentation that asks for it", () => {
		expect(missingSign(CARD, "approve")).toBe(
			"#4 is in plan; its contract is not approved yet. `board` action `approve` presents it, and `/board sign 4` signs it at the keyboard.",
		);
		expect(missingSign(CARD, "review")).toBe(
			"#4 has no spot-check recorded: `board` action `review` presents the run, and `/board sign 4` signs it at the keyboard.",
		);
	});
});

describe("the run a spot-check records", () => {
	/** The sentence the `done` gate is refused with when the contract named a command and no run came. */
	test("a missing run names the command and both doors that would record one", () => {
		expect(unverifiedSpotCheck(CARD, "bun run check")).toBe(
			"#4's contract names `bun run check`, and its spot-check carries no result: `review` or `/board sign 4` records one.",
		);
	});

	test("a stale run says what to re-run, and why the last one stopped counting", () => {
		expect(staleSpotCheck(CARD, "bun run check")).toBe(
			"#4 was written after its spot-check, so the run no longer speaks for it — run `bun run check` and review again with `review` or `/board sign 4`. Where its work is already in the base there is no tree left to run: `move 4 plan` then `move 4 execute` drops the sign and keeps the contract and its approval, and `move 4 done` with `override` and the reason records the merge.",
		);
	});

	test("a red run is the check doing its job, and names the exit it gave", () => {
		expect(failedSpotCheck(CARD, "bun run check", 1)).toBe("`bun run check` exited 1, so #4 was not spot-checked.");
	});
});

describe("signedText", () => {
	test("the owner is told who signed and the move the sign unlocked", () => {
		expect(signedText(CARD, "approve", PERSON_SIGN)).toBe(
			'Signature: #4 "feature 4" — its contract is approved by the person.\nNext: `execute` is open — board action "move" with lane "execute", while the lane has room. `done` still needs a person\'s `review`.',
		);
		expect(signedText(CARD, "review", PERSON_SIGN)).toBe(
			'Signature: #4 "feature 4" — spot-checked by the person.\nNext: the seat merges the branch and pushes; then `done` is open — board action "move" with lane "done", and it records the merge that carried this review.',
		);
	});
});

describe("the announcement", () => {
	/** The moment a record is stamped with: nothing in this module reads a clock of its own. */
	const NOW = 5_000;
	const COMPLETE = { goal: "g", acceptance: "a", scopeOut: "s", verify: "bun run check" };
	/** A card in plan whose contract the lead approved, or one the person did. */
	const approved = (by: Actor = OTHER) =>
		card({ lane: "plan", contract: { ...COMPLETE, approved: { ...signMark(by), at: 1 } } });
	const tell = (target: Card, notice: "approve" | "review", actor: Actor) =>
		announced(target, { kind: "announced", notice }, actor, NOW);

	test("records the moment on the sign, and a second record is the no-op", () => {
		const first = tell(approved(), "approve", OTHER);
		expect(first).toMatchObject({ changed: true });
		const told = first && "fields" in first ? { ...approved(), ...first.fields } : undefined;
		expect(told?.contract?.approved?.told).toEqual({ at: NOW });
		// Two doors recording one announcement is one fact, not a second write.
		expect(told === undefined ? undefined : tell(told, "approve", OTHER)).toMatchObject({ changed: false });
	});

	test("is the signer's to record, and the person's sign is the person's", () => {
		// The word is one session's and the mark is the person's: a session wearing that word did not
		// make that signature, so it cannot say the message landed. The person's own door can.
		expect(tell(approved(), "approve", PEER)).toMatchObject({ error: expect.stringContaining("to announce") });
		expect(tell(approved(personActor()), "approve", OTHER)).toMatchObject({
			error: expect.stringContaining("to announce"),
		});
		expect(tell(approved(personActor()), "approve", personActor())).toMatchObject({ changed: true });
	});

	test("refuses a gate nobody signed, and the other gate's sign", () => {
		expect(tell(card({ lane: "plan" }), "approve", OTHER)).toMatchObject({
			error: expect.stringContaining("has no approval to announce"),
		});
		expect(tell(approved(), "review", OTHER)).toMatchObject({
			error: expect.stringContaining("has no spot-check to announce"),
		});
	});

	test("a repeat sign owes the message until the sign records it", () => {
		const fresh = approved();
		// A fresh stamp owes one; the actor's own untold sign owes one; a told sign owes nothing.
		expect(owesAnnouncement(card({ lane: "plan" }), "approve", OTHER)).toBe(true);
		expect(owesAnnouncement(fresh, "approve", OTHER)).toBe(true);
		const recorded =
			fresh.contract?.approved === undefined
				? undefined
				: { ...fresh, contract: { ...fresh.contract, approved: { ...fresh.contract.approved, told: { at: 1 } } } };
		expect(recorded === undefined ? undefined : owesAnnouncement(recorded, "approve", OTHER)).toBe(false);
		// Somebody else's sign is not the one this actor repeats, so the call is a fresh stamp to them.
		expect(owesAnnouncement(recorded ?? fresh, "approve", PEER)).toBe(true);
	});

	test("reads the review a done card closed on, not the sign a reclaim kept", () => {
		// Written at the moment of the sign: the question here is the lane, and a card the sign has
		// outgrown is `currentReview`'s separate answer.
		const reviewed = card({
			lane: "execute",
			owner: { label: "api-core" },
			updatedAt: 2,
			review: { by: OTHER.label, at: 2 },
		});
		expect(signRecord(reviewed, "review")).toMatchObject({ at: 2 });
		expect(signRecord(reviewed, "approve")).toBeUndefined();
	});
});

describe("the stamp a repeat makes", () => {
	/** One operation at an explicit moment, and the card it left. */
	const at = (from: Card, op: Parameters<typeof applyOp>[1], moment: number, actor = PERSON): Card =>
		accepted(applyOp(from, op, actor, moment, boardOf(from))).card;
	/** The run a card whose contract names `VERIFY` has to carry with every presentation. */
	const run = (moment: number) => ({ cmd: VERIFY, exit: 0, at: moment });
	/** A card whose spot-check a session presented at `moment`, as the tool's call would. */
	const presented = (from: Card, moment: number) =>
		at(from, { kind: "present", sign: "review", verified: run(moment) }, moment, CORE);

	test("re-makes a sign the card has outgrown, so `done` can open again", () => {
		// The sequence that stuck #416: sign, a write, a refusal naming "review again", and a repeat
		// which used to leave the stamp where it was and so could never satisfy the gate it was told
		// to satisfy. The write also spends the presentation, so the repeat is a fresh ask first.
		const signed = at(presented(verifying(), NOW + 1), { kind: "review" }, NOW + 1);
		// The write is the kind's, which is a state write: it chooses the CHANGELOG section `land` writes,
		// so it outgrows the run as a lane move does (card #1078).
		const edited = at(signed, { kind: "edit", type: "bug" }, NOW + 2, CORE);
		expect(refusal(applyOp(edited, doneOf(edited), CORE, NOW + 3, boardOf(edited)))).toContain(
			"was written after its spot-check",
		);
		// The ask was the one the first sign answered, so a sign that arrives now has nothing to read.
		expect(refusal(applyOp(edited, { kind: "review" }, PERSON, NOW + 3, boardOf(edited)))).toContain(
			"has nothing presented",
		);
		const again = at(presented(edited, NOW + 4), { kind: "review" }, NOW + 4);
		expect(again.review?.at).toBe(NOW + 4);
		expect(again.review?.verified).toEqual(run(NOW + 4));
		expect(accepted(applyOp(again, doneOf(again), CORE, NOW + 5, boardOf(again))).card.lane).toBe("done");
	});

	test("a card whose work already landed takes the lanes the stale sentence names", () => {
		// The card #1076 was filed on: the run cannot be re-made once the merge is in the base, so the
		// refusal names the round-trip — and this walks that route, so the advice cannot outlive the door
		// it points at. `move plan` is what takes the stale sign; the approval it spoke for stays.
		const signed = at(presented(verifying(), NOW + 1), { kind: "review" }, NOW + 1);
		const edited = at(signed, { kind: "edit", type: "bug" }, NOW + 2, CORE);
		expect(refusal(applyOp(edited, doneOf(edited), CORE, NOW + 3, boardOf(edited)))).toContain("move 4 plan");
		const planned = at(edited, { kind: "move", lane: "plan" }, NOW + 4, CORE);
		expect(planned.review).toBeUndefined();
		expect(planned.contract?.approved).toBeDefined();
		const resumed = at(planned, { kind: "move", lane: "execute", artifact: provedFor(planned) }, NOW + 5, CORE);
		// Re-entering moves the card's `since` past the merge, which is the shape an instruction closes: the
		// verdict `landedVerdict` answers a card whose chain declares a merge older than its `execute`.
		const merge = "9a7d2e00000000000000000000000000000000000";
		const verdict = {
			refusal: landedBeforeExecute("main", resumed.id, merge),
			shape: "landed" as const,
			landed: { sha: merge },
		};
		const closed = accepted(
			applyOp(
				resumed,
				{ ...doneOf(resumed), landed: verdict, instruction: { text: "its work is in main" } },
				CORE,
				NOW + 6,
				boardOf(resumed),
			),
		).card;
		expect(closed.lane).toBe("done");
		expect(closed.landed?.sha).toBe(merge);
	});

	test("a sign the card has not outgrown stands, and its note lands as a note", () => {
		// The widening #644 asked for: a caveat arrives after the sign, and the record keeps the stamp it
		// already has — a note is a message about the card, and `signStale` reads the state a sign speaks
		// for, which a note does not move.
		const signed = at(presented(executing(), NOW + 1), { kind: "review" }, NOW + 1);
		const said = accepted(applyOp(signed, { kind: "review", text: "one more look" }, PERSON, NOW + 2, boardOf(signed)));
		expect(said.changed).toBe(true);
		expect(said.card.review).toEqual(signed.review);
		expect(said.card.notes.at(-1)?.text).toBe("one more look");
		expect(accepted(applyOp(said.card, doneOf(said.card), CORE, NOW + 3, boardOf(said.card))).card.lane).toBe("done");
	});

	test("owes the owner the message again, because the stamp it replaces was heard", () => {
		const signed = at(presented(executing(), NOW + 1), { kind: "review" }, NOW + 1);
		const heard = at(signed, { kind: "announced", notice: "review" }, NOW + 2);
		const edited = at(heard, { kind: "edit", type: "bug" }, NOW + 3, CORE);
		const again = applyOp(presented(edited, NOW + 4), { kind: "review" }, PERSON, NOW + 4, boardOf(edited));
		expect(again.ok && again.notice).toBe("review");
		// The fresh stamp has no `told`: the owner is told once more, and the next write after it is
		// the one that makes the sign stale again.
		expect(again.ok && again.card.review?.told).toBeUndefined();
		expect(again.ok && again.card.review?.at).toBe(NOW + 4);
	});
});
