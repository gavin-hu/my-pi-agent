/**
 * The evidence a sign carries: one digest of the promise it was shown.
 *
 * A sign is a judgement about a wording, so the record keeps the wording itself as arithmetic —
 * and these cases are the two halves of that: what the digest is over, and what a record holding
 * one is allowed to be.
 */

import { describe, expect, test } from "bun:test";
import { isSign, isSignRequest, promiseEvidence, type SignRecord } from "./sign.ts";
import { billingCard as card } from "../../../../../test/helpers/fixtures/board-cards.ts";

/** A complete contract, so a case that changes one line reads as a change to the promise. */
const CONTRACT = {
	goal: "the webhook accepts orders",
	acceptance: "an order is accepted once",
	scopeOut: "no refunds",
	verify: "bun test",
};

function signed(overrides: Partial<SignRecord> = {}): SignRecord {
	return { by: "the person", at: 5, person: true, ...overrides };
}

describe("promiseEvidence", () => {
	test("is the same digest for the same promise, and a different one for a changed line", () => {
		const promise = promiseEvidence({ contract: CONTRACT, planPath: "plan.md" });
		expect(promiseEvidence({ contract: { ...CONTRACT }, planPath: "plan.md" })).toBe(promise);
		for (const line of ["goal", "acceptance", "scopeOut", "verify"] as const) {
			const changed = promiseEvidence({ contract: { ...CONTRACT, [line]: `${CONTRACT[line]}!` }, planPath: "plan.md" });
			expect(changed).not.toBe(promise);
		}
		// The plan is half the promise: the sign covers the file the wording is read against, so
		// pointing the card at another one is a different evidence even with the same four lines.
		expect(promiseEvidence({ contract: CONTRACT, planPath: "other.md" })).not.toBe(promise);
	});

	test("is over the promise alone: a note, a title or a path hint leaves it alone", () => {
		// The old rule compared a write's clock against the sign, so a note staled a sign it never
		// touched; the digest is the same through every field a signer did not read.
		const before = promiseEvidence(card({ contract: CONTRACT, planPath: "plan.md" }));
		const after = promiseEvidence(
			card({
				contract: CONTRACT,
				planPath: "plan.md",
				title: "something else entirely",
				paths: ["src/other"],
				notes: [{ by: "billing-core", at: 9, text: "a note" }],
			}),
		);
		expect(after).toBe(before);
	});

	test("reads an untrusted record as the promise it states, and never throws", () => {
		// `readCard` asks this of a file it has not validated yet: a hand-edited contract is a digest
		// of what it says, and one that states nothing is the digest of nothing.
		const empty = promiseEvidence({});
		expect(promiseEvidence({ contract: 7, planPath: 9 })).toBe(empty);
		expect(promiseEvidence({ contract: { goal: "only a goal" } })).not.toBe(empty);
	});
});

describe("a sign's evidence", () => {
	test("is accepted as a digest and refused as anything else", () => {
		expect(isSign(signed({ evidence: "0a1b2c3d" }))).toBe(true);
		// An empty string would match an empty promise, which is how a stale sign would speak.
		expect(isSign(signed({ evidence: "" }))).toBe(false);
		expect(isSign({ ...signed(), evidence: 12 })).toBe(false);
	});

	test("is the pen's, so a presentation may not carry one", () => {
		// A request becomes a signature by gaining a mark; the digest is the mark a reader compares,
		// so a request holding one would read as a sign the moment answers were counted.
		const request = { by: "billing-core", at: 5 };
		expect(isSignRequest(request)).toBe(true);
		expect(isSignRequest({ ...request, evidence: "0a1b2c3d" })).toBe(false);
	});
});
