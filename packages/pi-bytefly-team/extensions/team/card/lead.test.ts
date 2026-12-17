/**
 * Who may sign a card's two gates, and the sentences the other sessions are refused with.
 *
 * The gate is the person's, or a session spending a granted pen, so what matters here is that both
 * are accepted and that every refusal names the way out: `/board sign` at the keyboard, typed by the
 * person whose judgement the signature is.
 */

import { describe, expect, test } from "bun:test";
import { numberedCard } from "../../../../../test/helpers/fixtures/board-cards.ts";
import {
	accepted,
	applyOp,
	boardOf,
	claimed,
	CONFIG,
	CONTRACT,
	CORE,
	doneOf,
	executing,
	finished,
	LEAD,
	NOW,
	PERSON,
	presentedApproval,
	presentedReview,
	proved,
	provedFor,
	refusal,
	stepOf,
	VERIFY,
	written,
} from "../../../../../test/helpers/fixtures/board-rules.ts";
import type { BoardConfig } from "./config.ts";
import { type Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import {
	failedSpotCheck,
	holderRefusal,
	missingSign,
	penRefusal,
	spotCheckRefusal,
	staleSpotCheck,
	unverifiedSpotCheck,
} from "./lead.ts";
import {
	isPerson,
	penHand,
	penMark,
	PERSON_LABEL,
	PERSON_SIGN,
	personActor,
	promiseEvidence,
	signedAs,
	signMark,
	signRecord,
} from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { signNext } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { announced, owesAnnouncement } from "./signs.ts";
import { signedText } from "./notice.ts";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";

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
	test("the person always may, and a peer never on a person's board", () => {
		expect(penRefusal(personActor(), "person")).toBeUndefined();
		expect(penRefusal(personActor(), "lead")).toBeUndefined();
		expect(penRefusal(PEER, "person")).toContain("the pen is the person's, or the lead's");
	});

	test("on a lead board a peer is told the seat, not the setting that already says lead", () => {
		// The mirror of the seat's own refusal: the setting already allows the pen, so naming it would
		// send the reader to a line that is already what it asks for (`penHand`).
		const told = penRefusal(PEER, "lead") ?? "";
		expect(told).toContain("the pen is the seat's on this board");
		expect(told).toContain("already `lead`");
		expect(told).toContain("/lead take");
		// The door is a command a person types, and the sentence that offered one of `board`'s actions is
		// gone (#1315): the positive line alone would have passed while the invented action was there.
		expect(told).not.toContain("`board` action");
	});

	test("the hand is one rule, read by the refusals and by the presentation's own line", () => {
		const seated = { ...OTHER, seat: "held" as const };
		expect(penHand(personActor(), "person")).toBe("person");
		expect(penHand(PEER, "person")).toBe("person");
		expect(penHand(seated, "person")).toBe("person");
		expect(penHand(seated, "lead")).toBe("seat");
		expect(penHand(PEER, "lead")).toBe("unheld");
		expect(signNext("4", "person")).toContain("a person signs it: `/board sign 4`");
		expect(signNext("4", "seat")).toContain("the seat signs it: `card sign 4`");
		expect(signNext("4", "unheld")).toContain("/lead take");
		expect(signNext("4", "unheld")).not.toContain("`board` action");
		expect(signNext("4", "person", "review")).toContain("or an independent session as reviewer: `card sign 4`");
		expect(signNext("4", "seat", "review")).toContain("or an independent session as reviewer: `card sign 4`");
		expect(signNext("4", "person", "approve")).not.toContain("reviewer");
	});

	test("the seat may on an unattended board, and is told the setting when it may not", () => {
		const seated = { ...OTHER, seat: "held" as const };
		expect(penRefusal(seated, "lead")).toBeUndefined();
		// The remedy is one of two things, and a session cannot type either: it names them both.
		expect(penRefusal(seated, "person")).toContain("team.pen.authority");
		expect(penRefusal(seated, "person")).toContain("/board sign <id>");
	});
});

describe("the reviewer office", () => {
	const RUN = { cmd: VERIFY, exit: 0, at: NOW };
	const presented = () => presentedReview(executing(), RUN);
	test("a non-holder session with an id signs a presented review, and the record says reviewer", () => {
		const card = stepOf(presented(), { kind: "review" }, OTHER);
		expect(card.review).toMatchObject({ by: OTHER.label, authority: "reviewer" });
		expect(card.review?.person).toBeUndefined();
		expect(card.contract?.request).toBeUndefined();
	});
	test("a repeat is a no-op, and another session after it has nothing presented", () => {
		const signed = stepOf(presented(), { kind: "review" }, OTHER);
		expect(accepted(applyOp(signed, { kind: "review" }, OTHER, NOW, boardOf(signed))).changed).toBe(false);
		const later: Actor = { id: "s-later", label: "api-later" };
		expect(refusal(applyOp(signed, { kind: "review" }, later, NOW, boardOf(signed)))).toContain("nothing presented");
	});
	test("stamps the office it was handed, and the default keeps the pen's word", () => {
		expect(penMark(OTHER, "reviewer")).toEqual({ by: OTHER.label, authority: "reviewer" });
		expect(penMark(OTHER)).toEqual({ by: OTHER.label, authority: "lead" });
	});
});

describe("holderRefusal", () => {
	test("a holder is told the card is its own, and the pen somebody else's", () => {
		expect(holderRefusal("approve")).toBe("Its contract is signed by somebody who does not hold it.");
		expect(holderRefusal("review")).toBe("A card is spot-checked by somebody who does not hold it.");
	});
});

describe("missingSign", () => {
	test("a lane that needs a sign names the keyboard, and the presentation that asks for it", () => {
		expect(missingSign(CARD, "approve")).toBe(
			"#4 is in plan; its contract is not approved yet. `card` action `present` asks, and the pen signs it: `/board sign 4`, or `card sign 4` on a `lead` board.",
		);
		expect(missingSign(CARD, "review")).toBe(
			"#4 has no spot-check recorded: `card` action `present` presents the run, and the pen signs it: `/board sign 4`, or `card sign 4` on a `lead` board.",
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
			"#4 changed since its spot-check, so the run no longer speaks for it — run `bun run check` and review again with `review` or `/board sign 4`. Where its work is already in the base there is no tree left to run: `contract 4` re-plans it and drops the old approval, and a new approval opens `execute` again.",
		);
	});

	test("a red run is the check doing its job, and names the exit it gave", () => {
		expect(failedSpotCheck(CARD, "bun run check", 1)).toBe("`bun run check` exited 1, so #4 was not spot-checked.");
	});
});

describe("signedText", () => {
	test("the owner is told who signed and the move the sign unlocked", () => {
		expect(signedText(CARD, "approve", PERSON_SIGN)).toBe(
			'Signature: #4 "feature 4" — its contract is approved by the person.\nNext: the approval opens `execute`; `card` action `present` asks the spot-check, the pen signs, and only the seat lands `done` (`/board land 4` at a keyboard).',
		);
		expect(signedText(CARD, "review", PERSON_SIGN)).toBe(
			'Signature: #4 "feature 4" — spot-checked by the person.\nNext: the pen lands it, and its holder does not — do not call `card` action `land`; `/board land 4` at a keyboard, or `card` action `land` from the seat when a seat holds the board, merges the reviewed branch, publishes it, and closes the card.',
		);
	});
});

describe("the announcement", () => {
	/** The moment a record is stamped with: nothing in this module reads a clock of its own. */
	const NOW = 5_000;
	const COMPLETE = { goal: "g", acceptance: "a", scopeOut: "s", verify: "bun run check" };
	/** A card in plan whose contract the lead approved, or one the person did. */
	const approved = (by: Actor = OTHER) =>
		card({
			lane: "plan",
			contract: {
				...COMPLETE,
				approved: { ...signMark(by), at: 1, evidence: promiseEvidence({ contract: COMPLETE }) },
			},
		});
	const tell = (target: Card, notice: "approve" | "review", actor: Actor) =>
		announced(target, { kind: "announced", notice }, actor, NOW);
	const refused = (text: string) => ({ error: expect.stringContaining(text) });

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
		expect(tell(approved(), "approve", PEER)).toMatchObject(refused("to announce"));
		expect(tell(approved(personActor()), "approve", OTHER)).toMatchObject(refused("to announce"));
		expect(tell(approved(personActor()), "approve", personActor())).toMatchObject({ changed: true });
	});

	test("refuses a gate nobody signed, and the other gate's sign", () => {
		expect(tell(card({ lane: "plan" }), "approve", OTHER)).toMatchObject(refused("has no approval to announce"));
		expect(tell(approved(), "review", OTHER)).toMatchObject(refused("has no spot-check to announce"));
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
			review: { by: OTHER.label, at: 2, evidence: promiseEvidence({}) },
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
});

describe("a waived spot-check", () => {
	/** A board whose file grants the pen the waiver; the fixtures' own board grants nothing. */
	const WAIVING: BoardConfig = { ...CONFIG, waiver: "lead" };
	const RUN = { cmd: VERIFY, exit: 0, at: NOW };
	/** A card executing with its contract itself delegated under the board's grant. */
	const allowing = () => {
		const plan = stepOf(
			claimed(CORE),
			{ kind: "contract", artifact: proved("plans/webhook.md"), ...CONTRACT, verify: VERIFY, waiver: "lead" },
			CORE,
			WAIVING,
		);
		const askedFor = stepOf(plan, { kind: "present", sign: "approve", artifact: provedFor(plan) }, CORE, WAIVING);
		const approvedCard = stepOf(askedFor, { kind: "approve", artifact: provedFor(plan) }, PERSON, WAIVING);
		return executing(approvedCard);
	};
	/** A card executing with its run presented, which is what a waiver answers. */
	const asked = () => presentedReview(allowing(), RUN);
	const waive = (from = asked(), actor = LEAD, config: BoardConfig = WAIVING) =>
		stepOf(from, { kind: "review", override: "the merge is the proof" }, actor, config);

	test("closes an executing card with a reason, and says which office answered", () => {
		const card = waive();
		expect(card.review).toMatchObject({ byInstruction: "the merge is the proof", authority: "lead" });
		// No run rides a waiver: the merge proof is what vouches for a tree nobody looked at.
		expect(card.review?.verified).toBeUndefined();
		expect(spotCheckRefusal(card)).toBeUndefined();
		// The ask survives the excuse, which is what lets the person's look replace it below.
		expect(card.contract?.request?.verified).toEqual(RUN);
	});

	test("stops speaking when the promise changes, tells the pen to waive it again, and accepts that waiver", () => {
		const card = waive();
		const contract = card.contract;
		if (contract === undefined) throw new Error("the fixture's executing card carries a contract");
		const changed: Card = { ...card, contract: { ...contract, goal: "a different promise" } };
		expect(spotCheckRefusal(changed)).toContain("changed since it was waived");
		expect(spotCheckRefusal(changed)).toContain("waive it again");
		const again = stepOf(changed, { kind: "review", override: "the merge is still the proof" }, LEAD, WAIVING);
		expect(again.review?.byInstruction).toBe("the merge is still the proof");
		expect(spotCheckRefusal(again)).toBeUndefined();
	});

	test("a same-actor real review replaces the waiver it made", () => {
		const looked = stepOf(waive(), { kind: "review" }, LEAD, WAIVING);
		expect(looked.review?.byInstruction).toBeUndefined();
		expect(looked.review?.verified).toEqual(RUN);
		expect(looked.contract?.request).toBeUndefined();
	});

	test("needs the grant, and needs an execution to close", () => {
		expect(
			refusal(applyOp(asked(), { kind: "review", override: "why" }, LEAD, NOW, boardOf(asked()), CONFIG)),
		).toContain("`team.pen.waiver`");
		// A plan card has no execution, so there is nothing to excuse: the lane answers before the grant.
		const planning = presentedApproval(written());
		expect(refusal(applyOp(planning, { kind: "review", override: "why" }, LEAD, NOW, boardOf(planning), WAIVING))).toBe(
			"#4 is in plan; a waiver closes an execution, and this card has none.",
		);
		// An execution nobody presented has no run to waive: the grant is not a licence to close work no
		// command touched, which #1274 made visible as a state and this keeps as a refusal.
		expect(
			refusal(applyOp(allowing(), { kind: "review", override: "why" }, LEAD, NOW, boardOf(allowing()), WAIVING)),
		).toContain("has nothing presented");
	});

	test("a person's real review replaces it, and the record stops being an instruction", () => {
		const waived = waive();
		const looked = stepOf(waived, { kind: "review" }, PERSON);
		expect(looked.review).toMatchObject({ person: true, authority: "person" });
		expect(looked.review?.byInstruction).toBeUndefined();
		// The run it answers is the presentation's, still standing after the waiver.
		expect(looked.review?.verified).toEqual(RUN);
	});

	test("opens a finished card to a look it was closed without", () => {
		// The lane rule: a done card is history, unless its only record is a waiver — then a look beats
		// an excuse, and the refusal it does get is about the run, not about the lane.
		const done = finished();
		const record = done.review;
		if (record === undefined) throw new Error("the fixture's finished card carries a sign");
		const waived: Card = {
			...done,
			review: { ...record, byInstruction: "closed on my word", by: LEAD.label, person: undefined, authority: "lead" },
		};
		const answer = refusal(applyOp(waived, { kind: "review" }, PERSON, NOW, boardOf(waived)));
		expect(answer).not.toContain("is done");
	});

	test("lets a reviewer answer a done card left with only a waiver, using the standing request", () => {
		const waived = { ...waive(), lane: "done" as const };
		const looked = stepOf(waived, { kind: "review" }, OTHER, WAIVING);
		expect(looked.review).toMatchObject({ by: OTHER.label, authority: "reviewer" });
		expect(looked.contract?.request).toBeUndefined();
	});
});
