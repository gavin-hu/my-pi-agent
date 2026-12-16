/**
 * Which sign still speaks for a card: the evidence it recorded, against the promise the card makes now.
 *
 * The board's readers — the lead's queue (`gateOf`), the card's reason line (`reasonFor`), the `done`
 * gate (`spotCheckRefusal`) and the landing door — ask this one rule, and the sign that re-makes a
 * stamp asks it too, so these are the rule's own cases: what a sign covers, when a note leaves it
 * speaking, and when a changed promise stops it. A suite of its own because that question is what the
 * readers used to disagree about, and `lead.test.ts` is at its height in `test/gates/rules/suite-sizes.ts`.
 */

import { afterAll, describe, expect, test } from "bun:test";
import {
	CORE,
	NOW,
	PERSON,
	presentedReview,
	stepOf,
	verifying,
} from "../../../../../test/helpers/fixtures/board-rules.ts";
import { boardResultText, numberedCard } from "../../../../../test/helpers/fixtures/board-cards.ts";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { advance, permissiveStore } from "../../../../../test/helpers/board-flow.ts";
import { type Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import type { Contract } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { promiseEvidence, speaks } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { laneOf } from "@gavin-hu/pi-bytefly/lib/record/board/lane.ts";
import { gateOf } from "../board/round.ts";
import { reasonFor } from "@gavin-hu/pi-bytefly-team/extensions/team/card/reason.ts";
import { droppedLine, presentGate } from "@gavin-hu/pi-bytefly-team/extensions/team/card/signs.ts";
import { mutate } from "./writes.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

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
	test("a reworded contract keeps the approval and shows the wording moved", () => {
		// #1540's own demonstration: this card's contract was reworded twice while the pen's approval stood,
		// because a promise's digest never moves for a title. The record keeps the sign and the line says it
		// stopped speaking, which is the whole of what lets the pen read the words before re-signing.
		const signed = approvedOn({ lane: "plan" });
		const reworded: Card = {
			...signed,
			contract: { ...signed.contract, goal: "the webhook accepts refunds" } as Card["contract"],
		};
		expect(speaks(reworded, "approve")).toBeUndefined();
		expect(reworded.contract?.approved).toBeDefined();
		expect(reasonFor(reworded, () => "1m")?.text).toContain("the wording changed");
	});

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

	test("a card-shaped edit that leaves the merge subject alone keeps the spot-check speaking", () => {
		// #1049's shape: presented green, then the holder cleared a dead `dependsOn` and raised the priority.
		// Neither reaches the words the merge will carry, so the sign still speaks and the reply says nothing.
		const signed = stepOf(
			presentedReview(verifying(), { cmd: "bun run check", exit: 0, at: NOW }),
			{ kind: "review" },
			PERSON,
		);
		const edited = stepOf(signed, { kind: "edit", dependsOn: [], type: "bug", priority: "high" }, CORE);
		expect(speaks(edited, "review")).toMatchObject({ by: signed.review?.by });
		expect(droppedLine(signed, edited)).toBeUndefined();
	});

	test("an edit that derives a different subject drops the spot-check and says so", () => {
		// #1535's shape: a spot-check signed one sentence, and a retitle — or a rescoping — leaves the merge
		// about to carry another. The sign goes with it, the approval it was executed under stays, and the
		// reply names the drop instead of leaving the holder to meet it at the next refusal.
		const signed = stepOf(
			presentedReview(verifying(), { cmd: "bun run check", exit: 0, at: NOW }),
			{ kind: "review" },
			PERSON,
		);
		const retitled = stepOf(signed, { kind: "edit", title: "a different outcome" }, CORE);
		expect(speaks(retitled, "review")).toBeUndefined();
		expect(speaks(retitled, "approve")).toBeDefined();
		// The drop hands the signature back to `present` rather than to nothing.
		expect(presentGate(retitled, "review", CORE)).toBeUndefined();
		expect(droppedLine(signed, retitled)).toContain("merge subject moved");
		// The paths half of the derivation moves the subject just as a title does.
		const rescoped = stepOf(signed, { kind: "edit", paths: ["extensions/team/card/"] }, CORE);
		expect(speaks(rescoped, "review")).toBeUndefined();
		// A parked card is named the door its lane opens: `present` refuses until the park is answered.
		const parked = stepOf(signed, { kind: "move", lane: "blocked", why: "waiting on the owner" }, CORE);
		const parkedEdit = stepOf(parked, { kind: "edit", title: "a different outcome" }, CORE);
		expect(speaks(parkedEdit, "review")).toBeUndefined();
		expect(droppedLine(parked, parkedEdit)).toContain(`\`card resume #${parkedEdit.id}\` first, then \`card present`);
	});
});

describe("an edit's reply reads the write's own cards", () => {
	/** A card in `execute`, owned by `CORE`, with its contract approved. */
	async function executing(store: ReturnType<typeof permissiveStore>): Promise<string> {
		const made = await store.create({ title: "Billing webhook accepts orders", paths: ["src/billing"] }, CORE, NOW);
		await advance(store, made.id, "execute", { owner: CORE }, NOW);
		return made.id;
	}

	/** The run a spot-check answers, matching the contract `advance` wrote. */
	const RUN = { cmd: "bun run check", exit: 0, at: NOW };

	test("a concurrent resign before the lock leaves no retirement sentence", async () => {
		// The old pre-read saw a signed card and the edit afterward saw none, so the reply claimed a retirement
		// the edit did not make. The locked write's own `previous` is already resigned, so there is nothing to say.
		const dir = temps.track(tempDir("pi-edit-retirement-"));
		const peer = permissiveStore(dir);
		let armed = false;
		const store = permissiveStore(dir, {
			beforeWrite: async (id, kind) => {
				if (!armed || kind !== "edit") return;
				armed = false;
				const resigned = await peer.mutate(id, { kind: "resign" }, CORE, NOW + 1);
				if (!resigned.ok) throw new Error(resigned.error);
			},
		});
		const id = await executing(store);
		const presented = await store.mutate(id, { kind: "present", sign: "review", verified: RUN }, CORE, NOW);
		if (!presented.ok) throw new Error(presented.error);
		const signed = await store.mutate(id, { kind: "review" }, PERSON, NOW);
		if (!signed.ok) throw new Error(signed.error);
		armed = true;

		const edited = await mutate(
			store,
			"edit",
			CORE,
			NOW + 2,
			id,
			{ kind: "edit", title: "A different outcome" },
			async () => undefined,
		);
		expect(boardResultText(edited)).not.toContain("merge subject moved");
	});

	test("a concurrent review before the lock names the spot-check as the retired sign", async () => {
		// The old pre-read saw only a presented ask, so the reply named a presented run. The locked write read
		// the spot-check another session had just signed, and that is the sign its edit retires.
		const dir = temps.track(tempDir("pi-edit-retirement-"));
		const peer = permissiveStore(dir);
		let armed = false;
		const store = permissiveStore(dir, {
			beforeWrite: async (id, kind) => {
				if (!armed || kind !== "edit") return;
				armed = false;
				const signed = await peer.mutate(id, { kind: "review" }, PERSON, NOW + 1);
				if (!signed.ok) throw new Error(signed.error);
			},
		});
		const id = await executing(store);
		const presented = await store.mutate(id, { kind: "present", sign: "review", verified: RUN }, CORE, NOW);
		if (!presented.ok) throw new Error(presented.error);
		armed = true;

		const edited = await mutate(
			store,
			"edit",
			CORE,
			NOW + 2,
			id,
			{ kind: "edit", title: "A different outcome" },
			async () => undefined,
		);
		expect(boardResultText(edited)).toContain("the spot-check (and any presented ask) is gone");
	});
});
