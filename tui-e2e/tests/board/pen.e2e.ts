/**
 * The person's pen on a card in the terminal: `/board hold` parks it with the reason on the record,
 * `/board lift` returns it to the lane its own facts derive, and `/next` refuses while this session
 * still holds a card in plan or execute.
 */

import { test } from "node:test";
import { CARDS, withBoard } from "../../fixtures/board.ts";
import { CASE_TIMEOUT_MS } from "../../fixtures/pi.ts";

test("holds a card with the person's reason and lifts it back to its derived lane", {
	timeout: CASE_TIMEOUT_MS,
}, async () => {
	await withBoard(
		{
			caseName: "board-hold-lift",
			turns: [
				{
					prompt: "take the flow card",
					steps: [{ toolCall: { name: "card", args: { action: "take", id: "$cards.flow" } } }],
				},
			],
		},
		async (session, facts) => {
			const id = facts.cards.flow;
			const why = "waiting on legal";
			await session.prompt("take the flow card");

			await session.command(`/board hold ${id} --why ${why}`);
			await session.waitText(`board: #${id} is held`);

			await session.command("/board");
			await session.waitText(`blocked: ${why}`);
			await session.expectText(CARDS.flow);

			await session.command(`/board lift ${id}`);
			await session.waitText(`board: #${id} is lifted — back in plan.`);

			await session.command("/board");
			await session.waitText(CARDS.flow);
			await session.expectText(`blocked: ${why}`, { not: true });
		},
	);
});

test("/next refuses while this session holds a card in plan", { timeout: CASE_TIMEOUT_MS }, async () => {
	await withBoard(
		{
			caseName: "board-next-refuses",
			turns: [
				{
					prompt: "take the flow card",
					steps: [{ toolCall: { name: "card", args: { action: "take", id: "$cards.flow" } } }],
				},
			],
		},
		async (session, facts) => {
			const id = facts.cards.flow;
			await session.prompt("take the flow card");
			await session.command("/next");
			await session.waitText(`next: #${id} in plan is still yours`);
			await session.expectText(`card release ${id}`);
		},
	);
});
