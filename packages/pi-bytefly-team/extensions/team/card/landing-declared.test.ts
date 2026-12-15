/**
 * The landing a card names for itself, and the door onto it (#814's shape, #828's rule).
 *
 * Split from `landing.test.ts` by capability when the declaration joined the rule: that suite reads
 * which merge a review became, and this one reads the answer a card gives when nothing on the chain
 * can name a landing — the three checks that keep the name honest, and who may say it.
 */

import { describe, expect, test } from "bun:test";
import { closingCard, CORE, LEAD, NOW, OTHER } from "../../../../../test/helpers/fixtures/board-rules.ts";
import {
	beforeExecute,
	declarationFor,
	declaredAbsent,
	declaredAfterReview,
	declaredContradicts,
	declaredOtherCard,
	declaredUnnamed,
	instructionFor,
	landedBeforeExecute,
	landedVerdict,
	landedWithoutSpotCheck,
	landingFor,
	landingGate,
	resolveLanding,
	resolveLanded,
} from "./landing.ts";
import type { LandingVerdict } from "./answer.ts";
import {
	BASE,
	BASE_AT,
	CARRIED,
	CARRIED_AT,
	ID,
	LANE,
	LATER,
	LATER_AT,
	PLAIN,
	REVIEWED,
	ROOT,
	commit,
	proof,
} from "../../../../../test/helpers/fixtures/landing-chain.ts";

/**
 * The landing a card names for itself (#814's shape, #828's rule).
 *
 * A folded card's work ships inside another card's merge, and that merge is older than the card's
 * own `execute`: nothing in the chain can name a landing, and the refusal that shape earns offers no
 * instruction. The lead's spot-check is what says which merge carried the work, so the card names it
 * — and these are the three checks that keep the name from being any merge a review came after.
 */
describe("a landing the card names", () => {
	// The folded shape: the work landed in `CARRIED`, the spot-check is at the later tip `LATER`, and
	// the card entered `execute` after both — so the chain resolves to nothing.
	const folded = proof(LANE.chain, LATER, { since: LATER_AT + 1 });

	test("closes the card whose landing the chain cannot name", () => {
		expect(resolveLanding(folded, LATER, ID)).toEqual({
			error: beforeExecute("main", LATER, ID),
			shape: "before-execute",
		});
		expect(resolveLanding(folded, LATER, ID, CARRIED)).toEqual({ sha: CARRIED });
	});

	test("takes a prefix, and records the merge's full sha", () => {
		expect(resolveLanding(folded, LATER, ID, CARRIED.slice(0, 7))).toEqual({ sha: CARRIED });
		expect(landingFor(ID, LATER, folded, NOW, CARRIED.slice(0, 7))).toEqual({ sha: CARRIED, at: NOW });
	});

	test("refuses a sha the branch does not carry", () => {
		expect(resolveLanding(folded, LATER, ID, PLAIN)).toEqual({
			error: declaredAbsent("main", PLAIN, 0, ID),
			shape: "declared",
		});
	});

	test("refuses a prefix that names more than one commit", () => {
		// A prefix is a name only while it names one thing: two commits sharing it make the argument
		// ambiguous, and picking the older one would choose a landing for the caller.
		const twin = `${CARRIED.slice(0, 7)}1fffffffffffffffffffffffffffffff`;
		const chain = [...LANE.chain, commit(twin, LATER_AT + 1, [LATER], "merge(work): a twin")];
		const ambiguous = proof(chain, LATER, { since: LATER_AT + 2 });
		expect(resolveLanding(ambiguous, LATER, ID, CARRIED.slice(0, 7))).toEqual({
			error: declaredAbsent("main", CARRIED.slice(0, 7), 2, ID),
			shape: "declared",
		});
	});

	test("refuses a merge that landed after the review it is meant to carry", () => {
		// A review carries only the landings at or below the tree it read: naming one above it would
		// record the spot-check as evidence for work it never saw.
		expect(resolveLanding(proof(LANE.chain, CARRIED), CARRIED, ID, LATER)).toEqual({
			error: declaredAfterReview("main", LATER, CARRIED, ID),
			shape: "declared",
		});
	});

	test("refuses a merge the chain can name better, which is what keeps a declaration a last door", () => {
		// The anti-bypass clause: when the rule resolves a landing by itself, a card cannot substitute
		// another one. Only the shape that resolves to nothing is answered by a name.
		const namable = proof(LANE.chain, LATER);
		expect(resolveLanding(namable, LATER, ID)).toEqual({ sha: LATER });
		expect(resolveLanding(namable, LATER, ID, CARRIED)).toEqual({
			error: declaredContradicts(CARRIED, LATER, ID),
			shape: "declared",
		});
	});

	test("answers none of its refusals with an instruction", () => {
		// The trap the closed shape closes: a card that named the wrong commit has to name the right
		// one, and an instruction is for a card with no landing to name at all.
		expect(landingGate(ID, LATER, folded, "close it", PLAIN)).toContain("no commit on `main` has that sha");
		expect(landingGate(ID, LATER, folded, "close it")).toContain("before this card entered `execute`");
		expect(landingGate(ID, LATER, folded, "close it", CARRIED)).toBeUndefined();
	});
});

/**
 * The door onto a declaration: who may name a landing, and what a name must look like. Beside the
 * instruction's own gate because the two answer the same question — who is speaking — about the two
 * things a close can carry.
 */
describe("the landing a close may name", () => {
	const card = closingCard(CORE);
	const holder = CORE;
	const asked = (over: Partial<Parameters<typeof declarationFor>[0]> = {}) =>
		declarationFor({ card, raw: "86cb16e", actor: holder, target: "done", authority: "lead", ...over });
	/** The sentence a refusal carries, or `""` when the door opened. */
	const refusal = (over: Partial<Parameters<typeof declarationFor>[0]> = {}): string => {
		const answer = asked(over);
		return answer === undefined || "sha" in answer ? "" : answer.error;
	};

	test("takes a sha from the holder, the seat, or the person", () => {
		expect(asked()).toEqual({ sha: "86cb16e" });
		expect(asked({ actor: LEAD })).toEqual({ sha: "86cb16e" });
	});

	test("refuses a session that neither holds the card nor signs for it, and names the missing seat", () => {
		expect(refusal({ actor: OTHER })).toBe(
			`#${card.id} lands a card by its holder or the pen: the pen is the seat's on this board — \`team.pen.authority\` is already \`lead\` — and this session holds none: take it with \`/lead take\` at a keyboard, or \`/board sign <id>\`.`,
		);
		// The setting's own hand, where the setting is what is missing: the same session on a person's
		// board hears the keyboard named, because that is the remedy there and this one is not.
		expect(refusal({ actor: OTHER, authority: "person" })).toBe(
			`#${card.id} lands a card by its holder or the pen: the pen is the person's, or the lead's on a board whose \`team.pen.authority\` is \`lead\`; this session is billing-other.`,
		);
	});

	test("refuses anything that is not a sha, and says what it wanted", () => {
		expect(refusal({ raw: "main" })).toContain("seven to forty hexadecimal characters");
		expect(refusal({ raw: "86cb16" })).toContain("seven to forty hexadecimal characters");
		expect(refusal({ raw: "not a sha at all" })).toContain("seven to forty hexadecimal characters");
	});

	test("refuses to name one on a move that is not a close", () => {
		expect(refusal({ target: "execute" })).toBe(
			"a landing closes a card; it has nothing to say about a move to execute.",
		);
	});

	test("is nobody's answer when nobody asked", () => {
		expect(asked({ raw: undefined })).toBeUndefined();
	});
});

/**
 * A card whose merge the chain declares and whose sign was never written (#1070).
 *
 * The hand-merged card: its work is in the base, so no tree carries a commit past it and no
 * spot-check can be taken. `land` writes the card's id at the end of the merge subject, so the chain
 * still names the landing — and that answer is what the instruction door stands in for.
 */
describe("a card whose merge the chain declares", () => {
	// One merge, declared for this card, inside the card's own execution.
	const handMerged = proof([
		commit(BASE, BASE_AT, [ROOT], "chore(repo): the base the branch was cut from"),
		commit(CARRIED, CARRIED_AT, [BASE, REVIEWED], `merge(board): a card lands by hand (#${ID})`),
	]);

	test("names the merge, and reads the close as the instruction's", () => {
		expect(resolveLanded(handMerged, ID)?.sha).toBe(CARRIED);
		expect(landingGate(ID, undefined, handMerged)).toBe(landedWithoutSpotCheck("main", ID, CARRIED));
		expect(landingGate(ID, undefined, handMerged, "merged by hand at ba3f55c2")).toBeUndefined();
	});

	test("hands the write a refusal that carries the merge the instruction records", () => {
		expect(landedVerdict(handMerged, ID)).toEqual({
			refusal: landedWithoutSpotCheck("main", ID, CARRIED),
			shape: "landed",
			landed: { sha: CARRIED },
		});
	});

	test("names the newest merge when the card landed twice", () => {
		const twice = proof([
			...handMerged.chain,
			commit(LATER, LATER_AT, [CARRIED, ROOT], `merge(board): the same card again (#${ID})`),
		]);
		expect(resolveLanded(twice, ID)?.sha).toBe(LATER);
	});

	test("says nothing when no commit declares the card, and refuses one that came too early until an instruction answers it", () => {
		expect(resolveLanded(LANE, ID)).toBeUndefined();
		expect(landedVerdict(LANE, ID)).toEqual({ none: true });
		// The merge is there and names this card, but it predates the card's own `execute`: the order
		// #641 refuses for a review, and the one a hand merge leaves behind (#1072).
		const early = proof(handMerged.chain, REVIEWED, { since: CARRIED_AT + 1 });
		expect(resolveLanded(early, ID)).toBeUndefined();
		expect(landingGate(ID, undefined, early)).toBe(landedBeforeExecute("main", ID, CARRIED));
		expect(landingGate(ID, undefined, early, "merged by hand")).toBeUndefined();
		expect(landedVerdict(early, ID)).toEqual({
			refusal: landedBeforeExecute("main", ID, CARRIED),
			shape: "landed",
			landed: { sha: CARRIED },
		});
	});

	test("takes a named sha only when one commit carries it and it declares this card", () => {
		expect(landedVerdict(handMerged, ID, CARRIED.slice(0, 7))).toMatchObject({
			shape: "landed",
			landed: { sha: CARRIED },
		});
		// A sha the branch does not hold, and the base's commit — which declares nobody.
		expect(landedVerdict(handMerged, ID, PLAIN)).toEqual({
			refusal: declaredUnnamed("main", PLAIN, 0, ID),
			shape: "declared",
		});
		expect(landedVerdict(handMerged, ID, BASE.slice(0, 7))).toEqual({
			refusal: declaredOtherCard("main", BASE, ID),
			shape: "declared",
		});
	});

	test("answers a reason for the order, and refuses one for a name that failed", () => {
		const card = closingCard(CORE);
		const closed = (verdict?: LandingVerdict) =>
			instructionFor({ card, raw: "merged by hand", actor: CORE, target: "done", verdict, authority: "lead" });
		// The order is a shape the instruction closes; a name that failed is not, so its own sentence stands.
		expect(closed(landedVerdict(handMerged, ID))).toEqual({ text: "merged by hand" });
		expect(closed({ refusal: declaredUnnamed("main", PLAIN, 0, ID), shape: "declared" })).toEqual({
			error: declaredUnnamed("main", PLAIN, 0, ID),
		});
		// And an absence is an absence: it says so rather than blaming a window.
		expect(closed({ none: true })).toMatchObject({
			error: expect.stringContaining("nothing on the chain declares it"),
		});
	});
});
