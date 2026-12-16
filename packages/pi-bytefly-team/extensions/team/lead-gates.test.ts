/**
 * The structural human gate counts `leadFacts` reports: only cards whose effective authority is
 * the person's count, and they are read apart from the agent escalations ledger.
 */

import { describe, expect, test } from "bun:test";
import type { BoardStore } from "./card/door.ts";
import { boardConfig } from "./card/config.ts";
import type { BoardSession } from "./card/session.ts";
import { leadFacts } from "./lead-context.ts";
import { fakeCtx } from "../../../../test/helpers/context.ts";
import { numberedCard } from "../../../../test/helpers/fixtures/board-cards.ts";

const NOW = 1_000_000;

function sessionOf(cards: ReturnType<typeof numberedCard>[]) {
	return {
		store: async () =>
			({
				dir: "/nonexistent-seat",
				scan: async () => ({ cards, skipped: [], bytes: 0 }),
				archivedCount: async () => 0,
				config: () => boardConfig({ authority: "lead" }),
			}) as unknown as BoardStore,
		roster: async () => undefined,
		who: async () => ({ id: "s-seat" }),
		now: () => NOW,
	} satisfies Pick<BoardSession, "store" | "roster" | "who" | "now">;
}

describe("the structural gate counts", () => {
	test("counts only cards whose effective authority is the person's", async () => {
		const { ctx } = fakeCtx({ sessionId: "s-seat", cwd: "/repo" });
		const contract = { goal: "g", acceptance: "a", scopeOut: "s", verify: "v" };
		const cards = [true, false].map((person, index) =>
			numberedCard(`90${index}`, {
				lane: "plan",
				planPath: "plan.md",
				contract: { ...contract, ...(person ? { authority: "person" as const } : {}) },
			}),
		);
		const read = await leadFacts(sessionOf(cards), ctx);
		if ("error" in read) throw new Error(`the read raised: ${read.error}`);
		expect(read.facts.gates).toEqual({ plan: 1, review: 0, land: 0 });
		expect(read.facts.escalations).toEqual([]);
	});
});
