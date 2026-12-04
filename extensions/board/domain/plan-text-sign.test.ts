/**
 * One rule decides whether an approval still speaks.
 *
 * The card this suite proves (#1326): today two rules answer the question — the evidence digest
 * (`lib/board/sign.ts`) and the re-record that wipes the sign (`lib/board/contract.ts`). The
 * desired rule is the digest alone, and the digest covers the plan's words as well as the promise.
 *
 * The two casts below are the red case's shape: they state the signature the rule wants —
 * `promiseEvidence(record, planText)` and `speaks(card, kind, planText)` — while the rule still
 * takes one argument. They go away with the implementation.
 */

import { describe, expect, test } from "bun:test";
import { type Contract, mergedContract } from "../../../lib/board/contract.ts";
import { promiseEvidence, type SignKind, speaks } from "../../../lib/board/sign.ts";

type Evidence = (record: { contract?: unknown; planPath?: unknown }, planText?: string) => string;
type Speaking = (
	card: { contract?: unknown; planPath?: unknown; review?: unknown },
	kind: SignKind,
	planText?: string,
) => unknown;

const evidence = promiseEvidence as unknown as Evidence;
const speaking = speaks as unknown as Speaking;

/** The four lines a case records, unchanged across every case. */
const LINES = { goal: "g", acceptance: "a", scopeOut: "s", verify: "bun run check" };
/** The plan's words, and the same plan with one sentence edited at the same path. */
const PLAN = "The plan's words.";
const EDITED = "The plan's words, revised.";

/** A card whose contract was signed while it read `planText`. */
function signed(planText = PLAN) {
	const base = { planPath: "2026-01-01-plan.md", planText, contract: { ...LINES } };
	const approved = { by: "the person", at: 1, evidence: evidence(base, planText) };
	return { ...base, contract: { ...LINES, approved } as Contract };
}

describe("one rule decides a stale sign", () => {
	test("a re-record of the identical contract keeps the approval", () => {
		const card = signed();
		// A re-record is the same promise; the signer read these words, so the sign speaks.
		const kept = { ...card, contract: mergedContract(card.contract, LINES) };
		expect(speaking(kept, "approve", card.planText)).toBeDefined();
	});

	test("a plan edited at the same path stops speaking", () => {
		const card = signed();
		// The path is unchanged, so the five-field digest cannot see the edit; the words are a term.
		expect(speaking({ ...card, planText: EDITED }, "approve", EDITED)).toBeUndefined();
	});

	test("an unchanged plan still speaks", () => {
		const card = signed();
		expect(speaking({ ...card, contract: card.contract }, "approve", PLAN)).toBeDefined();
	});
});
