/**
 * One rule decides whether an approval still speaks.
 *
 * The card this suite proves (#1326): today two rules answer the question — the evidence digest
 * (`lib/record/board/sign.ts`) and the re-record that wipes the sign (`lib/record/board/contract.ts`). The
 * rule is the digest alone, and the digest covers the plan's words as well as the promise.
 */

import { describe, expect, test } from "bun:test";
import { type Contract, mergedContract } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { promiseEvidence, speaks } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { planTextDigest } from "@gavin-hu/pi-bytefly/lib/record/plans/text.ts";

/** The four lines a case records, unchanged across every case. */
const LINES = { goal: "g", acceptance: "a", scopeOut: "s", verify: "bun run check" };
/** The plan's words, and the same plan with one sentence edited at the same path. */
const PLAN = "The plan's words.";
const EDITED = "The plan's words, revised.";

/** A card whose contract was signed while it read `PLAN`, with the digest stamped as a read would. */
function signed() {
	const base = { planPath: "2026-01-01-plan.md", planDigest: planTextDigest(PLAN), contract: { ...LINES } };
	const approved = { by: "the person", at: 1, evidence: promiseEvidence(base) };
	return { ...base, contract: { ...LINES, approved } as Contract };
}

describe("one rule decides a stale sign", () => {
	test("a re-record of the identical contract keeps the approval", () => {
		const card = signed();
		// A re-record is the same promise; the signer read these words, so the sign speaks.
		const kept = { ...card, contract: mergedContract(card.contract, LINES) };
		expect(speaks(kept, "approve")).toBeDefined();
	});

	test("a plan edited at the same path stops speaking", () => {
		const card = signed();
		// The path is unchanged, so the five-field digest could not see the edit; the words do.
		expect(speaks({ ...card, planDigest: planTextDigest(EDITED) }, "approve")).toBeUndefined();
	});

	test("a tick in the plan is progress, not an edit", () => {
		const base = {
			planPath: "2026-01-01-plan.md",
			planDigest: planTextDigest("- [ ] One\n- [ ] Two"),
			contract: { ...LINES },
		};
		const card = {
			...base,
			contract: { ...LINES, approved: { by: "the person", at: 1, evidence: promiseEvidence(base) } } as Contract,
		};
		expect(speaks({ ...card, planDigest: planTextDigest("- [x] One\n- [ ] Two") }, "approve")).toBeDefined();
	});

	test("an unchanged plan still speaks", () => {
		const card = signed();
		expect(speaks(card, "approve")).toBeDefined();
	});
});
