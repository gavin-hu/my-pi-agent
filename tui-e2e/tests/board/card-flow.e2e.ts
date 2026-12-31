/**
 * One card advancing through the real `card` tool and the keyboard `/board sign`, with the
 * rendered board and record rows following each lane and signature.
 */

import { test } from "node:test";
import { CARDS, FLOW_CONTRACT, withBoard } from "../../fixtures/board.ts";
import { CASE_TIMEOUT_MS } from "../../fixtures/pi.ts";

test("walks a card from backlog to done through the shipped gates", { timeout: CASE_TIMEOUT_MS }, async () => {
	await withBoard(
		{
			caseName: "card-flow",
			turns: [
				{
					prompt: "take the flow card",
					steps: [{ toolCall: { name: "card", args: { action: "take", id: "$cards.flow" } } }],
				},
				{
					prompt: "record the contract",
					steps: [
						{
							toolCall: {
								name: "card",
								args: {
									action: "contract",
									id: "$cards.flow",
									contract: {
										path: "$planPath",
										goal: FLOW_CONTRACT.goal,
										acceptance: FLOW_CONTRACT.acceptance,
										scopeOut: FLOW_CONTRACT.scopeOut,
										verify: FLOW_CONTRACT.verify,
									},
								},
							},
						},
					],
				},
				{
					prompt: "present the contract",
					steps: [{ toolCall: { name: "card", args: { action: "present", id: "$cards.flow" } } }],
				},
				{
					prompt: "verify the run",
					steps: [{ toolCall: { name: "card", args: { action: "verify", id: "$cards.flow" } } }],
				},
				{
					prompt: "present the run",
					steps: [{ toolCall: { name: "card", args: { action: "present", id: "$cards.flow" } } }],
				},
				{
					prompt: "show the landed card",
					steps: [{ toolCall: { name: "card", args: { action: "show", id: "$cards.flow" } } }],
				},
			],
		},
		async (session, facts) => {
			const id = facts.cards.flow;
			await session.command("/board");
			await session.waitText(CARDS.flow);

			await session.prompt("take the flow card");
			await session.expectText(`#${id}\\s+plan.*Export orders as CSV`, { regex: true });

			await session.prompt("record the contract");
			await session.expectText(`#${id}\\s+plan.*Export orders as CSV`, { regex: true });

			await session.prompt("present the contract");
			await session.command(`/board sign ${id}`);
			await session.waitText("contract approved");
			await session.command("/board");
			await session.expectText("Execute");
			await session.expectText(`#${id}\\s+\\S+.*Export orders as CSV`, { regex: true });

			await session.prompt("verify the run");

			await session.prompt("present the run");
			await session.command(`/board sign ${id}`);
			await session.waitText("spot-checked");

			await session.command(`/board land ${id}`);
			await session.waitText("landed");

			await session.prompt("show the landed card");
			await session.expectText(`#${id}\\s+done.*Export orders as CSV`, { regex: true });
		},
	);
});
