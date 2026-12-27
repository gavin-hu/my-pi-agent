/**
 * The contract's delegation fields: recorded and materialized under the board's ceiling, shown on
 * the card and covered by the promise digest when stated — never an enforced rule of their own.
 */

import { describe, expect, test } from "bun:test";
import { type Card } from "../board/card.ts";
import type { Actor } from "../board/contract.ts";
import { indexOf } from "../board/links.ts";
import { promiseEvidence, speaks } from "../board/sign.ts";
import { boardConfig, type BoardConfig } from "./config.ts";
import { applyOp, createCard } from "./rules.ts";

const NOW = 10_000;
const LEAD: Actor = { id: "s-lead", label: "gavin" };
const CORE: Actor = { id: "s-core", label: "api-core" };
const PERSON: Actor = { id: "person:you", label: "you" };
const LINES = {
	goal: "an order is stored once",
	acceptance: "a retry leaves one order",
	scopeOut: "no refunds",
	verify: "bun run check",
};
const PLAN = { record: "plan.md" };

function claimed(overrides: Partial<Card> = {}): Card {
	const card = {
		...createCard("1", { title: "One", paths: [] }, LEAD, NOW),
		...overrides,
	};
	const taken = applyOp(card, { kind: "claim" }, CORE, NOW + 1, indexOf([card]), boardConfig());
	if (!taken.ok) throw new Error(taken.error);
	return taken.card;
}

function contractWith(overrides: Record<string, unknown>, config: BoardConfig = boardConfig()): Card {
	const card = claimed();
	const result = applyOp(
		card,
		{ kind: "contract", artifact: PLAN, ...LINES, ...overrides } as Parameters<typeof applyOp>[1],
		CORE,
		NOW + 2,
		indexOf([card]),
		config,
	);
	if (!result.ok) throw new Error(result.error);
	return result.card;
}

describe("contract delegation fields", () => {
	test("materializes the board's defaults on a new contract write", () => {
		const card = contractWith({});
		expect(card.contract).toMatchObject({
			authority: "person",
			deps: "closed",
			tests: "closed",
			paths: "closed",
		});
	});

	test("clamps authority to the stricter of board and contract", () => {
		const wide = boardConfig({
			authority: "lead",
			contract: { deps: "open", tests: "lead", paths: "open" },
		});
		expect(contractWith({}, wide).contract).toMatchObject({
			authority: "lead",
			deps: "open",
			tests: "lead",
			paths: "open",
		});
		expect(contractWith({ authority: "person" }, wide).contract).toMatchObject({ authority: "person" });
		expect(contractWith({ authority: "lead" }, boardConfig()).contract).toMatchObject({ authority: "person" });
	});

	test("clamps an unknown word to the safe default", () => {
		const card = contractWith({ authority: "autonomous", deps: "wild" });
		expect(card.contract).toMatchObject({ authority: "person", deps: "closed" });
	});

	test("keeps the three check words as recorded metadata, not an enforced gate", () => {
		const card = contractWith({ deps: "open", tests: "lead", paths: "closed" });
		expect(card.contract).toMatchObject({ deps: "open", tests: "lead", paths: "closed" });
		const digest = promiseEvidence(card);
		// The digest covers the delegation words when a contract states them, so a later edit moves the sign.
		expect(digest).not.toBe(promiseEvidence({ ...card, contract: { ...card.contract, tests: "open" } }));
		expect(digest).not.toBe(promiseEvidence({ ...card, contract: { ...card.contract, tests: "closed" } }));
		const presented = applyOp(
			card,
			{ kind: "present", sign: "approve", artifact: PLAN },
			CORE,
			NOW + 3,
			indexOf([card]),
			boardConfig(),
		);
		if (!presented.ok) throw new Error(presented.error);
		const signed = applyOp(
			presented.card,
			{ kind: "approve", artifact: PLAN },
			PERSON,
			NOW + 4,
			indexOf([presented.card]),
			boardConfig(),
		);
		if (!signed.ok) throw new Error(signed.error);
		expect(speaks(signed.card, "approve")).toBeDefined();
	});
});
