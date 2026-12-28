/**
 * The gate ladder's pure judgments: the pen's hands, the move gate, the review gate, the spot-check
 * refusal and the reclaim rule. Every sentence is the one the doors print because the doors ask here.
 */

import { describe, expect, test } from "bun:test";
import { type Card, type CardOwner } from "../board/card.ts";
import { type Actor, SIGN_WORDS } from "../board/contract.ts";
import { landOwed, personActor, promiseEvidence, speaks } from "../board/sign.ts";
import { createCard } from "./rules.ts";
import {
	heldBy,
	heldState,
	holderRefusal,
	mayMove,
	missingSign,
	penRefusal,
	personBrake,
	reclaim,
	reviewGate,
	seatTakes,
	spotCheckRefusal,
} from "./lead.ts";

const NOW = 10_000;
const LEAD: Actor = { id: "s-lead", label: "gavin" };
const SEAT: Actor = { id: "s-seat", label: "seat", seat: "held" };
const CORE: Actor = { id: "s-core", label: "api-core" };
const OTHER: Actor = { id: "s-other", label: "api-other", member: true };
const PERSON = personActor();
const OWNER: CardOwner = { id: CORE.id, label: CORE.label };

function cardOf(overrides: Partial<Card> = {}): Card {
	return { ...createCard("1", { title: "One", paths: [] }, LEAD, NOW), ...overrides };
}

function holderOf(owner: CardOwner, state: "live" | "quiet" | "gone" | "absent") {
	return { owner, state } as const;
}

describe("penRefusal and holderRefusal", () => {
	test("the person always holds the pen; a seat holds it only on a lead board", () => {
		expect(penRefusal(PERSON, "person")).toBeUndefined();
		expect(penRefusal(PERSON, "lead")).toBeUndefined();
		expect(penRefusal(SEAT, "lead")).toBeUndefined();
		expect(penRefusal(SEAT, "person")).toContain("the pen is the person's");
		expect(penRefusal(LEAD, "person")).toContain("the pen is the person's");
		expect(penRefusal(OTHER, "person")).toContain("this session is api-other");
		expect(penRefusal(LEAD, "lead")).toContain("the pen is the seat's on this board");
	});

	test("a holder is always told its own card cannot be signed by it", () => {
		expect(holderRefusal("approve")).toBe(SIGN_WORDS.approve.holder);
		expect(holderRefusal("review")).toBe(SIGN_WORDS.review.holder);
		expect(seatTakes(SEAT)).toContain("a seated session cannot take a card");
		expect(seatTakes(CORE)).toBeUndefined();
	});
});

describe("mayMove", () => {
	test("the holder moves its own card; a peer is told whose it is", () => {
		const card = cardOf({ owner: OWNER });
		expect(mayMove(card, CORE, "blocked")).toBeUndefined();
		expect(mayMove(card, OTHER, "plan", undefined, undefined, "person")).toContain("Only its owner can move it");
		expect(mayMove(card, OTHER, "plan", undefined, "api-core", "person")).toContain(heldBy(card, "api-core"));
	});

	test("the seat may park and resume, but opens execute only by approving the contract", () => {
		const card = cardOf({ owner: OWNER });
		expect(mayMove(card, SEAT, "blocked", undefined, undefined, "lead")).toBeUndefined();
		expect(mayMove(card, SEAT, "execute", undefined, undefined, "lead")).toContain(
			"The seat opens `execute` by approving the contract",
		);
	});

	test("a park set by a session is lifted by that session or a pen; a person's park only by a person", () => {
		const parked = cardOf({
			owner: OWNER,
			lane: "blocked",
			waiting: { why: "waiting", by: CORE.label, at: NOW },
		});
		expect(mayMove(parked, OTHER, "plan", undefined, undefined, "person")).toContain(`was parked by ${CORE.label}`);
		expect(mayMove(parked, CORE, "plan", undefined, undefined, "person")).toBeUndefined();
		expect(mayMove(parked, SEAT, "plan", undefined, undefined, "lead")).toBeUndefined();
		const braked = cardOf({
			owner: OWNER,
			lane: "blocked",
			waiting: { why: "stop", by: PERSON.label, at: NOW, person: true },
		});
		expect(mayMove(braked, CORE, "plan", undefined, undefined, "person")).toBe(personBrake(braked));
		expect(mayMove(braked, PERSON, "plan", undefined, undefined, "person")).toBeUndefined();
		expect(mayMove(braked, SEAT, "plan", undefined, undefined, "lead")).toContain("only a person lifts that");
	});

	test("the seat closes a signed execute card only when the holder is gone or absent", () => {
		const card = cardOf({ owner: OWNER, lane: "execute", contract: { goal: "g", acceptance: "a", scopeOut: "s" } });
		expect(mayMove(card, SEAT, "done", holderOf(OWNER, "gone"), undefined, "lead")).toBeUndefined();
		expect(mayMove(card, SEAT, "done", holderOf(OWNER, "absent"), undefined, "lead")).toBeUndefined();
		expect(mayMove(card, SEAT, "done", holderOf(OWNER, "live"), undefined, "lead")).toContain(
			"The seat opens `execute` by approving the contract",
		);
		expect(
			mayMove(card, SEAT, "done", holderOf({ id: "s-rival", label: "rival" }, "gone"), undefined, "lead"),
		).toContain("The seat opens `execute` by approving the contract");
	});

	test("heldState binds a bus fact to the owner it was read for", () => {
		const card = cardOf({ owner: OWNER });
		expect(heldState(card, holderOf(OWNER, "quiet"))).toBe("quiet");
		expect(heldState(card, holderOf({ id: "s-rival", label: "rival" }, "gone"))).toBeUndefined();
		expect(heldState(card, undefined)).toBeUndefined();
		expect(heldState(cardOf(), holderOf(OWNER, "live"))).toBeUndefined();
	});
});

describe("reviewGate", () => {
	const executing = () =>
		cardOf({
			owner: OWNER,
			lane: "execute",
			contract: { goal: "g", acceptance: "a", scopeOut: "s", verify: "bun run check" },
		});

	test("refuses a card outside execute and a holder", () => {
		expect(reviewGate(cardOf({ owner: OWNER }), PERSON)).toMatchObject({
			error: expect.stringContaining("finished work is spot-checked in execute"),
		});
		expect(reviewGate(executing(), CORE)).toMatchObject({
			error: expect.stringContaining(SIGN_WORDS.review.holder),
		});
	});

	test("names the office that answers: the person, the seat, or a member reviewer", () => {
		expect(reviewGate(executing(), PERSON)).toEqual({ authority: "person" });
		expect(reviewGate(executing(), SEAT, undefined, undefined, "lead")).toEqual({ authority: "lead" });
		expect(reviewGate(executing(), OTHER, undefined, undefined, "person")).toEqual({ authority: "reviewer" });
		expect(reviewGate(executing(), { label: "anon" }, undefined, undefined, "person")).toMatchObject({
			error: expect.stringContaining("this session is anon"),
		});
	});

	test("refuses an unjoined session as an independent reviewer", () => {
		expect(
			reviewGate(executing(), { id: "s-unjoined", label: "unjoined" }, undefined, undefined, "person"),
		).toMatchObject({ error: expect.stringContaining("not on the round") });
	});

	test("refuses a note the card cannot keep", () => {
		expect(reviewGate(executing(), PERSON, "x".repeat(4001))).toMatchObject({
			error: expect.stringContaining("4001"),
		});
	});
});

describe("spotCheckRefusal and landOwed", () => {
	const contract = { goal: "g", acceptance: "a", scopeOut: "s", verify: "bun run check" };

	test("refuses a missing sign, a missing command, an unverified sign, and a stale sign", () => {
		const bare = cardOf({ owner: OWNER, contract });
		expect(spotCheckRefusal(bare)).toBe(missingSign(bare, "review"));
		const noCommand = cardOf({
			owner: OWNER,
			contract: { goal: "g", acceptance: "a", scopeOut: "s" },
			review: { by: "api-other", at: NOW },
		});
		expect(spotCheckRefusal(noCommand)).toContain("names no `verify` command");
		const unverified = cardOf({ owner: OWNER, contract, review: { by: "api-other", at: NOW } });
		expect(spotCheckRefusal(unverified)).toContain("carries no result");
		const card = cardOf({ owner: OWNER, contract, planPath: "plan.md" });
		const stale = cardOf({
			owner: OWNER,
			contract,
			planPath: "plan.md",
			review: {
				by: "api-other",
				at: NOW,
				evidence: "not-the-digest",
				verified: { cmd: "bun run check", exit: 0, at: NOW },
			},
		});
		expect(spotCheckRefusal(stale)).toContain("changed since its spot-check");
		const valid = cardOf({
			owner: OWNER,
			contract,
			planPath: "plan.md",
			review: {
				by: "api-other",
				at: NOW,
				evidence: promiseEvidence(card),
				verified: { cmd: "bun run check", exit: 0, at: NOW, sha: "abc1234", branch: "main", subject: "merge: x (#1)" },
			},
		});
		expect(spotCheckRefusal(valid)).toBeUndefined();
		expect(speaks(valid, "review")).toBeDefined();
	});

	test("a card owes a landing only while signed, unlanded and its run names sha, branch and subject", () => {
		const run = { cmd: "bun run check", exit: 0, at: NOW, sha: "abc1234", branch: "main", subject: "merge: x (#1)" };
		const base = cardOf({ owner: OWNER, lane: "execute", contract, planPath: "plan.md" });
		const signed = cardOf({
			...base,
			review: { by: "api-other", at: NOW, evidence: promiseEvidence(base), verified: run },
		});
		expect(landOwed(signed)).toBe(true);
		expect(landOwed({ ...signed, landed: { sha: "def5678", at: NOW } })).toBe(false);
		expect(
			landOwed({
				...signed,
				review: {
					by: "api-other",
					at: NOW,
					evidence: promiseEvidence(base),
					verified: { cmd: "bun run check", exit: 0, at: NOW },
				},
			}),
		).toBe(false);
	});
});

describe("reclaim", () => {
	test("the holder, the person and the seat take back; a peer only from a stopped session", () => {
		const card = cardOf({ owner: OWNER });
		expect(reclaim(card, CORE)).toMatchObject({ changed: true, fields: { lane: "backlog" } });
		expect((reclaim(card, CORE) as { notice?: string }).notice).toBeUndefined();
		const byPerson = reclaim(card, PERSON);
		expect(byPerson).toMatchObject({ changed: true, notice: "reclaim" });
		expect(reclaim(card, OTHER, holderOf(OWNER, "live"))).toMatchObject({
			error: expect.stringContaining("That session is running"),
		});
		expect(reclaim(card, OTHER, holderOf(OWNER, "quiet"))).toMatchObject({ changed: true, notice: "reclaim" });
		expect(reclaim(card, OTHER, holderOf(OWNER, "gone"))).toMatchObject({ changed: true });
		expect(reclaim(card, OTHER, holderOf(OWNER, "absent"))).toMatchObject({ error: expect.any(String) });
	});

	test("refuses a done card, an unowned card and a person's brake", () => {
		const done = cardOf({ owner: OWNER, lane: "done", landed: { sha: "abc1234", at: NOW } });
		expect(reclaim(done, PERSON)).toMatchObject({ error: expect.stringContaining("nothing to reclaim") });
		expect(reclaim(cardOf(), PERSON)).toMatchObject({ error: expect.stringContaining("has no owner to reclaim") });
		const braked = cardOf({
			owner: OWNER,
			lane: "blocked",
			waiting: { why: "stop", by: PERSON.label, at: NOW, person: true },
		});
		expect(reclaim(braked, PERSON)).toMatchObject({ error: expect.stringContaining("only a person lifts that") });
	});

	test("the signer's own reclaim withdraws their sign, a sweep and a third session keep it", () => {
		const card = cardOf({ owner: OWNER, review: { by: CORE.label, at: NOW } });
		const own = reclaim(card, CORE);
		expect((own as { fields: { review?: unknown } }).fields.review).toBeUndefined();
		const swept = reclaim(card, CORE, undefined, true);
		expect((swept as { fields: { review?: unknown } }).fields.review).toBeDefined();
		const bySeat = reclaim(card, SEAT);
		expect((bySeat as { fields: { review?: unknown } }).fields.review).toBeDefined();
	});
});
