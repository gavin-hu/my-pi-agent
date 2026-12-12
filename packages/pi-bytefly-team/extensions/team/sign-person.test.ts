/**
 * The person's sign on both gates, and the word a card file keeps for it.
 *
 * Every board is a no-lead board since #1121: there is no configured name whose signature the gates
 * take, so the keyboard is the one signer and `the person` is the author a card records. Both halves
 * are proved together because either one alone reads as broken — a session is told whose the
 * signature is, and `/board sign` still opens both gates.
 *
 * It is its own suite because `signs.test.ts` and `sign.test.ts` are at the 400-line bar, and because
 * the capability is the person's rather than either door's.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { PERSON_SIGN } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { PEER_ID, bench, claimedWithContract, flushFixture } from "../../../../test/helpers/board-signs.ts";
import { signingBoard } from "../../../../test/helpers/board-command.ts";
import { boardResultText } from "../../../../test/helpers/fixtures/board-cards.ts";

afterAll(flushFixture);

/** The clause a sign carries when nobody could be told: this harness registers no `session-bus`. */
const NOT_TOLD = " · agent-slead was not told (the session bus is not loaded)";

describe("the person's sign", () => {
	test("presents only for the holder or the seat, and records the ask as the holder's", async () => {
		const board = bench();
		await claimedWithContract(board);
		// A stranger is neither the holder nor the seat, so it is told so, and the ask it cannot make
		// writes nothing.
		const refused = await board.lead.callCard({ action: "present", id: "1" });
		expect(boardResultText(refused)).toContain("#1 is presented by its holder or the seat");
		const asked = await board.peer.callCard({ action: "present", id: "1" });
		expect(asked.details.card?.contract?.request?.by).toBe(PEER_ID);
		expect(asked.details.card?.contract?.approved).toBeUndefined();
	});

	test("signs both gates at the keyboard, and the record says `the person`", async () => {
		const board = await signingBoard();
		await board.store.mutate(
			board.id,
			{
				kind: "contract",
				artifact: { record: board.plan },
				goal: "g",
				acceptance: "a",
				scopeOut: "s",
				verify: "bun run check",
			},
			board.me,
			1_000,
		);
		// The holder presents, and the person's word signs it: the record has nobody else to name.
		await board.store.mutate(
			board.id,
			{ kind: "present", sign: "approve", artifact: { record: board.plan } },
			board.me,
			1_000,
		);
		expect(await board.say("sign 1")).toBe(`board: #1 contract signed by ${PERSON_SIGN}${NOT_TOLD}`);
		// The approval opens `execute` though no session is named: the person's sign is the gate.
		expect(
			(
				await board.store.mutate(
					board.id,
					{ kind: "move", lane: "execute", artifact: { record: board.plan } },
					board.me,
					1_000,
				)
			).ok,
		).toBe(true);
		// The review's run is the presentation's, and its tree is the one the tool would have named.
		const root = board.store.root();
		await board.store.mutate(
			board.id,
			{ kind: "present", sign: "review", verified: { cmd: "bun run check", exit: 0, at: 1_000, root } },
			board.me,
			1_000,
		);
		expect(await board.say("sign 1")).toContain(`board: #1 work signed by ${PERSON_SIGN}`);
		// Recorded under the person's own word, with the run the contract named as its evidence.
		expect((await board.store.read(board.id))?.review).toMatchObject({
			by: PERSON_SIGN,
			at: 1_000,
			person: true,
			verified: { cmd: "bun run check", exit: 0 },
		});
		board.temps.flush();
	});
});
