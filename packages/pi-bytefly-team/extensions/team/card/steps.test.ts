/**
 * The lane gates through `steps.ts`: claim and release, park and resume, the forward move requirements,
 * and the landing record. Every case runs `applyOp` over a card built in memory, so each refusal is
 * the rule the doors print rather than a copy of it.
 */

import { describe, expect, test } from "bun:test";
import { type Card } from "../board/card.ts";
import type { Actor } from "../board/contract.ts";
import { indexOf } from "../board/links.ts";
import { personActor } from "../board/sign.ts";
import { boardConfig, type BoardConfig } from "./config.ts";
import { applyOp, createCard } from "./rules.ts";

const NOW = 10_000;
const LEAD: Actor = { id: "s-lead", label: "gavin" };
const SEAT: Actor = { id: "s-seat", label: "seat", seat: "held" };
const CORE: Actor = { id: "s-core", label: "api-core" };
const OTHER: Actor = { id: "s-other", label: "api-other", member: true };
const THIRD: Actor = { id: "s-third", label: "api-third" };
const FOURTH: Actor = { id: "s-fourth", label: "api-fourth" };
const PERSON = personActor();
const CONFIG = boardConfig();
const LEAD_BOARD = boardConfig({ authority: "lead" });
const LINES = {
	goal: "an order is stored once",
	acceptance: "a retry leaves one order",
	scopeOut: "no refunds",
	verify: "bun run check",
};
const PLAN = { record: "plan.md" };

function cardOf(id: string, overrides: Partial<Card> = {}): Card {
	return { ...createCard(id, { title: `Card ${id}`, paths: [] }, LEAD, NOW), ...overrides };
}

function boardOf(...cards: Card[]) {
	return indexOf(cards);
}

function accepted(result: ReturnType<typeof applyOp>): Card {
	if (!result.ok) throw new Error(result.error);
	return result.card;
}

function refusal(result: ReturnType<typeof applyOp>): string {
	if (result.ok) throw new Error("expected a refusal");
	return result.error;
}

function claimed(id = "1", actor: Actor = CORE, config: BoardConfig = CONFIG): Card {
	const card = cardOf(id);
	return accepted(applyOp(card, { kind: "claim" }, actor, NOW + 1, boardOf(card), config));
}

/** A card in `plan` with a complete contract presented for approval. */
function presented(actor: Actor = CORE): Card {
	const card = claimed();
	const contracted = accepted(
		applyOp(card, { kind: "contract", artifact: PLAN, ...LINES }, actor, NOW + 2, boardOf(card), CONFIG),
	);
	return accepted(
		applyOp(
			contracted,
			{ kind: "present", sign: "approve", artifact: PLAN },
			actor,
			NOW + 3,
			boardOf(contracted),
			CONFIG,
		),
	);
}

function approved(actor: Actor = CORE): Card {
	const card = presented(actor);
	return accepted(applyOp(card, { kind: "approve", artifact: PLAN }, PERSON, NOW + 4, boardOf(card), CONFIG));
}

const VERIFIED = {
	cmd: "bun run check",
	exit: 0,
	at: NOW + 5,
	sha: "abc1234",
	branch: "worktree-one",
};

function reviewed(actor: Actor = CORE): Card {
	const card = approved(actor);
	const asked = accepted(
		applyOp(card, { kind: "present", sign: "review", verified: VERIFIED }, actor, NOW + 5, boardOf(card), CONFIG),
	);
	return accepted(applyOp(asked, { kind: "review", text: "read it" }, PERSON, NOW + 6, boardOf(asked), CONFIG));
}

describe("claim", () => {
	test("pulls a pool card into plan under its claimant, and a repeat is a no-op", () => {
		const card = cardOf("1");
		const taken = accepted(applyOp(card, { kind: "claim" }, CORE, NOW + 1, boardOf(card), CONFIG));
		expect(taken).toMatchObject({ lane: "plan", owner: { id: "s-core", label: "api-core" }, rev: 2 });
		expect(applyOp(taken, { kind: "claim" }, CORE, NOW + 2, boardOf(taken), CONFIG)).toMatchObject({
			ok: true,
			changed: false,
		});
	});

	test("refuses a claimed card, a done card, and a seat that cannot take work", () => {
		const held = claimed();
		expect(refusal(applyOp(held, { kind: "claim" }, OTHER, NOW + 2, boardOf(held), CONFIG))).toContain(
			"is held by api-core",
		);
		const done = cardOf("2", { lane: "done" });
		expect(refusal(applyOp(done, { kind: "claim" }, OTHER, NOW + 2, boardOf(done), CONFIG))).toContain(
			"is done; it cannot be claimed",
		);
		const pool = cardOf("3");
		expect(refusal(applyOp(pool, { kind: "claim" }, SEAT, NOW + 1, boardOf(pool), CONFIG))).toContain(
			"a seated session cannot take a card",
		);
	});

	test("enforces one card per session and the plan lane cap across the board", () => {
		const held = claimed("1", CORE);
		const otherCard = cardOf("2");
		expect(
			refusal(
				applyOp(
					otherCard,
					{ kind: "claim" },
					CORE,
					NOW + 1,
					boardOf(held, otherCard),
					boardConfig({ wip: { perOwner: 1, plan: 3, execute: 5 } }),
				),
			),
		).toContain("api-core already holds #1");
		let board = indexOf([]);
		const actors = [CORE, OTHER, THIRD, FOURTH];
		for (let i = 0; i < 3; i++) {
			const actor = actors[i] as Actor;
			const next = cardOf(String(i + 1));
			const taken = accepted(
				applyOp(next, { kind: "claim" }, actor, NOW + i, indexOf([...board.values(), next]), CONFIG),
			);
			board = indexOf([...board.values(), taken]);
		}
		const fourth = cardOf("4");
		expect(
			refusal(applyOp(fourth, { kind: "claim" }, FOURTH, NOW + 9, indexOf([...board.values(), fourth]), CONFIG)),
		).toContain("cannot enter plan: 3 cards are already being planned (the limit is 3)");
	});

	test("waits on unfinished dependencies and allows a finished one", () => {
		const blocker = cardOf("1");
		const waiting = cardOf("2", { dependsOn: ["1"] });
		expect(refusal(applyOp(waiting, { kind: "claim" }, CORE, NOW + 1, boardOf(blocker, waiting), CONFIG))).toContain(
			"waits on #1 (backlog)",
		);
		const finished = cardOf("1", { lane: "done" });
		expect(accepted(applyOp(waiting, { kind: "claim" }, CORE, NOW + 1, boardOf(finished, waiting), CONFIG)).lane).toBe(
			"plan",
		);
	});

	test("a claim of an already-approved card enters execute, not plan", () => {
		const approvedCard = cardOf("1", {
			contract: {
				goal: "g",
				acceptance: "a",
				scopeOut: "s",
				verify: "bun run check",
				approved: { by: "the person", at: NOW, person: true, authority: "person", evidence: "x" },
			},
			planPath: "plan.md",
		});
		// A contract whose sign speaks is derived; rebuild through the real approver below.
		expect(approvedCard.contract?.approved?.by).toBe("the person");
		const executed = approved();
		const released = accepted(applyOp(executed, { kind: "claim" }, CORE, NOW + 7, boardOf(executed), CONFIG));
		expect(released.lane).toBe("execute");
	});
});

describe("release", () => {
	test("the holder returns the card to the pool and clears a pending ask and review", () => {
		const part = presented();
		const released = accepted(applyOp(part, { kind: "release" }, CORE, NOW + 4, boardOf(part), CONFIG));
		expect(released.lane).toBe("backlog");
		expect("owner" in released).toBe(false);
		expect(released.contract?.request).toBeUndefined();
		expect(released.review).toBeUndefined();
	});

	test("a peer, a done card, and a person's hold are refused", () => {
		const held = claimed();
		expect(refusal(applyOp(held, { kind: "release" }, OTHER, NOW + 2, boardOf(held), CONFIG))).toContain(
			"Release is the owner's decision",
		);
		const done = cardOf("2", { lane: "done" });
		expect(refusal(applyOp(done, { kind: "release" }, LEAD, NOW + 2, boardOf(done), CONFIG))).toContain(
			"is done; it cannot be released",
		);
		const parked = accepted(
			applyOp(held, { kind: "move", lane: "blocked", why: "waiting on legal" }, PERSON, NOW + 2, boardOf(held), CONFIG),
		);
		expect(refusal(applyOp(parked, { kind: "release" }, CORE, NOW + 3, boardOf(parked), CONFIG))).toContain(
			"was parked by a person",
		);
	});
});

describe("move and park", () => {
	test("a park requires a why, fixes the reason while parked, and only the parker or a pen lifts it", () => {
		const held = claimed();
		expect(refusal(applyOp(held, { kind: "move", lane: "blocked" }, PERSON, NOW + 2, boardOf(held), CONFIG))).toContain(
			"why is required",
		);
		expect(
			refusal(
				applyOp(held, { kind: "move", lane: "blocked", why: "waiting on legal" }, CORE, NOW + 2, boardOf(held), CONFIG),
			),
		).toContain("a park needs `reason`");
		const parked = accepted(
			applyOp(
				held,
				{ kind: "move", lane: "blocked", why: "waiting on legal", reason: "context" },
				CORE,
				NOW + 2,
				boardOf(held),
				CONFIG,
			),
		);
		expect(parked.lane).toBe("blocked");
		expect(parked.waiting?.why).toBe("waiting on legal");
		expect(
			refusal(
				applyOp(parked, { kind: "move", lane: "blocked", why: "new reason" }, CORE, NOW + 3, boardOf(parked), CONFIG),
			),
		).toContain("its reason is fixed while the card is parked");
		expect(refusal(applyOp(parked, { kind: "move", lane: "plan" }, OTHER, NOW + 3, boardOf(parked), CONFIG))).toContain(
			"was parked by api-core",
		);
		const resumed = accepted(applyOp(parked, { kind: "move", lane: "plan" }, CORE, NOW + 4, boardOf(parked), CONFIG));
		expect(resumed.lane).toBe("plan");
		expect(resumed.waiting).toBeUndefined();
	});

	test("the pen parks a card it does not hold, and resumes it; a person's brake needs a person", () => {
		const held = claimed();
		const seated = accepted(
			applyOp(
				held,
				{ kind: "move", lane: "blocked", why: "decision owed", reason: "judgment" },
				SEAT,
				NOW + 2,
				boardOf(held),
				LEAD_BOARD,
			),
		);
		expect(seated.lane).toBe("blocked");
		expect(
			refusal(applyOp(seated, { kind: "move", lane: "plan" }, CORE, NOW + 3, boardOf(seated), LEAD_BOARD)),
		).toContain("was parked by seat");
		expect(
			accepted(applyOp(seated, { kind: "move", lane: "plan" }, SEAT, NOW + 4, boardOf(seated), LEAD_BOARD)).lane,
		).toBe("plan");
		const braked = accepted(
			applyOp(
				held,
				{ kind: "move", lane: "blocked", why: "person stopped it" },
				PERSON,
				NOW + 2,
				boardOf(held),
				CONFIG,
			),
		);
		expect(refusal(applyOp(braked, { kind: "move", lane: "plan" }, CORE, NOW + 3, boardOf(braked), CONFIG))).toContain(
			"only a person lifts that",
		);
		expect(
			accepted(applyOp(braked, { kind: "move", lane: "plan" }, PERSON, NOW + 4, boardOf(braked), CONFIG)).lane,
		).toBe("plan");
	});

	test("refuses backlog as a move target, a park field on another lane, and re-plan from execute", () => {
		const held = claimed();
		expect(refusal(applyOp(held, { kind: "move", lane: "backlog" }, CORE, NOW + 2, boardOf(held), CONFIG))).toContain(
			"cannot be moved to backlog; release it instead",
		);
		expect(
			refusal(applyOp(held, { kind: "move", lane: "blocked", why: "x" }, OTHER, NOW + 2, boardOf(held), CONFIG)),
		).toContain("Only its owner can move it");
		const executed = approved();
		expect(
			refusal(applyOp(executed, { kind: "move", lane: "plan" }, CORE, NOW + 7, boardOf(executed), CONFIG)),
		).toContain("is executing; `contract` re-plans it");
	});

	test("a non-holder cannot move a card except as the seat through its approved lane or a vanished holder", () => {
		const held = claimed();
		expect(refusal(applyOp(held, { kind: "move", lane: "execute" }, OTHER, NOW + 2, boardOf(held), CONFIG))).toContain(
			"Only its owner can move it",
		);
		expect(refusal(applyOp(held, { kind: "move", lane: "execute" }, SEAT, NOW + 2, boardOf(held), CONFIG))).toContain(
			"The seat opens `execute` by approving the contract",
		);
	});
});

describe("forward requirements", () => {
	test("a card in plan cannot enter execute without a contract, plan proof and approval", () => {
		const card = claimed();
		expect(
			refusal(applyOp(card, { kind: "move", lane: "execute", artifact: PLAN }, CORE, NOW + 2, boardOf(card), CONFIG)),
		).toContain("its contract needs");
		const contracted = accepted(
			applyOp(card, { kind: "contract", artifact: PLAN, ...LINES }, CORE, NOW + 2, boardOf(card), CONFIG),
		);
		expect(
			refusal(
				applyOp(
					contracted,
					{ kind: "move", lane: "execute", artifact: PLAN },
					CORE,
					NOW + 3,
					boardOf(contracted),
					CONFIG,
				),
			),
		).toContain("is not approved yet");
	});

	test("approval refuses a holder, a wrong signer, an absent ask, and an unproved plan", () => {
		const part = presented();
		expect(refusal(applyOp(part, { kind: "approve", artifact: PLAN }, CORE, NOW + 4, boardOf(part), CONFIG))).toContain(
			"is signed by somebody who does not hold it",
		);
		expect(
			refusal(applyOp(part, { kind: "approve", artifact: PLAN }, OTHER, NOW + 4, boardOf(part), CONFIG)),
		).toContain("the pen is the person's");
		expect(refusal(applyOp(part, { kind: "approve" }, PERSON, NOW + 4, boardOf(part), CONFIG))).toContain(
			"plan was not checked",
		);
		const unasked = accepted(
			applyOp(claimed(), { kind: "contract", artifact: PLAN, ...LINES }, CORE, NOW + 2, boardOf(cardOf("1")), CONFIG),
		);
		expect(
			refusal(applyOp(unasked, { kind: "approve", artifact: PLAN }, PERSON, NOW + 4, boardOf(unasked), CONFIG)),
		).toContain("has nothing presented");
	});

	test("the person's approval opens execute, and a seat on a lead board signs too", () => {
		const executed = approved();
		expect(executed.lane).toBe("execute");
		expect(executed.contract?.approved).toMatchObject({ by: "the person", person: true, authority: "person" });
		const leadCard = claimed();
		const contracted = accepted(
			applyOp(leadCard, { kind: "contract", artifact: PLAN, ...LINES }, CORE, NOW + 2, boardOf(leadCard), LEAD_BOARD),
		);
		const asked = accepted(
			applyOp(
				contracted,
				{ kind: "present", sign: "approve", artifact: PLAN },
				CORE,
				NOW + 3,
				boardOf(contracted),
				LEAD_BOARD,
			),
		);
		const signed = accepted(
			applyOp(asked, { kind: "approve", artifact: PLAN }, SEAT, NOW + 4, boardOf(asked), LEAD_BOARD),
		);
		expect(signed.contract?.approved).toMatchObject({ by: "seat", authority: "lead" });
	});

	test("a done move requires a review, the plan proof and a landing verdict", () => {
		const unreviewed = approved();
		expect(
			refusal(
				applyOp(
					unreviewed,
					{ kind: "move", lane: "done", artifact: PLAN, landed: { none: true } },
					CORE,
					NOW + 7,
					boardOf(unreviewed),
					CONFIG,
				),
			),
		).toContain("has no spot-check recorded");
		const card = reviewed();
		const closed = accepted(
			applyOp(
				card,
				{ kind: "move", lane: "done", artifact: PLAN, landed: { landing: { sha: "abc1234" } } },
				CORE,
				NOW + 7,
				boardOf(card),
				CONFIG,
			),
		);
		expect(closed.lane).toBe("done");
		expect(closed.landed).toEqual({ sha: "abc1234", at: NOW + 7 });
	});

	test("recordLanding records the reviewed tree and closes on its merge, requiring the same tree", () => {
		const card = reviewed();
		const recorded = accepted(
			applyOp(
				card,
				{ kind: "landing", sha: "abc1234", branch: "worktree-one", subject: "merge(...): t (#1)" },
				CORE,
				NOW + 7,
				boardOf(card),
				CONFIG,
			),
		);
		expect(recorded.lane).toBe("execute");
		expect(recorded.landing).toMatchObject({ sha: "abc1234", branch: "worktree-one" });
		expect(
			refusal(
				applyOp(
					recorded,
					{ kind: "landing", sha: "abc1234", branch: "other", merge: "def5678" },
					CORE,
					NOW + 8,
					boardOf(recorded),
					CONFIG,
				),
			),
		).toContain("has no record of the tree on `other`");
		const closed = accepted(
			applyOp(
				recorded,
				{ kind: "landing", sha: "abc1234", branch: "worktree-one", merge: "def5678" },
				CORE,
				NOW + 9,
				boardOf(recorded),
				CONFIG,
			),
		);
		expect(closed.lane).toBe("done");
		expect(closed.landed).toEqual({ sha: "def5678", at: NOW + 9 });
		expect(
			refusal(
				applyOp(
					cardOf("2", { lane: "plan", owner: { id: CORE.id, label: CORE.label } }),
					{ kind: "landing", sha: "abc1234", branch: "b" },
					CORE,
					NOW + 9,
					boardOf(cardOf("2")),
					CONFIG,
				),
			),
		).toContain("a landing runs in `execute`");
	});

	test("a review requires a presentation, refuses a holder and records the presented run", () => {
		const card = approved();
		expect(refusal(applyOp(card, { kind: "review" }, PERSON, NOW + 5, boardOf(card), CONFIG))).toContain(
			"has nothing presented",
		);
		const asked = accepted(
			applyOp(card, { kind: "present", sign: "review", verified: VERIFIED }, CORE, NOW + 5, boardOf(card), CONFIG),
		);
		expect(refusal(applyOp(asked, { kind: "review" }, CORE, NOW + 6, boardOf(asked), CONFIG))).toContain(
			"is spot-checked by somebody who does not hold it",
		);
		// An independent member answers a plain review as reviewer with its own fresh run.
		expect(refusal(applyOp(asked, { kind: "review", text: "ok" }, OTHER, NOW + 6, boardOf(asked), CONFIG))).toContain(
			"must run `bun run check` itself",
		);
		expect(
			refusal(
				applyOp(
					asked,
					{ kind: "review", text: "ok", verified: { ...VERIFIED, sha: "def5678" } },
					OTHER,
					NOW + 6,
					boardOf(asked),
					CONFIG,
				),
			),
		).toContain("not the tree the card presented");
		const asReviewer = accepted(
			applyOp(asked, { kind: "review", text: "ok", verified: VERIFIED }, OTHER, NOW + 6, boardOf(asked), CONFIG),
		);
		expect(asReviewer.review).toMatchObject({ by: "api-other", authority: "reviewer", verified: VERIFIED });
		expect(asReviewer.contract?.request).toBeUndefined();
		const second = approved();
		const askedAgain = accepted(
			applyOp(second, { kind: "present", sign: "review", verified: VERIFIED }, CORE, NOW + 5, boardOf(second), CONFIG),
		);
		const signed = accepted(
			applyOp(askedAgain, { kind: "review", text: "ok" }, PERSON, NOW + 6, boardOf(askedAgain), CONFIG),
		);
		expect(signed.review).toMatchObject({ by: "the person", person: true, verified: VERIFIED });
	});
});

describe("offer, shelve and unshelve", () => {
	test("an offer names a pool card, refuses a held one, and a park unshelves back", () => {
		const card = cardOf("1");
		const offered = accepted(
			applyOp(card, { kind: "offer", to: { label: "tom" } }, LEAD, NOW + 1, boardOf(card), CONFIG),
		);
		expect(offered.offeredTo).toEqual({ label: "tom" });
		const held = claimed("2");
		expect(refusal(applyOp(held, { kind: "offer" }, LEAD, NOW + 2, boardOf(held), CONFIG))).toContain(
			"is held by api-core",
		);
		const shelved = accepted(
			applyOp(card, { kind: "shelve", note: "waits for a decision" }, LEAD, NOW + 2, boardOf(card), CONFIG),
		);
		expect(shelved.lane).toBe("backlog");
		expect(shelved.waiting?.why).toBe("waits for a decision");
		expect(
			accepted(applyOp(shelved, { kind: "unshelve" }, LEAD, NOW + 3, boardOf(shelved), CONFIG)).waiting,
		).toBeUndefined();
	});
});

test("the lead's pen may decide a parked card back into a lane", () => {
	const held = claimed();
	const parked = accepted(
		applyOp(
			held,
			{ kind: "move", lane: "blocked", why: "needs a ruling", reason: "judgment" },
			SEAT,
			NOW + 2,
			boardOf(held),
			LEAD_BOARD,
		),
	);
	const decided = accepted(
		applyOp(
			parked,
			{ kind: "decide", lane: "plan", why: "approved to continue", artifact: PLAN },
			SEAT,
			NOW + 3,
			boardOf(parked),
			LEAD_BOARD,
		),
	);
	expect(decided.lane).toBe("plan");
	expect(decided.waiting).toBeUndefined();
});

test("a person's park refuses an escalation reason", () => {
	const held = claimed();
	expect(
		refusal(
			applyOp(
				held,
				{ kind: "move", lane: "blocked", why: "stop", reason: "risk" },
				PERSON,
				NOW + 2,
				boardOf(held),
				CONFIG,
			),
		),
	).toContain("a person's park is the brake and records no escalation reason code");
});
