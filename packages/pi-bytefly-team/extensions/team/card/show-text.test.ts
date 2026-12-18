/**
 * What `card show` puts in the text a model reads: the contract's promise lines and the approval
 * that covers them, which the terminal's rendered row deliberately leaves out.
 */

import { describe, expect, test } from "bun:test";
import { CARD_VERSION, type Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { formatCard } from "./row.ts";

const CARD: Card = {
	v: CARD_VERSION,
	id: "3",
	title: "Billing webhook accepts orders",
	lane: "execute",
	paths: ["src/billing"],
	notes: [],
	notesDropped: 0,
	rev: 1,
	createdAt: 1,
	updatedAt: 1,
	by: "s-flow",
	owner: { id: "s-flow", label: "billing-core" },
	contract: {
		goal: "A webhook order is stored once",
		acceptance: "A retried delivery leaves one order",
		scopeOut: "No refunds",
		verify: "bun --version",
		approved: { by: "the person", at: 2, person: true },
	},
};

describe("card show text", () => {
	test("prints the promise, the verify command and who approved it", () => {
		const text = formatCard(CARD);
		expect(text).toContain("goal: A webhook order is stored once");
		expect(text).toContain("acceptance: A retried delivery leaves one order");
		expect(text).toContain("scope out: No refunds");
		expect(text).toContain("verify: bun --version");
		expect(text).toContain("approved: the person");
	});

	test("an unsigned contract says nobody approved it yet", () => {
		const { approved: _approved, ...unsignedContract } = CARD.contract ?? {};
		const unsigned: Card = { ...CARD, contract: unsignedContract as NonNullable<Card["contract"]> };
		expect(formatCard(unsigned)).toContain("approved: nobody yet");
	});
});
