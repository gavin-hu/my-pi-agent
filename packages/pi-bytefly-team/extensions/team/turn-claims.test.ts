/**
 * The turn start's claims: the read behind the line, and the release a finished card owes.
 *
 * Two facts, one read. `ownedCards` is every card this session holds and `heldCards` is the unfinished
 * ones, both over one scan — the reader exists because the release needs a `done` card, which
 * `heldCards` filters away by design. And the handler pays both every turn: a session that resumes
 * takes its executing paths back, and one whose card the seat landed lets go of them, instead of
 * waiting for a sweep its own heartbeat keeps postponing.
 *
 * A suite of its own because the two neighbouring ones are named at their heights
 * (`context.test.ts`, `land.test.ts`): the release is a capability the turn start grew, and it is the
 * one this card added.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { busPaths } from "@gavin-hu/pi-bytefly/lib/record/session/layout.ts";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { ENV_DISABLED_EXTENSIONS } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import type { ClaimPathsResult, ReleasePathsResult } from "@gavin-hu/pi-bytefly/lib/record/session/client.ts";
import type { Claims } from "./card/claims.ts";
import { boardHarness, cardFile } from "../../../../test/helpers/board.ts";
import { pageWithNoRecording } from "../../../../test/helpers/board-command.ts";
import { withEnv } from "../../../../test/helpers/env.ts";
import { executeApproval } from "../../../../test/helpers/fixtures/board-cards.ts";
import { makeTempTracker } from "../../../../test/helpers/git.ts";
import { heldCards, ownedCards } from "./board-context.ts";
import { registerRound as board } from "./round.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

const NOW = 100_000;
const ENABLED = { [ENV_DISABLED_EXTENSIONS]: "" };

/** The bus the factory's handler is handed: what it was asked, and the answer it gave. */
function bus(): Claims & { released: string[][] } {
	const released: string[][] = [];
	return {
		released,
		loaded: () => true,
		claim: async (_ctx, paths): Promise<ClaimPathsResult> => ({ ok: true, claimed: [...paths], conflicts: [] }),
		release: async (_ctx, paths): Promise<ReleasePathsResult> => {
			released.push([...paths]);
			return { ok: true, released: [...paths], notOwned: [] };
		},
	};
}

/** The card file as the record says, because the two signs that put a card in a lane have their own suites. */
function rewrite(harness: ReturnType<typeof boardHarness>, id: string, overrides: Partial<Card>): void {
	const file = cardFile(harness.agentDir, id);
	const card = JSON.parse(readFileSync(file, "utf8")) as Card;
	writeFileSync(file, JSON.stringify({ ...card, ...overrides, rev: card.rev + 1 }));
}

/** A board with one card in it that this session has taken, and the harness's own tools over it. */
async function taken(title: string, paths: string[]): Promise<ReturnType<typeof boardHarness>> {
	const harness = boardHarness({ now: NOW, track: temps.track });
	const store = await harness.runtime.store(harness.ctx.cwd);
	const me = { id: "s-lead", label: "billing-lead" };
	await store.create({ title, paths }, me, NOW);
	await store.mutate("1", { kind: "claim" }, me, NOW);
	return harness;
}

describe("ownedCards", () => {
	test("keeps the finished card that heldCards filters away", async () => {
		// The reader exists for exactly this card: a `done` one is where a landed card's claims live, and
		// `heldCards` has never returned one.
		const harness = await taken("Landed", ["src/api"]);
		rewrite(harness, "1", { lane: "done", landed: { sha: "a".repeat(40), at: NOW } });
		expect((await ownedCards(harness.runtime, harness.ctx))?.map((card) => card.lane)).toEqual(["done"]);
		expect(await heldCards(harness.runtime, harness.ctx)).toEqual([]);
	});
});

describe("the turn start's release", () => {
	test("frees a landed card's paths, so the next card in that area can be taken", async () => {
		// The defect in one case: the pen landed eleven cards and kept every path, and the next card in
		// those areas could not be claimed or edited until a sweep its own heartbeat kept postponing.
		await withEnv(ENABLED, async () => {
			const harness = await taken("Landed", ["src/api"]);
			const claims = bus();
			board(harness.fake.pi, { session: harness.runtime, page: pageWithNoRecording(), claims });
			rewrite(harness, "1", { lane: "done", landed: { sha: "a".repeat(40), at: NOW } });
			const starters = harness.fake.handlers.get("before_agent_start") ?? [];
			await starters[0]?.({}, harness.ctx);
			expect(claims.released).toEqual([["src/api"]]);
		});
	});

	test("frees a claim whose card left this session's set", async () => {
		// The orphan, reproduced: a claim file this session owns that no card names any more — dropped,
		// archived, handed, reclaimed or landed by another pane — and the turn start lets it go instead
		// of keeping it until the process ends.
		await withEnv(ENABLED, async () => {
			const harness = boardHarness({ now: NOW, track: temps.track });
			const claims = bus();
			board(harness.fake.pi, { session: harness.runtime, page: pageWithNoRecording(), claims });
			const who = await harness.runtime.who(harness.ctx, harness.ctx.cwd);
			if (who.id === undefined) throw new Error("the harness session has no id");
			const paths = busPaths(await harness.runtime.busDir(harness.ctx.cwd));
			mkdirSync(paths.claims, { recursive: true });
			const claim = { path: "src/api", owner: who.id, ownerLabel: "billing-lead", at: NOW };
			// The layout's own name for a claim, so the file this case writes is the file the bus writes.
			writeFileSync(paths.claimOf(claim.path), JSON.stringify(claim));
			const starters = harness.fake.handlers.get("before_agent_start") ?? [];
			await starters[0]?.({}, harness.ctx);
			expect(claims.released).toEqual([["src/api"]]);
		});
	});

	test("keeps a path another card of the same session is still executing", async () => {
		// Two cards may name one area: the finished one's paths are freed minus what `execute` still names.
		await withEnv(ENABLED, async () => {
			const harness = await taken("Working", ["src/api"]);
			const claims = bus();
			board(harness.fake.pi, { session: harness.runtime, page: pageWithNoRecording(), claims });
			// `execute` is derived from an approved contract, so the lane alone would read back as `plan`.
			rewrite(harness, "1", { lane: "execute", contract: executeApproval(NOW) });
			const store = await harness.runtime.store(harness.ctx.cwd);
			const me = { id: "s-lead", label: "billing-lead" };
			await store.create({ title: "Landed", paths: ["src/api", "src/web"] }, me, NOW);
			await store.mutate("2", { kind: "claim" }, me, NOW);
			rewrite(harness, "2", { lane: "done", landed: { sha: "b".repeat(40), at: NOW } });
			const starters = harness.fake.handlers.get("before_agent_start") ?? [];
			await starters[0]?.({}, harness.ctx);
			expect(claims.released).toEqual([["src/web"]]);
		});
	});
});
