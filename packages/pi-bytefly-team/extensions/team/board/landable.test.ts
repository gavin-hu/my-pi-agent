/**
 * The landing debt a round names: a signed execution nobody has published.
 *
 * The sign says the work was read; the landing is the push that records it, and the one hand that can
 * make it is the seat's or the keyboard's — never the session holding the card (#1746, #1747). So this
 * is the one group on the rollup whose remedy is the seat's move rather than a signature, and it is
 * derived from one predicate ({@link landOwed}) that the card's row, the seat's line and the landing
 * door's refusal ask too. Split from `round.test.ts`: that suite is at its bar and this is one
 * capability rather than one more grouping case.
 */

import { describe, expect, test } from "bun:test";
import { type Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { promiseEvidence } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { boardCard } from "../../../../../test/helpers/fixtures/board-cards.ts";
import { buildRound } from "./round.ts";

const NOW = 1_000_000;

/** An executing card whose sign covers the promise the card states, as `readCard` stamps one. */
function signed(id: string, overrides: Partial<Card> = {}): Card {
	const base = boardCard(id, {
		lane: "execute",
		owner: { id: `s-${id}`, label: "billing-core" },
		planPath: `plans/${id}.md`,
		updatedAt: NOW,
		...overrides,
	});
	const review = base.review === undefined ? undefined : { ...base.review, evidence: promiseEvidence(base) };
	return { ...base, ...(review === undefined ? {} : { review }) };
}

/** The run a landing refuses without: the commit, the branch and the words a merge will carry. */
const RUN = {
	cmd: "true",
	exit: 0,
	at: NOW,
	root: "/tree",
	branch: "worktree-one",
	sha: "1".repeat(40),
	subject: "merge(team): the debt on the line (#1)",
};

describe("the landing a round owes", () => {
	test("names a signed execution nothing has landed", () => {
		const round = buildRound([signed("1", { review: { by: "gavin", at: NOW, verified: RUN } })], NOW);
		expect(round.landable.map((card) => card.id)).toEqual(["1"]);
	});

	test("asks nothing of a sign that names no run, because the door would refuse it", () => {
		// A spot-check records the commit, the branch and the merge subject, or the landing has nothing
		// to prove the push against: this is the same three facts `landCardDoor` refuses a card without.
		const round = buildRound([signed("2", { review: { by: "gavin", at: NOW } })], NOW);
		expect(round.landable).toEqual([]);
	});

	test("stops owing the landing once the card records one", () => {
		const round = buildRound(
			[
				signed("3", {
					review: { by: "gavin", at: NOW, verified: RUN },
					landed: { sha: "2".repeat(40), at: NOW },
				}),
			],
			NOW,
		);
		expect(round.landable).toEqual([]);
	});

	test("reads the lane, not the sign: a done card closed by instruction carries no landing", () => {
		// A close by instruction writes `done` with no `landed` at all, so the lane check is load-bearing:
		// without it every hand-closed card would read as a landing the seat still owes.
		const closed = signed("4", {
			lane: "done",
			review: { by: "gavin", at: NOW, verified: RUN, byInstruction: "the merge is the proof" },
		});
		expect(buildRound([closed], NOW).landable).toEqual([]);
	});
});
