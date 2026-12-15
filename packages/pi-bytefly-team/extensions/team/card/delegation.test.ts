/**
 * The contract's delegation fields: conservation by default, tightening by ceiling, and a digest that
 * keeps a legacy approval speaking while an edit to any delegated word moves it.
 */

import { describe, expect, test } from "bun:test";
import { isContract } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { promiseEvidence, speaks } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import {
	accepted,
	applyOp,
	boardOf,
	claimed,
	CONFIG,
	CORE,
	CONTRACT,
	LEAD,
	NOW,
	PERSON,
	proved,
	provedFor,
	refusal,
	stepOf,
	written,
} from "../../../../../test/helpers/fixtures/board-rules.ts";
import type { CardOp } from "./answer.ts";
import { boardConfig, type BoardConfig } from "./config.ts";
import { formatCard } from "./row.ts";

/** A contract op for one claimed card, with the plan proof the board asks for. */
function contractCard(overrides: Partial<Extract<CardOp, { kind: "contract" }>>, config: BoardConfig = CONFIG) {
	const card = claimed(CORE);
	const op: CardOp = { kind: "contract", artifact: proved(), ...CONTRACT, ...overrides };
	return accepted(applyOp(card, op, CORE, NOW, boardOf(card), config)).card;
}

const WIDE: BoardConfig = boardConfig({
	wip: CONFIG.wip,
	authority: "lead",
	waiver: "lead",
	contract: { deps: "open", tests: "lead", paths: "open" },
});

describe("the five delegation fields a contract records", () => {
	test("materializes the board's defaults on a new contract write", () => {
		const card = contractCard({}, WIDE);
		expect(card.contract).toMatchObject({
			authority: "lead",
			waiver: "lead",
			deps: "open",
			tests: "lead",
			paths: "open",
		});
	});

	test("clamps authority and waiver to the stricter of board and card", () => {
		expect(contractCard({ authority: "person", waiver: "off" }, WIDE).contract).toMatchObject({
			authority: "person",
			waiver: "off",
		});
		const closedBoard = boardConfig({ wip: CONFIG.wip, authority: "person", waiver: "off" });
		expect(contractCard({ authority: "lead", waiver: "lead" }, closedBoard).contract).toMatchObject({
			authority: "person",
			waiver: "off",
		});
	});

	test("clamps an unknown word to the safe default", () => {
		const card = contractCard({ authority: "autonomous", waiver: "always", deps: "wild" }, WIDE);
		expect(card.contract).toMatchObject({
			authority: "person",
			waiver: "off",
			deps: "closed",
		});
	});

	test("accepts the three check rules freely for deps, tests and paths", () => {
		const card = contractCard({ deps: "open", tests: "lead", paths: "closed" }, WIDE);
		expect(card.contract).toMatchObject({ deps: "open", tests: "lead", paths: "closed" });
	});

	test("keeps an existing delegation field when a later edit names only the promise", () => {
		const first = contractCard({ deps: "open", tests: "lead" }, WIDE);
		const edited = accepted(
			applyOp(
				first,
				{ kind: "contract", artifact: proved(), goal: "a changed promise" },
				CORE,
				NOW,
				boardOf(first),
				WIDE,
			),
		).card;
		expect(edited.contract).toMatchObject({ deps: "open", tests: "lead", goal: "a changed promise" });
	});

	test("a legacy contract without delegation still reads", () => {
		expect(isContract(CONTRACT)).toBe(true);
		expect(isContract({ ...CONTRACT, authority: "root" })).toBe(false);
		expect(isContract({ ...CONTRACT, deps: "everywhere" })).toBe(false);
	});
});

describe("the digest covers delegation only when stated", () => {
	const LEGACY = { goal: "g", acceptance: "a", scopeOut: "s", verify: "bun run check" };

	test("keeps an old six-term approval speaking", () => {
		const base = written();
		const card = {
			...base,
			contract: {
				...LEGACY,
				approved: { by: "the person", at: 1, evidence: promiseEvidence({ contract: LEGACY, planPath: base.planPath }) },
			},
		};
		expect(speaks(card, "approve")?.by).toBe("the person");
	});

	test("moves the digest when any delegation field is added or changed", () => {
		const base = promiseEvidence({ contract: LEGACY });
		for (const [field, value] of [
			["authority", "lead"],
			["waiver", "lead"],
			["deps", "open"],
			["tests", "lead"],
			["paths", "closed"],
		] as const) {
			expect(promiseEvidence({ contract: { ...LEGACY, [field]: value } }), field).not.toBe(base);
		}
		expect(promiseEvidence({ contract: { ...LEGACY, deps: "open" } })).not.toBe(
			promiseEvidence({ contract: { ...LEGACY, deps: "lead" } }),
		);
	});
});

describe("the effective ceilings at the gates", () => {
	test("a card's waiver off disables a board's lead waiver", () => {
		const config = boardConfig({ wip: CONFIG.wip, authority: "lead", waiver: "lead" });
		const plan = contractCard({ waiver: "off" }, config);
		const presented = stepOf(plan, { kind: "present", sign: "approve", artifact: provedFor(plan) }, CORE, config);
		const approvedCard = stepOf(presented, { kind: "approve", artifact: provedFor(plan) }, PERSON, config);
		const executingCard = stepOf(
			approvedCard,
			{ kind: "move", lane: "execute", artifact: provedFor(approvedCard) },
			CORE,
			config,
		);
		const asked = stepOf(
			executingCard,
			{ kind: "present", sign: "review", verified: { cmd: "bun run check", exit: 0, at: 1 } },
			CORE,
			config,
		);
		const refused = refusal(
			applyOp(asked, { kind: "review", override: "the merge is the proof" }, LEAD, NOW, boardOf(asked), config),
		);
		expect(refused).toContain("team.pen.waiver");
		expect(refused).toContain("this card's contract says `off`");
	});

	test("a card's authority person tightens a lead board's signer", () => {
		const plan = contractCard({ authority: "person" }, CONFIG);
		const presented = stepOf(plan, { kind: "present", sign: "approve", artifact: provedFor(plan) }, CORE);
		const refused = refusal(
			applyOp(presented, { kind: "approve", artifact: provedFor(presented) }, LEAD, NOW, boardOf(presented), CONFIG),
		);
		expect(refused).toContain("team.pen.authority");
	});
});

describe("the delegation shown to a reader", () => {
	test("prints each stated field under the contract in `card show`", () => {
		const card = contractCard({ authority: "lead", waiver: "off", deps: "open", tests: "lead", paths: "open" }, WIDE);
		const text = formatCard(card, undefined, NOW);
		for (const line of ["authority: lead", "waiver: off", "deps: open", "tests: lead", "paths: open"]) {
			expect(text).toContain(`  ${line}`);
		}
		// A legacy contract prints none of the five, keeping the older block shape readable.
		const legacy = { ...written(), contract: { ...CONTRACT } };
		expect(formatCard(legacy, undefined, NOW)).not.toContain("  authority:");
	});
});
