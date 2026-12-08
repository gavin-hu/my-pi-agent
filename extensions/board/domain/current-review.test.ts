/**
 * Which sign still speaks for a card: the evidence it recorded, against the promise the card makes now.
 *
 * The board's readers — the lead's queue (`gateOf`), the card's reason line (`reasonFor`), the `done`
 * gate (`spotCheckRefusal`) and the landing door — ask this one rule, and the sign that re-makes a
 * stamp asks it too, so these are the rule's own cases: what a sign covers, when a note leaves it
 * speaking, and when a changed promise stops it. A suite of its own because that question is what the
 * readers used to disagree about, and `lead.test.ts` is at its height in `test/suite-sizes.test.ts`.
 */

import { describe, expect, test } from "bun:test";
import { CORE, NOW, PERSON, presentedReview, stepOf, verifying } from "../../../test/helpers/fixtures/board-rules.ts";
import { numberedCard } from "../../../test/helpers/fixtures/board-cards.ts";
import { type Card } from "../../../lib/shared/board/card.ts";
import type { Contract } from "../../../lib/shared/board/contract.ts";
import { promiseEvidence, speaks } from "../../../lib/shared/board/sign.ts";
import { laneOf } from "../../../lib/shared/board/lane.ts";
import { gateOf } from "./round.ts";

/** The contract every case signs, so a changed line is a changed promise. */
const CONTRACT = {
	goal: "the webhook accepts orders",
	acceptance: "an order is accepted once",
	scopeOut: "no refunds",
	verify: "bun run check",
};

/** A card this suite signs, so a case names only the fields the sign reads. */
const card = (overrides: Partial<Card> = {}) =>
	numberedCard("4", { owner: { label: "billing-core" }, planPath: "plan.md", ...overrides });

/** An approval whose evidence is the promise `card` makes. */
const approvedOn = (overrides: Partial<Card> = {}): Card => {
	const base = card({ contract: CONTRACT, ...overrides });
	const contract = base.contract as Contract;
	return {
		...base,
		contract: { ...contract, approved: { by: "the person", at: NOW, person: true, evidence: promiseEvidence(base) } },
	};
};

describe("speaks", () => {
	test("answers with the approval while the promise it recorded is still the card's", () => {
		const signed: Card = approvedOn();
		expect(speaks(signed, "approve")).toMatchObject({ by: "the person", at: NOW });
	});

	test("answers nothing once a contract line changes", () => {
		// The sign named a wording; a changed line is a different promise, so the sign stops by itself.
		const signed: Card = approvedOn();
		const changed: Card = {
			...signed,
			contract: { ...signed.contract, acceptance: "an order is accepted twice" } as Card["contract"],
		};
		expect(speaks(changed, "approve")).toBeUndefined();
	});

	test("answers nothing once the card names a different plan", () => {
		const signed: Card = approvedOn();
		expect(speaks({ ...signed, planPath: "other.md" }, "approve")).toBeUndefined();
	});

	test("keeps speaking through a note, a title and a path hint, which no signer read", () => {
		const signed: Card = approvedOn();
		const noted: Card = {
			...signed,
			title: "a different outcome",
			paths: ["src/other"],
			notes: [{ by: "billing-core", at: NOW + 1, text: "a note" }],
		};
		expect(speaks(noted, "approve")).toMatchObject({ at: NOW });
	});

	test("answers nothing for a sign written before the digest existed", () => {
		// A raw record with no evidence is not a sign this build can read as speaking; `readCard`
		// stamps one at read time, which is where a migrated file keeps its signature.
		const signed: Card = approvedOn();
		const bare: Card = {
			...signed,
			contract: { ...signed.contract, approved: { by: "the person", at: NOW, person: true } } as Card["contract"],
		};
		expect(speaks(bare, "approve")).toBeUndefined();
	});
});

describe("the gate agrees with the rule", () => {
	test("a re-worded contract is back in plan owing its approval, and asks for the same through the gate", () => {
		// #1532: the record survived the re-record and the sign stopped, so the lane derivation and the
		// gate every count inherits are the two readers a printed name contradicted.
		const signed = approvedOn();
		const changed: Card = {
			...signed,
			lane: "plan",
			contract: { ...signed.contract, acceptance: "an order is accepted twice" } as Card["contract"],
		};
		expect(speaks(changed, "approve")).toBeUndefined();
		expect(laneOf(changed)).toBe("plan");
		expect(gateOf(changed)).toBe("approval");
	});
});

describe("the review sign under the same rule", () => {
	test("speaks while the promise still matches, and stops when it changes", () => {
		const signed = stepOf(
			presentedReview(verifying(), { cmd: "bun run check", exit: 0, at: NOW }),
			{ kind: "review" },
			PERSON,
		);
		expect(speaks(signed, "review")).toMatchObject({ by: "the person" });
		const changed: Card = { ...signed, contract: { ...signed.contract, goal: "something else" } as Card["contract"] };
		expect(speaks(changed, "review")).toBeUndefined();
	});

	test("a card-shaped edit leaves the spot-check speaking", () => {
		// #1049's shape: presented green, then the holder cleared a dead `dependsOn` and a title.
		// None of these can change what the contract's command read, so the sign still speaks.
		const signed = stepOf(
			presentedReview(verifying(), { cmd: "bun run check", exit: 0, at: NOW }),
			{ kind: "review" },
			PERSON,
		);
		const edited = stepOf(
			signed,
			{ kind: "edit", dependsOn: [], title: "a different outcome", paths: ["lib/shared/workflow/"], priority: "high" },
			CORE,
		);
		expect(speaks(edited, "review")).toMatchObject({ by: signed.review?.by });
	});
});
