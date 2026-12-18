/**
 * The team round in a real Pi terminal, paired with the web team e2e suites: `/team` over the
 * seeded board and a real bus record, the membership doors writing and reporting, and the
 * card/ask facts the Team tab reads.
 */

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { NOW, withBoard } from "../../fixtures/board.ts";
import { CASE_TIMEOUT_MS } from "../../fixtures/pi.ts";

const LEAD = { id: "s-lead", label: "billing-lead" };

function records(storeDir: string): Array<{ id: string; label: string }> {
	const dir = join(storeDir, "members");
	if (!existsSync(dir)) return [];
	return readdirSync(dir)
		.sort()
		.map((name) => JSON.parse(readFileSync(join(dir, name), "utf8")) as { id: string; label: string });
}

test("prints the team round with cards, owners and the roster rows the Team tab reads", {
	timeout: CASE_TIMEOUT_MS,
}, async () => {
	await withBoard(
		{
			caseName: "team-round",
			mail: true,
			board: {
				roster: [
					{ id: "s-lead", label: "billing-lead" },
					{ id: "s-core", label: "billing-core" },
				],
			},
		},
		async (session) => {
			await session.command("/team");
			await session.waitText("billing-core");
			await session.expectText("billing-lead");
			await session.expectText("#3 execute");
			await session.expectText("done");
		},
	);
});

test("reports the seat and the queued asks", { timeout: CASE_TIMEOUT_MS }, async () => {
	await withBoard(
		{
			caseName: "team-seat-asks",
			mail: true,
			board: {
				seat: true,
				roster: [{ id: "$session", label: "billing-core" }],
				extraCards: [
					{
						key: "ask",
						create: { title: "Awaiting approval", paths: ["src/ask"] },
						actor: LEAD,
						at: NOW - 5_000,
						ops: [
							{ op: { kind: "claim" }, actor: LEAD, at: NOW - 4_000 },
							{
								op: {
									kind: "contract",
									artifact: { record: "awaiting-approval.md" },
									goal: "An approval is queued",
									acceptance: "The round names it",
									scopeOut: "Nothing else",
									verify: "bun run check",
								},
								actor: LEAD,
								at: NOW - 3_000,
							},
						],
					},
				],
			},
		},
		async (session) => {
			await session.command("/lead");
			await session.waitText("seat:");
			await session.expectText("10m left");
			await session.command("/team");
			await session.waitText("unapproved (1)");
		},
	);
});

test("joins the team, writes the record and reports the notice, then leaves", {
	timeout: CASE_TIMEOUT_MS,
}, async () => {
	await withBoard(
		{
			caseName: "team-join-leave",
			mail: true,
		},
		async (session, facts) => {
			await session.command("/team join billing-core");
			await session.waitText("team: on the team as billing-core");
			const joined = records(facts.storeDir);
			assert.equal(
				joined.some((record) => record.id === session.sessionId),
				true,
				JSON.stringify(joined),
			);

			await session.command("/team leave");
			await session.waitText("is off the team");
			const left = records(facts.storeDir);
			assert.equal(
				left.some((record) => record.id === session.sessionId),
				false,
				JSON.stringify(left),
			);
		},
	);
});

test("names the card facts the Team tab reads: an unsigned contract and a gone owner's card", {
	timeout: CASE_TIMEOUT_MS,
}, async () => {
	await withBoard(
		{
			caseName: "team-card-facts",
			mail: true,
			board: {
				extraCards: [
					{
						key: "planned",
						create: {
							title: "Round invoice totals at the boundary",
							paths: ["src/billing/totals"],
							type: "feature",
							breaking: true,
						},
						actor: LEAD,
						at: NOW - 90_000,
						ops: [
							{ op: { kind: "claim" }, actor: LEAD, at: NOW - 89_000 },
							{
								op: {
									kind: "contract",
									artifact: { record: "~/.pi/agent/plans/8872d3adda0e/round-invoice-totals.md" },
									goal: "A total is rounded once",
									acceptance: "A two-line invoice totals to the cent",
									scopeOut: "No currency conversion",
									verify: "bun run check",
								},
								actor: LEAD,
								at: NOW - 88_000,
							},
						],
					},
					{
						key: "orphan",
						create: { title: "Retry branches merge cleanly", paths: ["src/retry"] },
						actor: LEAD,
						at: NOW - 80_000,
						ops: [{ op: { kind: "claim" }, actor: { id: "s-gone", label: "ops-gone" }, at: NOW - 79_000 }],
					},
				],
			},
		},
		async (session) => {
			await session.command("/team join");
			await session.waitText("team: on the team as");

			await session.command("/team");
			await session.waitText("ops-gone");
			await session.expectText("#7 plan");
			await session.expectText("unplanned (1): #7");
			await session.expectText("unapproved (1): #6");
		},
	);
});
