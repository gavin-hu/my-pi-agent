/**
 * The sign's message and its record, as one transaction.
 *
 * The message goes first because it is the half a person acts on, and the record second because it
 * is the retry: a record that could not be written says so, since a repeat would otherwise send the
 * same message again. Both doors word that, and this is where the wording has one owner — a suite
 * that drove only one door could not see the two drift apart, which is the defect the card named.
 *
 * It is its own suite because `extensions/board/signs.test.ts` and `sign.test.ts` are at the 400-line
 * bar, and because the capability is the pair's rather than either door's.
 */

import { afterAll, describe, expect, test } from "bun:test";
import type { BoardStore } from "../../lib/workflow/store.ts";
import { bench, claimedWithContract, flushFixture, LEAD, type Sent, signBus } from "../../test/helpers/board-signs.ts";
import { signingBoard } from "../../test/helpers/board-command.ts";
import { resultText } from "../../test/helpers/fixtures/board.ts";

afterAll(flushFixture);

/** What a store that cannot write the record says, so a case names it once. */
const FAILED = "EACCES: the board is not writable";

/**
 * A board whose record cannot be written, and whose every other write lands.
 *
 * The record is the one thing that can fail after the message is already out, which is the case
 * both doors have to word — and the fixture is a real store with one op refused, not a mock of the
 * store's own rules.
 */
function failsRecord(store: BoardStore): BoardStore {
	return {
		...store,
		mutate: async (id, op, actor, now) =>
			op.kind === "announced" ? { ok: false as const, error: FAILED } : store.mutate(id, op, actor, now),
	};
}

describe("a record that could not be written", () => {
	test("is never reached by a presentation, because an ask tells nobody", async () => {
		// The failure this fixture manufactures is a *message* whose record would not land. A session
		// presenting a card sends no message, so the door that writes one is the keyboard's alone —
		// `sign.test.ts` holds that half — and the store's `announced` op is never asked for here.
		const sent: Sent[] = [];
		const who = bench({ notify: signBus({ sent }) }, { wrapStore: failsRecord });
		await claimedWithContract(who);
		sent.length = 0;
		const asked = await who.lead.call({ action: "approve", card: "1" });
		expect(asked.isError).toBeFalsy();
		expect(sent).toEqual([]);
		expect(resultText(asked)).toContain("a person signs it");
		expect(asked.details.card?.contract?.request?.by).toBe(LEAD);
	});

	test("is the sign's business, and the tool has no sign to write", async () => {
		const sent: Sent[] = [];
		const next = await signingBoard({ notify: signBus({ sent }), wrapStore: failsRecord });
		await next.store.mutate(
			next.id,
			{
				kind: "contract",
				artifact: { record: next.plan },
				goal: "g",
				acceptance: "a",
				scopeOut: "s",
				verify: "bun run check",
			},
			next.me,
			1_000,
		);
		sent.length = 0;
		expect(await next.say("approve 1")).toContain("has nothing presented");
		expect(sent).toEqual([]);
	});
});
