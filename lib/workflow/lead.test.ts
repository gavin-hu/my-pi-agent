/**
 * Who may sign a card's two gates, and the sentences the other sessions are refused with.
 *
 * The gate is a name compare, so what matters here is that the two accepted actors are accepted
 * and that every refusal names the way out: the lead's name, and the person's `/board` command.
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
	NOW,
	PERSON,
	provedFor,
	refusal,
	VERIFY,
	verifying,
} from "../../test/helpers/fixtures/board-rules.ts";
import { type Card } from "../board/card.ts";
import { type BoardConfig, boardConfig } from "./config.ts";
import { askLead, type Lead, leadName } from "../board/contract.ts";
import { landedBeforeExecute } from "./landing.ts";
import {
	failedSpotCheck,
	holderRefusal,
	missingSign,
	signRefusal,
	staleSpotCheck,
	unverifiedSpotCheck,
} from "./lead.ts";
import {
	isLead,
	isPerson,
	normalizeLead,
	PERSON_LABEL,
	personActor,
	signedAs,
	signMark,
	signRecord,
} from "../board/sign.ts";
import { announced, owesAnnouncement } from "./signs.ts";
import { signedText } from "./notice.ts";
import type { Actor } from "../board/contract.ts";

const LEAD: Lead = "team-lead";
const PEER: Actor = { id: "s-peer", label: "api-core" };
const THE_LEAD: Actor = { id: "s-lead", label: "Team-Lead" };
const CARD = numberedCard("4");

/** A card this suite signs, so a case names only the fields the sign reads. */
const card = (overrides: Partial<Card> = {}) => numberedCard("4", overrides);

describe("normalizeLead", () => {
	test("a name is a label: flattened, trimmed, and capped", () => {
		expect(normalizeLead("  billing   lead ", LEAD)).toBe("billing lead");
		expect(normalizeLead("x".repeat(60), LEAD)).toHaveLength(40);
	});

	test("anything else keeps the name the layer below gave", () => {
		expect(normalizeLead(undefined, LEAD)).toBe(LEAD);
		expect(normalizeLead("   ", LEAD)).toBe(LEAD);
		expect(normalizeLead({ name: "lead" }, LEAD)).toBe(LEAD);
	});

	test("an empty string clears the name the layer below gave", () => {
		// The default team names a lead, so a project that wants none has to be able to say so.
		expect(normalizeLead("", LEAD)).toBe("");
	});
});

describe("isLead and isPerson", () => {
	test("a name is compared the way a teammate is addressed", () => {
		expect(isLead(THE_LEAD, LEAD)).toBe(true);
		expect(isLead(PEER, LEAD)).toBe(false);
		expect(isLead({ label: "team-lead" }, LEAD)).toBe(true);
	});

	test("the person is the actor no session can be", () => {
		expect(isPerson(personActor())).toBe(true);
		expect(isPerson(PEER)).toBe(false);
		expect(personActor()).toEqual({ id: "person:you", label: PERSON_LABEL });
	});
});

describe("signMark and signedAs", () => {
	test("the person signs as the lead's name, and the mark says the key wrote it", () => {
		expect(signMark(personActor(), LEAD)).toEqual({ by: LEAD, person: true });
		expect(signMark(PEER, LEAD)).toEqual({ by: PEER.label });
	});

	test("a board that names no lead records the person under their own label", () => {
		// There is no name to lend, and an empty `by` would be a sign nobody made: the person is
		// still a signer, so the record carries the label their own line prints.
		expect(signMark(personActor(), "")).toEqual({ by: PERSON_LABEL, person: true });
		expect(signedAs({ by: PERSON_LABEL, at: 1, person: true }, personActor(), "")).toBe(true);
	});

	test("the mark is the identity, so a session wearing the lead's label is somebody else", () => {
		// The person's sign and the same-named session's sign differ only by the mark, which is the
		// whole reason a label compare was wrong: it read one back as the other.
		const personal = { by: LEAD, at: 1, person: true } as const;
		const sessionSign = { by: LEAD, at: 1 };
		const leadSession: Actor = { id: "s-lead", label: LEAD };
		expect(signedAs(personal, personActor(), LEAD)).toBe(true);
		expect(signedAs(personal, leadSession, LEAD)).toBe(false);
		expect(signedAs(sessionSign, leadSession, LEAD)).toBe(true);
		expect(signedAs(sessionSign, personActor(), LEAD)).toBe(false);
		expect(signedAs(undefined, personActor(), LEAD)).toBe(false);
		// The person's label is not a name a card holds, so nothing signs back as it either.
		expect(signedAs({ by: PERSON_LABEL, at: 1 }, personActor(), LEAD)).toBe(false);
	});
});

describe("signRefusal", () => {
	test("the person signs, and a session with the lead's label is told what a hand needs", () => {
		// The label was a pen until #1042. It is not one: it is the name the sign records, and a session
		// that wears it is refused with the same sentence any other session reads.
		expect(signRefusal(CARD, personActor(), LEAD, "approve", NOW)).toBeUndefined();
		expect(signRefusal(CARD, personActor(), LEAD, "review", NOW)).toBeUndefined();
		expect(signRefusal(CARD, THE_LEAD, LEAD, "approve", NOW)).toContain("is a person's to sign");
	});

	test("a session that is not the lead is told whose signature the gate takes, and how to ask", () => {
		expect(signRefusal(CARD, PEER, LEAD, "approve", NOW)).toBe(
			"#4's contract is a person's to sign: `/board approve 4` at the keyboard, or `/board delegate 4` lends api-core the pen. The sign records team-lead.",
		);
		expect(signRefusal(CARD, PEER, LEAD, "review", NOW)).toBe(
			"#4 is a person's to spot-check: `/board review 4` at the keyboard, or `/board delegate 4` lends api-core the pen. The sign records team-lead.",
		);
	});

	test("with no lead named, the refusal names the key and keeps the person's door", () => {
		// The sentence a project sees before it has stated its team: the way out is the setting, or
		// the person at the keyboard — never a peer to ask, because there is nobody to ask.
		expect(signRefusal(CARD, PEER, "", "approve", NOW)).toBe(
			"#4's contract is a person's to sign: `/board approve 4` at the keyboard, or `/board delegate 4` lends api-core the pen. The sign records the person.",
		);
		expect(signRefusal(CARD, PEER, "", "review", NOW)).toBe(
			"#4 is a person's to spot-check: `/board review 4` at the keyboard, or `/board delegate 4` lends api-core the pen. The sign records the person.",
		);
		// The person is still the one door the gate accepts.
		expect(signRefusal(CARD, personActor(), "", "approve", NOW)).toBeUndefined();
	});
});

describe("holderRefusal", () => {
	test("a lead is told to release the card, and another holder is told whose sign it is", () => {
		expect(holderRefusal(THE_LEAD, LEAD, "approve")).toBe(
			"Release the card before signing it: the pen is not also the holder's.",
		);
		expect(holderRefusal(THE_LEAD, LEAD, "review")).toBe(
			"Release the card before spot-checking it: the pen is not also the holder's.",
		);
		expect(holderRefusal(PEER, LEAD, "approve")).toBe("Its contract is signed by somebody who does not hold it.");
		expect(holderRefusal(PEER, LEAD, "review")).toBe("A card is spot-checked by somebody who does not hold it.");
	});
});

describe("missingSign", () => {
	test("a lane that needs a sign names both ways to give it, and the channel that reaches the lead", () => {
		expect(missingSign(CARD, LEAD, "approve")).toBe(
			"#4 is in plan; its contract is not approved yet. `board` action `approve` presents it, and team-lead signs with `/board approve 4`.",
		);
		expect(missingSign(CARD, LEAD, "review")).toBe(
			"#4 has no spot-check recorded: `board` action `review` presents the run, and team-lead signs with `/board review 4`.",
		);
	});

	test("with no lead named, it is the person's door that opens the lane", () => {
		expect(missingSign(CARD, "", "approve")).toBe(
			"#4 is in plan; its contract is not approved yet. `board` action `approve` presents it, and the person signs with `/board approve 4`.",
		);
	});
});

describe("the run a spot-check records", () => {
	/** The sentence the `done` gate is refused with when the contract named a command and no run came. */
	test("a missing run names the command and both doors that would record one", () => {
		expect(unverifiedSpotCheck(CARD, "bun run check", LEAD)).toBe(
			"#4's contract names `bun run check`, and its spot-check carries no result: the lead (team-lead) records one with `review` or `/board review 4`.",
		);
	});

	test("a stale run says what to re-run, and why the last one stopped counting", () => {
		expect(staleSpotCheck(CARD, "bun run check", LEAD)).toBe(
			"#4 was written after its spot-check, so the run no longer speaks for it — run `bun run check` and review again: the lead (team-lead) with `review` or `/board review 4`. Where its work is already in the base there is no tree left to run: `move 4 plan` then `move 4 execute` drops the sign and keeps the contract and its approval, and `move 4 done` with `override` and the reason records the merge.",
		);
	});

	test("a red run is the check doing its job, and names the exit it gave", () => {
		expect(failedSpotCheck(CARD, "bun run check", 1)).toBe("`bun run check` exited 1, so #4 was not spot-checked.");
	});
});

describe("the words a refusal prints", () => {
	test("the lead is reached by its name over the bus, which is the one phrase every surface prints", () => {
		expect(askLead(LEAD)).toBe("ask team-lead with `session send`");
	});

	test("with no lead named, a sentence names the setting instead of a peer and never a blank", () => {
		expect(askLead("")).toBe("set `team.lead` in `bytefly.json`");
		expect(leadName(LEAD)).toBe(LEAD);
		expect(leadName("")).toBe("`team.lead`");
		expect(unverifiedSpotCheck(CARD, "bun run check", "")).toContain(
			"the lead (`team.lead`) records one with `review`",
		);
	});
});

describe("signedText", () => {
	test("the owner is told who signed and the move the sign unlocked", () => {
		expect(signedText(CARD, "approve", THE_LEAD.label)).toBe(
			'Signature: #4 "feature 4" — its contract is approved by Team-Lead.\nNext: `execute` is open — board action "move" with lane "execute", while the lane has room. `done` still needs a person\'s `review`.',
		);
		expect(signedText(CARD, "review", THE_LEAD.label)).toBe(
			'Signature: #4 "feature 4" — spot-checked by Team-Lead.\nNext: the lead merges the branch and pushes; then `done` is open — board action "move" with lane "done", and it records the merge that carried this review.',
		);
	});
});

describe("the announcement", () => {
	const CONFIG: BoardConfig = boardConfig({ lead: LEAD });
	/** The moment a record is stamped with: nothing in this module reads a clock of its own. */
	const NOW = 5_000;
	const COMPLETE = { goal: "g", acceptance: "a", scopeOut: "s", verify: "bun run check" };
	/** A card in plan whose contract the lead approved, or one the person did. */
	const approved = (by: Actor = THE_LEAD) =>
		card({ lane: "plan", contract: { ...COMPLETE, approved: { ...signMark(by, LEAD), at: 1 } } });
	const tell = (target: Card, notice: "approve" | "review", actor: Actor) =>
		announced(target, { kind: "announced", notice }, actor, CONFIG, NOW);

	test("records the moment on the sign, and a second record is the no-op", () => {
		const first = tell(approved(), "approve", THE_LEAD);
		expect(first).toMatchObject({ changed: true });
		const told = first && "fields" in first ? { ...approved(), ...first.fields } : undefined;
		expect(told?.contract?.approved?.told).toEqual({ at: NOW });
		// Two doors recording one announcement is one fact, not a second write.
		expect(told === undefined ? undefined : tell(told, "approve", THE_LEAD)).toMatchObject({ changed: false });
	});

	test("is the signer's to record, and the person's sign is the person's", () => {
		// The name is the lead's and the mark is the person's: a session wearing the lead's label did
		// not make that signature, so it cannot say the message landed. The person's own door can.
		expect(tell(approved(), "approve", PEER)).toMatchObject({ error: expect.stringContaining("to announce") });
		expect(tell(approved(personActor()), "approve", THE_LEAD)).toMatchObject({
			error: expect.stringContaining("to announce"),
		});
		expect(tell(approved(personActor()), "approve", personActor())).toMatchObject({ changed: true });
	});

	test("refuses a gate nobody signed, and the other gate's sign", () => {
		expect(tell(card({ lane: "plan" }), "approve", THE_LEAD)).toMatchObject({
			error: expect.stringContaining("has no approval to announce"),
		});
		expect(tell(approved(), "review", THE_LEAD)).toMatchObject({
			error: expect.stringContaining("has no spot-check to announce"),
		});
	});

	test("a repeat sign owes the message until the sign records it", () => {
		const fresh = approved();
		// A fresh stamp owes one; the actor's own untold sign owes one; a told sign owes nothing.
		expect(owesAnnouncement(card({ lane: "plan" }), "approve", THE_LEAD, LEAD)).toBe(true);
		expect(owesAnnouncement(fresh, "approve", THE_LEAD, LEAD)).toBe(true);
		const recorded =
			fresh.contract?.approved === undefined
				? undefined
				: { ...fresh, contract: { ...fresh.contract, approved: { ...fresh.contract.approved, told: { at: 1 } } } };
		expect(recorded === undefined ? undefined : owesAnnouncement(recorded, "approve", THE_LEAD, LEAD)).toBe(false);
		// Somebody else's sign is not the one this actor repeats, so the call is a fresh stamp to them.
		expect(owesAnnouncement(recorded ?? fresh, "approve", PEER, LEAD)).toBe(true);
	});

	test("reads the review a done card closed on, not the sign a reclaim kept", () => {
		// Written at the moment of the sign: the question here is the lane, and a card the sign has
		// outgrown is `currentReview`'s separate answer.
		const reviewed = card({
			lane: "execute",
			owner: { label: "api-core" },
			updatedAt: 2,
			review: { by: THE_LEAD.label, at: 2 },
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
