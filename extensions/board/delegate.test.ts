/**
 * `/board delegate`: the person's word that lends a session the pen for one card and one sign.
 *
 * The state machine's answer is `lib/workflow/present.test.ts`; what this proves is the line — the term
 * a person types, the sentence a refused grant reads, and the words that say who may sign and until
 * when. It is its own suite because `commands.test.ts` is at its bar and this is one word's grammar.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { signingBoard } from "../../test/helpers/board-command.ts";
import { flushFixture } from "../../test/helpers/board-signs.ts";

afterAll(flushFixture);

describe("/board delegate", () => {
	test("lends the session that presented the pen, and says the word and the term", async () => {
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
		await board.store.mutate(
			board.id,
			{ kind: "present", sign: "approve", artifact: { record: board.plan } },
			board.me,
			1_000,
		);
		expect(await board.say("delegate 1")).toMatch(
			/^board: #1 — team-agent-slead may `\/board approve 1` until 15 minutes \(\d\d:\d\d\), once\.$/,
		);
		expect((await board.store.read(board.id))?.contract?.delegation).toMatchObject({
			label: "team-agent-slead",
			sign: "approve",
			until: 1_000 + 15 * 60_000,
		});
		board.temps.flush();
	});

	test("refuses a card nobody presented, and a term that is not minutes", async () => {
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
		expect(await board.say("delegate 1")).toContain("has nothing presented");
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
		await board.store.mutate(
			board.id,
			{ kind: "present", sign: "approve", artifact: { record: board.plan } },
			board.me,
			1_000,
		);
		expect(await board.say("delegate 1 soon")).toBe('board: a term is minutes, like 15m — "soon" is not one.');
		expect(await board.say("delegate 1 0m")).toContain("lasts between 1 and 60 minutes");
		board.temps.flush();
	});

	test("names the card it needs when the line names none", async () => {
		const board = await signingBoard();
		expect(await board.say("delegate")).toBe("board: delegate needs a card id — try /board delegate 4 15m");
		board.temps.flush();
	});
});
