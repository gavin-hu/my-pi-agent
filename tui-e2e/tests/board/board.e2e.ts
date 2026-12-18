/**
 * The board in a real Pi terminal, driven through the real extension commands and tools.
 */

import { test } from "node:test";
import { CARDS, withBoard } from "../../fixtures/board.ts";
import { CASE_TIMEOUT_MS } from "../../fixtures/pi.ts";

test("draws each lane with the seeded cards", { timeout: CASE_TIMEOUT_MS }, async () => {
	await withBoard(
		{
			caseName: "board-draws-lanes",
			turns: [
				{
					prompt: "list the board with the card tool",
					steps: [{ toolCall: { name: "card", args: { action: "list" } } }],
				},
			],
		},
		async (session) => {
			await session.command("/board");
			await session.waitText("Backlog");
			await session.expectText(CARDS.flow);
			await session.expectText(CARDS.backlog);
			await session.expectText("Execute");
			await session.expectText(CARDS.working);

			await session.command("/team");
			await session.waitText("done");

			await session.prompt("list the board with the card tool");
			await session.press("ctrl+o");
			await session.expectText(CARDS.flow);
			await session.expectText(CARDS.backlog);
			await session.expectText(CARDS.working);
		},
	);
});

test("shows a card's summary and closes nothing behind it", { timeout: CASE_TIMEOUT_MS }, async () => {
	await withBoard(
		{
			caseName: "board-card-summary",
			turns: [
				{
					prompt: "show the working card",
					steps: [{ toolCall: { name: "card", args: { action: "show", id: "$cards.working" } } }],
				},
			],
		},
		async (session) => {
			await session.prompt("show the working card");
			await session.press("ctrl+o");
			await session.expectText(CARDS.working);
			await session.expectText("billing-core");
			await session.expectText("high");
			await session.expectText("execute");
		},
	);
});

test("shows a new card written to the store", { timeout: CASE_TIMEOUT_MS }, async () => {
	await withBoard(
		{
			caseName: "board-new-card",
			turns: [
				{
					prompt: "add a card for CSV totals",
					steps: [
						{
							toolCall: {
								name: "card",
								args: { action: "add", title: "Add CSV totals", paths: ["src/reports/totals"] },
							},
						},
					],
				},
			],
		},
		async (session) => {
			await session.command("/board");
			await session.waitText(CARDS.flow);
			await session.expectText("Add CSV totals", { not: true });

			await session.prompt("add a card for CSV totals");

			await session.command("/board");
			await session.waitText("Add CSV totals");
		},
	);
});
