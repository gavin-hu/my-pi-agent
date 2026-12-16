/**
 * The card lifecycle: who may do what, what a refusal says, and the gates that turn a
 * feature into a pull system.
 *
 * One table is the contract for the tool, the router, and the page, so these cases are the
 * whole authorisation story for a card: the lane matrix in `lanes.ts`, the two human gates
 * (an approved contract before `execute`, a spot-check before `done`), and the WIP limits
 * read from config. Every refusal is checked for its sentence as well as its state, because
 * the sentence is what a model retries against. The two signatures have their own suite,
 * `signs.test.ts`; the fixtures both share are `test/helpers/fixtures/board-rules.ts`.
 */

import { describe, expect, test } from "bun:test";
import { type Card, CARD_VERSION, MAX_LOG, MAX_NOTES, holds } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { PERSON_SIGN, promiseEvidence, speaks } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { boardConfig, type BoardConfig } from "./config.ts";
import { createCard } from "./rules.ts";
import {
	accepted,
	applyOp,
	approved,
	approveOf,
	boardOf,
	CONTRACT,
	claimed,
	CORE,
	created,
	DROPPED,
	doneOf,
	executing,
	LEAD,
	LEGACY_CONTRACT,
	mayOp,
	NOW,
	OTHER,
	PERSON,
	presentedApproval,
	proved,
	provedFor,
	pulled,
	ready,
	refusal,
	reviewed,
	stepOf,
	written,
} from "../../../../../test/helpers/fixtures/board-rules.ts";

describe("createCard", () => {
	test("is born in the backlog, unowned, at revision 1", () => {
		const card = created();
		expect(card).toMatchObject({ v: CARD_VERSION, id: "4", lane: "backlog", rev: 1, by: LEAD.label });
		expect("owner" in card).toBe(false);
		expect(card.createdAt).toBe(1_000);
		expect(card.log).toEqual([{ lane: "backlog", at: 1_000, by: LEAD.label }]);
	});

	test("takes the first note, attributed and stamped", () => {
		const card = createCard("4", { title: "T", paths: [], note: "from the page" }, LEAD, NOW);
		expect(card.notes).toEqual([{ by: LEAD.label, at: NOW, text: "from the page" }]);
	});
});

describe("claim", () => {
	test("pulls a backlog card into plan, owned by the claimer", () => {
		const card = claimed();
		expect(card).toMatchObject({ lane: "plan", owner: { id: CORE.id, label: CORE.label }, rev: 2, by: CORE.label });
		expect(card.updatedAt).toBe(NOW);
		expect(card.log?.at(-1)).toEqual({ lane: "plan", at: NOW, by: CORE.label });
	});

	test("records a label alone when the session has no id yet", () => {
		const card = stepOf(created(), { kind: "claim" }, { label: "ad-hoc" });
		expect(card.owner).toEqual({ label: "ad-hoc" });
	});

	test("already holding it is a no-op, not a second revision", () => {
		const card = claimed();
		const result = accepted(applyOp(card, { kind: "claim" }, CORE, NOW, boardOf(card)));
		expect(result.changed).toBe(false);
		expect(result.card.rev).toBe(card.rev);
	});

	test("refuses a card another session holds, naming it", () => {
		const card = claimed();
		const refused = refusal(applyOp(card, { kind: "claim" }, OTHER, NOW, boardOf(card)));
		expect(refused).toContain("#4 is held by billing-core.");
	});
	test("refuses a finished card", () => {
		const done = stepOf(reviewed(), doneOf(reviewed()), CORE);
		expect(refusal(applyOp(done, { kind: "claim" }, LEAD, NOW, boardOf(done)))).toBe(
			"#4 is done; it cannot be claimed.",
		);
	});

	test("refuses the pull when plan is full, and says how to make room", () => {
		const config: BoardConfig = boardConfig({ wip: { perOwner: 20, plan: 3, execute: 5 } });
		const full = [pulled("1", CORE), pulled("2", OTHER), pulled("3", DROPPED)];
		const pool = createCard("7", { title: "D", paths: [] }, LEAD, 1_000);
		expect(refusal(applyOp(pool, { kind: "claim" }, CORE, NOW, boardOf(...full, pool), config))).toBe(
			"#7 cannot enter plan: 3 cards are already being planned (the limit is 3); finish, block, or release one first.",
		);
	});

	test("an approved released card enters execute even when plan is full", () => {
		const card = stepOf(approved(), { kind: "release" }, CORE);
		const config: BoardConfig = boardConfig({ wip: { perOwner: 20, plan: 3, execute: 5 } });
		const full = [pulled("1", CORE), pulled("2", OTHER), pulled("3", DROPPED)];
		const claimed = accepted(
			applyOp(card, { kind: "claim", artifact: provedFor(card) }, OTHER, NOW, boardOf(...full, card), config),
		).card;
		expect(claimed.lane).toBe("execute");
	});

	test("an approved released card is refused when execute is full, though plan has room", () => {
		const card = stepOf(approved(), { kind: "release" }, CORE);
		const config: BoardConfig = boardConfig({ wip: { perOwner: 20, plan: 3, execute: 5 } });
		const full = ["1", "2", "3", "5", "6"].map((id) => ready(id, CORE));
		expect(
			refusal(applyOp(card, { kind: "claim", artifact: provedFor(card) }, OTHER, NOW, boardOf(...full, card), config)),
		).toBe(
			"#4 cannot enter execute: 5 cards are already executing (the limit is 5); finish, block, or release one first.",
		);
	});

	test("an approved released card still asks execute's contract and plan gates", () => {
		const released = stepOf(approved(), { kind: "release" }, CORE);
		const gone = { error: "the plan recorded for #4 is gone" };
		expect(refusal(applyOp(released, { kind: "claim", artifact: gone }, OTHER, NOW, boardOf(released)))).toBe(
			gone.error,
		);
		const contract = { ...LEGACY_CONTRACT };
		const legacy: Card = {
			...released,
			contract: {
				...contract,
				approved: {
					by: PERSON_SIGN,
					at: NOW,
					evidence: promiseEvidence({ contract, planPath: released.planPath }),
				},
			},
		};
		expect(
			refusal(applyOp(legacy, { kind: "claim", artifact: provedFor(legacy) }, OTHER, NOW, boardOf(legacy))),
		).toContain("missing: verify.");
	});

	test("a renamed session still holds its card, because the id decides", () => {
		const card = claimed();
		expect(holds(card, { id: CORE.id, label: "renamed-core" })).toBe(true);
		expect(holds(card, { id: "s-someone-else", label: CORE.label })).toBe(false);
	});

	test("a label decides when either side has no id", () => {
		const card = claimed({ label: "billing-core" });
		expect(holds(card, { label: "BILLING-CORE" })).toBe(true);
		expect(holds(card, { label: "billing-other" })).toBe(false);
	});
});

describe("a named offer", () => {
	test("records the peer it was addressed to, and no owner", () => {
		const created = createCard("4", { title: "T", paths: [] }, LEAD, 1_000);
		const card = accepted(applyOp(created, { kind: "offer", to: CORE }, LEAD, NOW, boardOf(created))).card;
		// The card stays in the pool: an offer is advice, so naming a peer changes the audience and never
		// the holder — the claim that accepts it is the peer's, or anybody else's.
		expect(card).toMatchObject({ lane: "backlog", offeredAt: NOW, offeredTo: { id: CORE.id, label: CORE.label } });
		expect(card.owner).toBeUndefined();
	});

	test("refuses a held card, naming the holder", () => {
		const card = claimed(CORE);
		expect(refusal(applyOp(card, { kind: "offer", to: OTHER }, LEAD, NOW, boardOf(card)))).toBe(
			"#4 is held by billing-core.",
		);
	});

	test("refuses a finished card", () => {
		const done = stepOf(reviewed(), doneOf(reviewed()), CORE);
		expect(refusal(applyOp(done, { kind: "offer", to: OTHER }, LEAD, NOW, boardOf(done)))).toBe(
			"#4 is done; it cannot be offered.",
		);
	});

	test("refuses the pull into a full plan lane", () => {
		const full = [pulled("1", CORE), pulled("2", OTHER), pulled("3", DROPPED)];
		const pool = createCard("9", { title: "D", paths: [] }, LEAD, 1_000);
		expect(refusal(applyOp(pool, { kind: "offer", to: CORE }, DROPPED, NOW, boardOf(...full, pool)))).toContain(
			"cannot be offered",
		);
	});

	test("an approved released card is offered when plan is full but execute has room", () => {
		const card = stepOf(approved(), { kind: "release" }, CORE);
		const config: BoardConfig = boardConfig({ wip: { perOwner: 20, plan: 3, execute: 5 } });
		const full = [pulled("1", CORE), pulled("2", OTHER), pulled("3", DROPPED)];
		expect(
			accepted(applyOp(card, { kind: "offer", artifact: provedFor(card) }, LEAD, NOW, boardOf(...full, card), config))
				.changed,
		).toBe(true);
	});

	test("an approved released card is refused an offer when execute is full, though plan has room", () => {
		const card = stepOf(approved(), { kind: "release" }, CORE);
		const config: BoardConfig = boardConfig({ wip: { perOwner: 20, plan: 3, execute: 5 } });
		const full = ["1", "2", "3", "5", "6"].map((id) => ready(id, CORE));
		expect(
			refusal(applyOp(card, { kind: "offer", artifact: provedFor(card) }, LEAD, NOW, boardOf(...full, card), config)),
		).toBe(
			"#4 cannot be offered: 5 cards are already executing (the limit is 5); finish, block, or release one first.",
		);
	});

	test("an approved released card asks execute's contract and plan gates when offered", () => {
		const released = stepOf(approved(), { kind: "release" }, CORE);
		const gone = { error: "the plan recorded for #4 is gone" };
		expect(refusal(applyOp(released, { kind: "offer", artifact: gone }, LEAD, NOW, boardOf(released)))).toBe(
			gone.error,
		);
		const contract = { ...LEGACY_CONTRACT };
		const legacy: Card = {
			...released,
			contract: {
				...contract,
				approved: {
					by: PERSON_SIGN,
					at: NOW,
					evidence: promiseEvidence({ contract, planPath: released.planPath }),
				},
			},
		};
		expect(
			refusal(applyOp(legacy, { kind: "offer", artifact: provedFor(legacy) }, LEAD, NOW, boardOf(legacy))),
		).toContain("missing: verify.");
	});
});

describe("release", () => {
	test("release returns a card to the backlog with no owner", () => {
		const card = claimed();
		const back = stepOf(card, { kind: "release" }, CORE);
		expect(back.lane).toBe("backlog");
		expect("owner" in back).toBe(false);
	});

	test("release keeps the contract and its approval: the plan did not change", () => {
		const card = approved();
		const back = stepOf(card, { kind: "release" }, CORE);
		expect(back.contract).toMatchObject({ ...CONTRACT, approved: { by: PERSON_SIGN, at: NOW } });
	});

	test("release from execute clears the spot-check, which was about finished work", () => {
		const card = reviewed();
		const back = stepOf(card, { kind: "release" }, CORE);
		expect("review" in back).toBe(false);
	});

	test("release refuses a card nobody holds, and a finished one", () => {
		const pool = created();
		expect(refusal(applyOp(pool, { kind: "release" }, CORE, NOW, boardOf(pool)))).toBe("#4 is not claimed.");
		const done = stepOf(reviewed(), doneOf(reviewed()), CORE);
		expect(refusal(applyOp(done, { kind: "release" }, CORE, NOW, boardOf(done)))).toBe(
			"#4 is done; it cannot be released.",
		);
	});
});

describe("the contract", () => {
	test("records the plan file and the three lines in one write", () => {
		const card = written();
		expect(card.planPath).toBe("plans/webhook.md");
		expect(card.contract).toMatchObject(CONTRACT);
		expect(card.lane).toBe("plan");
	});

	test("a different plan stops the approval speaking, because the sign named an artifact", () => {
		const card = approved();
		const repointed = stepOf(card, { kind: "contract", artifact: proved("plans/other.md"), ...CONTRACT }, CORE);
		expect(repointed.planPath).toBe("plans/other.md");
		expect(repointed.contract?.approved).toEqual(card.contract?.approved);
		expect(speaks(repointed, "approve")).toBeUndefined();
		expect(repointed.contract?.goal).toBe(CONTRACT.goal);
	});

	test("a changed line stops the approval speaking, because the sign named a wording", () => {
		const card = approved();
		const reworded = stepOf(card, { kind: "contract", artifact: proved(), scopeOut: "no refunds" }, CORE);
		expect(reworded.contract?.scopeOut).toBe("no refunds");
		expect(reworded.contract?.approved).toEqual(card.contract?.approved);
		expect(speaks(reworded, "approve")).toBeUndefined();
	});

	test("re-writing the same lines is a no-op", () => {
		const card = written();
		const same = accepted(
			applyOp(card, { kind: "contract", artifact: proved(), ...CONTRACT }, CORE, NOW, boardOf(card)),
		);
		expect(same.changed).toBe(false);
	});

	test("refuses a contract with no plan, naming where the path comes from", () => {
		const card = claimed();
		expect(refusal(applyOp(card, { kind: "contract", ...CONTRACT }, CORE, NOW, boardOf(card)))).toBe(
			"contract needs the plan file #4 is executed against: pass `path` as `plan` action `write` returned it.",
		);
	});

	test("refuses a lane other than plan, and a session that does not hold it", () => {
		const pool = created();
		expect(
			refusal(applyOp(pool, { kind: "contract", artifact: proved(), ...CONTRACT }, LEAD, NOW, boardOf(pool))),
		).toBe("#4 is in backlog; its contract is written in plan or execute.");
		const card = claimed();
		expect(
			refusal(applyOp(card, { kind: "contract", ...CONTRACT, artifact: proved("p.md") }, OTHER, NOW, boardOf(card))),
		).toBe("#4 is held by billing-core. Only its owner records a plan.");
	});

	test("holds each line to one line", () => {
		const card = claimed();
		// A line is flattened at the boundary: a goal that arrives with a newline is stored as
		// the one line a row and a dialog rung can hold. The cap is the same boundary's, and
		// `contract.test.ts` and `refusal-order.test.ts` own that sentence.
		const multi = accepted(
			applyOp(card, { kind: "contract", artifact: proved(), goal: "two\nlines" }, CORE, NOW, boardOf(card)),
		).card;
		expect(multi.contract?.goal).toBe("two lines");
	});
});

describe("move", () => {
	test("plan to execute needs a complete and approved contract", () => {
		const written = stepOf(claimed(), { kind: "contract", artifact: proved("p.md"), goal: "G" }, CORE);
		expect(
			refusal(
				applyOp(written, { kind: "move", lane: "execute", artifact: provedFor(written) }, CORE, NOW, boardOf(written)),
			),
		).toContain("missing: acceptance, scopeOut, verify.");
		const complete = approved();
		// The sign is the gate and the holder walks it (#1133): a peer is refused, and so is the seat — the
		// lane is the holder's whatever the pen approved. `lead-move.test.ts` holds the seat's sentence.
		const opening = { kind: "move", lane: "execute", artifact: provedFor(complete) } as const;
		expect(refusal(applyOp(complete, opening, OTHER, NOW, boardOf(complete)))).toBe(
			"#4 is held by billing-core. Only its owner can move it.",
		);
		expect(refusal(applyOp(complete, opening, LEAD, NOW, boardOf(complete)))).toContain("moving it stays the holder's");
		expect(stepOf(complete, opening, CORE).lane).toBe("execute");
	});

	test("an approval refuses a proof that belongs to another recorded path", () => {
		const card = presentedApproval(written());
		const elsewhere = { record: "plans/other.md" };
		expect(refusal(applyOp(card, { kind: "approve", artifact: elsewhere }, PERSON, NOW, boardOf(card)))).toBe(
			"#4's plan changed while it was being read; record it with `contract`.",
		);
	});

	test("an approval refuses a caller that recorded a plan but did not prove it", () => {
		const card = presentedApproval(written());
		expect(refusal(applyOp(card, { kind: "approve" }, PERSON, NOW, boardOf(card)))).toBe(
			"#4's plan was not checked; record it with `contract`.",
		);
	});

	test("plan to execute refuses an approved contract that is not there yet", () => {
		const card = written(CORE);
		expect(
			refusal(applyOp(card, { kind: "move", lane: "execute", artifact: provedFor(card) }, CORE, NOW, boardOf(card))),
		).toBe(
			"#4 is in plan; its contract is not approved yet. `card` action `present` asks, and the pen signs it: `/board sign 4`, or `card sign 4` on a `lead` board.",
		);
	});

	test("execute to done needs a spot-check and a recorded plan", () => {
		const card = executing();
		expect(refusal(applyOp(card, doneOf(card), CORE, NOW, boardOf(card)))).toBe(
			"#4 has no spot-check recorded: `card` action `present` presents the run, and the pen signs it: `/board sign 4`, or `card sign 4` on a `lead` board.",
		);
		const checked = reviewed();
		const noPlan = { ...checked, planPath: undefined } as Card;
		expect(refusal(applyOp(noPlan, doneOf(noPlan), CORE, NOW, boardOf(noPlan)))).toBe(
			"#4 has no plan recorded; record it with `contract`.",
		);
		expect(stepOf(checked, doneOf(checked), CORE).lane).toBe("done");
	});

	test("a card in plan cannot close without a spot-check", () => {
		const card = written();
		expect(refusal(applyOp(card, doneOf(card), CORE, NOW, boardOf(card)))).toContain("no spot-check recorded");
	});

	test("a park records its reason, and marks who and when", () => {
		const card = executing();
		const blocked = stepOf(card, { kind: "move", lane: "blocked", why: "legal signs" }, CORE);
		expect(blocked).toMatchObject({ lane: "blocked", waiting: { why: "legal signs", by: CORE.label, at: NOW } });
	});

	test("a parked plan card resumes to plan, and a parked executing card to execute", () => {
		// Parked from `plan`: the contract gate still stands in front of `execute`, so the way back is
		// planning — a card resumes in the lane its own facts allow.
		const planned = stepOf(claimed(), { kind: "move", lane: "blocked", why: "parked" }, CORE);
		expect(
			refusal(
				applyOp(planned, { kind: "move", lane: "execute", artifact: provedFor(planned) }, CORE, NOW, boardOf(planned)),
			),
		).toContain("missing: goal, acceptance, scopeOut, verify.");
		expect(stepOf(planned, { kind: "move", lane: "plan" }, CORE).lane).toBe("plan");
		// Parked from `execute`: it already carries the contract and its approval, so it resumes there.
		const parked = stepOf(executing(), { kind: "move", lane: "blocked", why: "parked" }, CORE);
		expect(stepOf(parked, { kind: "move", lane: "execute", artifact: provedFor(parked) }, CORE).lane).toBe("execute");
	});

	test("a spot-check survives a park, and `resign` is what drops one", () => {
		// A park says what the card waits on and changes no agreement the run signed, so a resume still
		// carries its spot-check; the run a moved trunk outgrew is superseded by `resign` alone.
		const parked = stepOf(reviewed(), { kind: "move", lane: "blocked", why: "parked" }, CORE);
		expect(parked.review).toEqual(reviewed().review);
		const resumed = stepOf(parked, { kind: "move", lane: "execute", artifact: provedFor(parked) }, CORE);
		const resigned = stepOf(resumed, { kind: "resign" }, CORE);
		expect("review" in resigned).toBe(false);
	});

	test("a blocked card resumes in execute, and its block is cleared on the way", () => {
		const parked = stepOf(executing(), { kind: "move", lane: "blocked", why: "a link" }, CORE);
		const resumed = stepOf(parked, { kind: "move", lane: "execute", artifact: provedFor(parked) }, CORE);
		expect(resumed.lane).toBe("execute");
		expect("waiting" in resumed).toBe(false);
		// The transition that parked it keeps what it was: the present record is deleted, the
		// history is not, so "why did this sit" survives the resume.
		expect(resumed.log?.find((entry) => entry.lane === "blocked")?.waiting?.why).toBe("a link");
	});

	test("a block lives only in the blocked lane: leaving it clears the record", () => {
		const parked = stepOf(executing(), { kind: "move", lane: "blocked", why: "legal" }, CORE);
		// Release and reclaim are the two routes back to the pool, and neither may carry a block
		// into a lane that does not have one. The log keeps what the park was.
		for (const [op, actor] of [
			[{ kind: "release" }, CORE],
			[{ kind: "reclaim" }, LEAD],
		] as const) {
			const back = stepOf(parked, op, actor);
			expect(back.lane).toBe("backlog");
			expect("waiting" in back).toBe(false);
			expect(back.log?.find((entry) => entry.lane === "blocked")?.waiting?.why).toBe("legal");
		}
		// And a claim out of the pool starts clean, so an executing card never reads a park.
		const released = stepOf(parked, { kind: "release" }, CORE);
		const reclaimed = stepOf(released, { kind: "claim", artifact: provedFor(released) }, CORE);
		// A released card keeps its contract and approval, so taking it back opens `execute` by derivation.
		expect(reclaimed.lane).toBe("execute");
		expect("waiting" in reclaimed).toBe(false);
	});

	test("a resume into a full lane says what a blocked card can do about it", () => {
		const config: BoardConfig = boardConfig({ wip: { perOwner: 20, plan: 3, execute: 5 } });
		// A park frees a slot rather than reserving one, so the lane can refill while it waits.
		const parked = stepOf(claimed(), { kind: "move", lane: "blocked", why: "legal" }, CORE);
		const full = [pulled("1", CORE), pulled("2", OTHER), pulled("3", DROPPED)];
		expect(refusal(applyOp(parked, { kind: "move", lane: "plan" }, CORE, NOW, boardOf(...full, parked), config))).toBe(
			"#4 cannot enter plan: 3 cards are already being planned (the limit is 3); wait for a slot, or release it back to the pool.",
		);
	});

	test("a park is recorded by a move to blocked, and nowhere else", () => {
		const card = approved();
		expect(refusal(applyOp(card, { kind: "move", lane: "execute", why: "legal" }, CORE, NOW, boardOf(card)))).toBe(
			"a park is recorded by a move to blocked, not to execute.",
		);
	});

	test("a reason is fixed while the card is parked, and the refusal says how to change it", () => {
		const parked = stepOf(executing(), { kind: "move", lane: "blocked", why: "legal" }, CORE);
		expect(refusal(applyOp(parked, { kind: "move", lane: "blocked", why: "a link" }, CORE, NOW, boardOf(parked)))).toBe(
			"#4 is parked; its reason is fixed while the card is parked — resume it, then park it again with the new sentence.",
		);
	});

	test("a spot-check survives a park, so the resume is the run's own", () => {
		const parked = stepOf(reviewed(), { kind: "move", lane: "blocked", why: "parked" }, CORE);
		expect(parked.review).toEqual(reviewed().review);
		// The lane a resume lands in carries the run it landed with: closing asks for the run `resign`
		// drops, and never for a park to launder one away.
		const resumed = stepOf(parked, { kind: "move", lane: "execute", artifact: provedFor(parked) }, CORE);
		expect(resumed.review).toEqual(reviewed().review);
	});

	test("contract re-plans an executing card when a line changed, by arithmetic", () => {
		const card = reviewed();
		const changed = stepOf(
			card,
			{ kind: "contract", artifact: provedFor(card), ...CONTRACT, scopeOut: "no refunds" },
			CORE,
		);
		expect(changed.lane).toBe("plan");
		expect(speaks(changed, "approve")).toBeUndefined();
		expect("review" in changed).toBe(false);
	});

	test("execute to done keeps the spot-check that let it through", () => {
		// `done` is the lane the sign is evidence for, and `review` refuses a finished card, so a
		// move that cleared it left the finished card's record telling nobody who had checked it.
		const card = reviewed();
		const finished = stepOf(card, doneOf(card), CORE);
		expect(finished.lane).toBe("done");
		expect(finished.review).toEqual(card.review);
	});

	test("refuses the backlog as a target, an unclaimed card, a card held by another, and a finished one", () => {
		const card = executing();
		expect(refusal(applyOp(card, { kind: "move", lane: "backlog" }, CORE, NOW, boardOf(card)))).toBe(
			"#4 cannot be moved to backlog; release it instead.",
		);
		const pool = created();
		expect(refusal(applyOp(pool, { kind: "move", lane: "plan" }, CORE, NOW, boardOf(pool)))).toBe(
			"#4 is unclaimed; claim it before moving it to plan.",
		);
		expect(refusal(applyOp(card, doneOf(card), OTHER, NOW, boardOf(card)))).toBe(
			"#4 is held by billing-core. Only its owner can move it.",
		);
		const done = stepOf(reviewed(), doneOf(reviewed()), CORE);
		expect(
			refusal(applyOp(done, { kind: "move", lane: "execute", artifact: provedFor(done) }, CORE, NOW, boardOf(done))),
		).toBe("#4 is done; it cannot be moved.");
	});

	test("the same lane again is a no-op", () => {
		const card = executing();
		expect(
			accepted(applyOp(card, { kind: "move", lane: "execute", artifact: provedFor(card) }, CORE, NOW, boardOf(card)))
				.changed,
		).toBe(false);
	});

	test("an approval refuses a full execute lane", () => {
		const full = ["1", "2", "3", "4", "5"].map((id) => ready(id, CORE));
		const base = stepOf(pulled("9", CORE), { kind: "contract", artifact: proved("plans/9.md"), ...CONTRACT }, CORE);
		const queued = presentedApproval(base);
		const config: BoardConfig = boardConfig({ wip: { perOwner: 20, plan: 3, execute: 5 } });
		expect(refusal(applyOp(queued, approveOf(queued), PERSON, NOW, boardOf(...full, queued), config))).toBe(
			"#9 cannot enter execute: 5 cards are already executing (the limit is 5); finish, block, or release one first.",
		);
	});

	test("an unfinished dependency gates the approval and the close, not planning", () => {
		const blocker = ready("1", OTHER);
		const base = stepOf(pulled("2", CORE), { kind: "contract", artifact: proved("plans/2.md"), ...CONTRACT }, CORE);
		const waiting = { ...presentedApproval(base), dependsOn: [blocker.id] };
		// Planning a card that waits is allowed: the contract is what the wait is read against.
		expect(refusal(applyOp(waiting, approveOf(waiting), PERSON, NOW, boardOf(blocker, waiting)))).toContain("waits on");
		// Finishing is the other question the link answers: work that starts late cannot close
		// first, and a link recorded while the card was already executing is the way in.
		const finished = { ...reviewed(), dependsOn: [blocker.id] };
		expect(refusal(applyOp(finished, doneOf(finished), CORE, NOW, boardOf(blocker, finished)))).toBe(
			"#4 waits on #1 (execute).",
		);
	});
});

describe("mayOp", () => {
	test("answers the refusal the write would, and nothing when the write would land", () => {
		const card = claimed();
		expect(mayOp(card, { kind: "claim" }, CORE, boardOf(card))).toBeUndefined();
		expect(mayOp(card, { kind: "claim" }, OTHER, boardOf(card))).toContain("#4 is held by billing-core.");
		expect(mayOp(card, { kind: "claim" }, OTHER, boardOf(card))).toBe(
			refusal(applyOp(card, { kind: "claim" }, OTHER, NOW, boardOf(card))),
		);
	});

	test("reads the limits it is given, not the defaults", () => {
		// `team` asks this before it sends a handoff, so a board configured with a limit of
		// one must refuse a second card before anything reaches the bus.
		const full = [pulled("1", CORE)];
		const pool = createCard("9", { title: "D", paths: [] }, LEAD, 1_000);
		const config: BoardConfig = boardConfig({ wip: { perOwner: 20, plan: 1, execute: 1 } });
		expect(mayOp(pool, { kind: "claim" }, CORE, boardOf(...full, pool), config)).toContain("the limit is 1");
		expect(mayOp(pool, { kind: "claim" }, CORE, boardOf(...full, pool))).toBeUndefined();
	});
});

describe("note and edit", () => {
	test("a note is appended, attributed and stamped, and the oldest drops past the cap", () => {
		const start = claimed();
		const notes = Array.from({ length: MAX_NOTES + 2 }, (_, index) => ({
			by: CORE.label,
			at: index,
			text: `n${index}`,
		}));
		const card = stepOf({ ...start, notes, notesDropped: 0 }, { kind: "note", text: "latest" }, CORE);
		expect(card.notes).toHaveLength(MAX_NOTES);
		expect(card.notes.at(-1)?.text).toBe("latest");
		expect(card.notesDropped).toBe(3);
	});

	test("a note is the holder's, and a pool card is anybody's to note", () => {
		const held = claimed(CORE);
		expect(refusal(applyOp(held, { kind: "note", text: "n" }, LEAD, NOW, boardOf(held)))).toBe(
			"#4 is held by billing-core. Only its owner can add a note.",
		);
		// Nobody holds the pool, so a note there is not a write on somebody else's card.
		const pool = created();
		expect(accepted(applyOp(pool, { kind: "note", text: "n" }, OTHER, NOW, boardOf(pool))).changed).toBe(true);
	});

	test("edit fixes the title and hints whichever lane the card is in, and is a no-op when nothing changes", () => {
		const held = executing();
		const edited = stepOf(held, { kind: "edit", title: "Billing webhook stores orders" }, CORE);
		expect(edited.title).toBe("Billing webhook stores orders");
		expect(
			accepted(applyOp(edited, { kind: "edit", title: "Billing webhook stores orders" }, CORE, NOW, boardOf(edited)))
				.changed,
		).toBe(false);
		// A pool card belongs to nobody, so anybody may fix what it says before it is pulled.
		const pool = created();
		expect(stepOf(pool, { kind: "edit", title: "Elsewhere" }, LEAD).title).toBe("Elsewhere");
	});

	test("a lane change is one log entry, and the log is bounded", () => {
		// A park and a re-plan is the cheapest loop that changes lane twice, so each move is one
		// entry and the oldest drops.
		let card = claimed();
		for (let round = 0; round < MAX_LOG + 2; round++) {
			card = stepOf(card, { kind: "move", lane: "blocked", why: "parked" }, CORE);
			card = stepOf(card, { kind: "move", lane: "plan" }, CORE);
		}
		expect(card.log?.length).toBe(MAX_LOG);
		expect(card.logDropped).toBeGreaterThan(0);
		expect(card.log?.at(-1)?.lane).toBe("plan");
	});
});

describe("offer, archive, and drop", () => {
	test("an offer is recorded on a pool card, and cleared by a claim", () => {
		const pool = created();
		const offered = stepOf(pool, { kind: "offer" }, LEAD);
		expect(offered.offeredAt).toBe(NOW);
		expect("offeredAt" in stepOf(offered, { kind: "claim" }, CORE)).toBe(false);
	});

	test("a held card cannot be offered", () => {
		const card = claimed();
		expect(refusal(applyOp(card, { kind: "offer" }, LEAD, NOW, boardOf(card)))).toBe("#4 is held by billing-core.");
	});

	test("a card is not offered into a full plan lane, which is the claim the offer asks for", () => {
		const full = pulled("1", CORE);
		const pool = createCard("9", { title: "D", paths: [] }, LEAD, 1_000);
		const config: BoardConfig = boardConfig({ wip: { perOwner: 1, plan: 1, execute: 5 } });
		expect(refusal(applyOp(pool, { kind: "offer" }, LEAD, NOW, boardOf(full, pool), config))).toContain(
			"cannot be offered: 1 cards are already being planned (the limit is 1)",
		);
	});

	test("only a finished card can be archived, and it changes no field", () => {
		const executingCard = executing();
		expect(refusal(applyOp(executingCard, { kind: "archive" }, CORE, NOW, boardOf(executingCard)))).toBe(
			"#4 is in execute; only a finished card can be archived.",
		);
		const done = stepOf(reviewed(), doneOf(reviewed()), CORE);
		const result = accepted(applyOp(done, { kind: "archive" }, LEAD, NOW, boardOf(done)));
		expect(result.changed).toBe(true);
		expect(result.card).toEqual(done);
	});

	test("anyone may drop a pool or a finished card; a held one is the holder's", () => {
		const pool = created();
		expect(accepted(applyOp(pool, { kind: "drop" }, LEAD, NOW, boardOf(pool))).changed).toBe(true);
		const held = claimed();
		expect(refusal(applyOp(held, { kind: "drop" }, LEAD, NOW, boardOf(held)))).toBe(
			"#4 is held by billing-core. It cannot be dropped while someone holds it.",
		);
	});

	test("a card something waits on cannot be dropped", () => {
		const blocker = created();
		const waiting = { ...created(), id: "5", dependsOn: [blocker.id] };
		expect(refusal(applyOp(blocker, { kind: "drop" }, LEAD, NOW, boardOf(blocker, waiting)))).toContain("#5");
	});
});
