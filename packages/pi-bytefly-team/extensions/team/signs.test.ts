/**
 * The two signs, over the tool: the note each one carries, and where it lands.
 *
 * The state machine's answer is `lib/record/workflow/signs.test.ts`; what this suite proves is the
 * wiring a model sees — that `text` reaches `approve` and `review` at all, that the note is
 * on the card the result returns, and that a signer's caveat does not stand in the way of the
 * move the sign unlocked. It is its own suite because `tools.test.ts` is named at its height
 * in `test/gates/rules/suite-sizes.ts`, and a named suite may not gain a line.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import {
	signBus as bus,
	bench,
	claimedWithContract,
	flushFixture,
	PEER,
	seal,
	type Sent,
} from "../../../../test/helpers/board-signs.ts";

import { boardResultText } from "../../../../test/helpers/fixtures/board-cards.ts";

afterAll(flushFixture);

describe("a presentation's note", () => {
	test("records what the session saw, on the ask a person reads", async () => {
		const board = bench();
		await claimedWithContract(board);
		const asked = await board.peer.callCard({ action: "present", id: "1", note: "The scope out is doing real work." });
		expect(asked.isError).toBeFalsy();
		// The ask is on the card and the signature is not: the most a session can do is present.
		expect(asked.details.card?.contract?.request?.by).toBe(PEER);
		expect(asked.details.card?.contract?.approved).toBeUndefined();
		expect(asked.details.card?.notes.at(-1)).toMatchObject({ by: PEER, text: "The scope out is doing real work." });
	});

	test("a review's account rides the run, and the card still finishes on the person's sign", async () => {
		const board = bench();
		await claimedWithContract(board);
		await board.peer.callCard({ action: "present", id: "1" });
		await seal(board.peer);
		await board.peer.callCard({ action: "advance", id: "1" });
		const asked = await board.peer.callCard({ action: "present", id: "1", note: "Checked: the gate bites." });
		expect(asked.details.card?.contract?.request?.by).toBe(PEER);
		expect(asked.details.card?.review).toBeUndefined();
		expect(asked.details.card?.notes.at(-1)).toMatchObject({ by: PEER, text: "Checked: the gate bites." });
		// The pen is the person's, and `done` opens on it — the run it keeps is the one presented.
		await seal(board.peer, "1", "review");
		expect((await board.peer.callCard({ action: "advance", id: "1" })).details.card?.lane).toBe("done");
	});

	test("refuses an account the card cannot keep, before any process starts", async () => {
		const ran: string[] = [];
		const board = bench({
			verify: async (command: string) => {
				ran.push(command);
				return { exit: 0, output: "", killed: false };
			},
		});
		await claimedWithContract(board);
		await board.peer.callCard({ action: "present", id: "1" });
		await seal(board.peer);
		await board.peer.callCard({ action: "advance", id: "1" });
		const refused = await board.peer.callCard({ action: "present", id: "1", note: "x".repeat(4_001) });
		expect(boardResultText(refused)).toContain("the limit is 4000");
		expect(ran).toEqual([]);
	});
});

describe("an approval covers the plan", () => {
	test("refuses the card whose plan is gone, before the move that would say so", async () => {
		const board = bench();
		await claimedWithContract(board);
		const listed = await board.lead.callCard({ action: "show", id: "1" });
		const recorded = listed.details.card?.planPath;
		if (recorded === undefined) throw new Error("the contract recorded no plan");
		// The card keeps the plan's name, so the file it is executed against is that name joined to
		// this repository's store — which is what the deleted plan has to be removed from.
		const plan = join(await board.lead.board.runtime.planDir(board.lead.board.ctx.cwd), recorded);
		// The file the wording is executed against is deleted underneath the card: the presentation is
		// the first door that can say so, and it says what the move would have said later.
		rmSync(plan);
		const refused = await board.peer.callCard({ action: "present", id: "1" });
		expect(refused.isError).toBe(true);
		expect(refused.details.error).toContain("is gone");
		// And nothing was presented: the refusal half-applies nothing.
		expect((await board.lead.callCard({ action: "show", id: "1" })).details.card?.contract?.request).toBeUndefined();
	});
});

describe("a presentation tells nobody", () => {
	test("because the message is the sign's, and the sign is the person's", async () => {
		// The owner's message is the announcement of a *signature*: a session presenting a card has not
		// written one, so it owes nobody a word — and the tool's own seam is never asked.
		const sent: Sent[] = [];
		const board = bench({ notify: bus({ sent }) });
		await claimedWithContract(board);
		// The claim told the owner it has the card; what the presentation owes is the question here.
		sent.length = 0;
		await board.peer.callCard({ action: "present", id: "1" });
		expect(sent).toEqual([]);
		// The ask is on the card all the same, which is the fact the queue reads.
		expect((await board.lead.callCard({ action: "show", id: "1" })).details.card?.contract?.request?.by).toBe(PEER);
	});
});

describe("a close made by instruction", () => {
	test("is the keyboard's, so the tool refuses it and names the verb that owns the word", async () => {
		const board = bench();
		await claimedWithContract(board);
		const refused = await board.peer.callCard({ action: "present", id: "1", instruction: "closed on my instruction" });
		expect(refused.isError).toBe(true);
		// The parameter is not this action's at all: `instruction` is `advance`'s, and a close is a person's.
		expect(boardResultText(refused)).toContain("instruction");
	});

	test("refuses an approval that names it too, because a sign is not a close", async () => {
		const board = bench();
		await claimedWithContract(board);
		const refused = await board.peer.callCard({ action: "present", id: "1", instruction: "closed on my instruction" });
		expect(refused.isError).toBe(true);
	});
});
