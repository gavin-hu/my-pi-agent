/**
 * The pool's ready half: the card a session can take tonight without asking anybody.
 *
 * The pool used to split on one fact — taken or set aside — so a card designed, signed and
 * released back drew exactly like work nobody had planned, and a session taking over had to
 * remember which ids the day had agreed on. `ready` is that answer, and this suite is its
 * contract: what makes a pool card ready, what deliberately does not, and that a board with
 * nothing signed reads exactly as it did before the count existed.
 *
 * The cases build the shape `release` leaves — contract, plan file and approval kept, lane
 * back in the pool (`lib/record/workflow/steps.ts`) — rather than running the verb, because the
 * question here is which facts the read counts, not which write produced them.
 */

import { describe, expect, test } from "bun:test";
import { boardCard as pool } from "../../../../../test/helpers/fixtures/board-cards.ts";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import type { Contract } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { buildRound } from "./round.ts";
import { promiseEvidence } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { formatRound, roundTally } from "../round/round-text.ts";

const NOW = 1_000_000;

/** A contract a person signed: the four lines, and the sign that makes it an agreement. */
const SIGNED: Contract = {
	goal: "the pool says what is ready",
	acceptance: "a signed pool card is ready",
	scopeOut: "no config key",
	verify: "bun run check",
	approved: { by: "gavin", at: NOW, person: true },
};

/** The card `release` leaves behind: signed, planned, and back in the pool. */
function signed(id: string, overrides: Partial<Card> = {}): Card {
	const base = pool(id, { contract: SIGNED, planPath: `plans/${id}.md`, ...overrides });
	// The plan path this helper adds is part of the promise the signature covers, so the sign is stamped
	// here as `readCard` stamps one: evidence naming no path reads stale against the card it sits on.
	const contract = base.contract;
	if (contract?.approved === undefined) return base;
	return { ...base, contract: { ...contract, approved: { ...contract.approved, evidence: promiseEvidence(base) } } };
}

/** The ids of a group, which is what every case asserts on. */
const ids = (cards: readonly Card[]): string[] => cards.map((card) => card.id);

describe("the pool's ready half", () => {
	test("a signed, planned card in the pool is ready, and leaves unassigned", () => {
		const round = buildRound([signed("1"), pool("2")], NOW);
		expect(ids(round.ready)).toEqual(["1"]);
		// The pool is a partition: a ready card is not also work nobody has planned.
		expect(ids(round.unassigned)).toEqual(["2"]);
		expect(ids(round.shelved)).toEqual([]);
	});

	test("a contract still being written is not ready, however much of it is there", () => {
		const half = { ...SIGNED, scopeOut: "" };
		const round = buildRound([pool("1", { contract: half, planPath: "plans/1.md" })], NOW);
		expect(ids(round.ready)).toEqual([]);
		expect(ids(round.unassigned)).toEqual(["1"]);
	});

	test("a contract nobody signed is not ready", () => {
		const unsigned: Contract = { ...SIGNED, approved: undefined };
		const round = buildRound([pool("1", { contract: unsigned, planPath: "plans/1.md" })], NOW);
		expect(ids(round.ready)).toEqual([]);
		expect(ids(round.unassigned)).toEqual(["1"]);
	});

	test("a card with no plan file to execute against is not ready", () => {
		// A card planned before the artifact rule: it owes the contract, not a signature.
		const round = buildRound([pool("1", { contract: SIGNED })], NOW);
		expect(ids(round.ready)).toEqual([]);
		expect(ids(round.unassigned)).toEqual(["1"]);
	});

	test("a card waiting on an open one is not ready, because a claim would refuse it", () => {
		const waiting = buildRound([signed("1", { dependsOn: ["2"] }), pool("2")], NOW);
		expect(ids(waiting.ready)).toEqual([]);
		expect(ids(waiting.unassigned)).toEqual(["1", "2"]);
		// A finished dependency is what a link is for: it stops holding the card back.
		const free = buildRound([signed("1", { dependsOn: ["2"] }), pool("2", { lane: "done" })], NOW);
		expect(ids(free.ready)).toEqual(["1"]);
	});

	test("a shelf wins over a signature, and a held card is never in the pool at all", () => {
		const round = buildRound(
			[
				signed("1", { waiting: { why: "waiting on the release", by: "gavin", at: NOW } }),
				signed("2", { lane: "plan", owner: { id: "s-1", label: "billing-core" } }),
			],
			NOW,
		);
		expect(ids(round.ready)).toEqual([]);
		expect(ids(round.shelved)).toEqual(["1"]);
		expect(ids(round.unassigned)).toEqual([]);
	});

	test("a contract whose wording moved under its sign is not ready either", () => {
		// The sign is what `ready` promises a night session: a card whose approval the contract outgrew
		// would be handed out and then refused at the claim (#1532).
		const stale = { ...signed("1"), contract: { ...SIGNED, goal: "a different promise" } };
		const round = buildRound([stale], NOW);
		expect(ids(round.ready)).toEqual([]);
		expect(ids(round.unassigned)).toEqual(["1"]);
	});

	test("a board with nothing signed keeps every pool count it had", () => {
		// The acceptance in one case: the count is additive. Four pool cards, none signed, and the
		// groups are exactly the ones the read produced before `ready` existed.
		const cards = [
			pool("1"),
			pool("2", { contract: { ...SIGNED, approved: undefined }, planPath: "plans/2.md" }),
			pool("3", { waiting: { why: "later", by: "gavin", at: NOW } }),
			pool("4", { lane: "plan", owner: { id: "s-1", label: "billing-core" } }),
		];
		const round = buildRound(cards, NOW);
		expect(ids(round.ready)).toEqual([]);
		expect(ids(round.unassigned)).toEqual(["1", "2"]);
		expect(ids(round.shelved)).toEqual(["3"]);
		expect(ids(round.unplanned)).toEqual(["4"]);
	});

	test("the rollup names the ready ids, in its headline and in its own group", () => {
		const cards = [signed("1"), signed("2"), pool("3")];
		const round = buildRound(cards, NOW);
		const text = formatRound(cards, round);
		expect(text.split("\n")[0]).toStartWith("0 owners · 3 features · 2 ready · 1 unassigned");
		// The ids, because an id is what the next verb takes.
		expect(text).toContain("ready (2): #1, #2");
		expect(text).toContain("unassigned (1): #3");
		// No `kind`: a ready card owes nobody a signature, so the page's decisions line drops it.
		const ready = roundTally(cards, round).find((entry) => entry.label === "ready");
		expect(ready?.kind).toBeUndefined();
		expect(ready?.word).toBe("2 ready");
	});
});
