/**
 * The round a sweep reads, and the one thing it may not get wrong.
 *
 * A pass takes a plan only when no card names it, so the read of the round is what stands between a
 * plan and its deletion. These cases are that read's two edges: a round that is there but unreadable
 * (a corrupt card names nothing, and must not pin a store for ever), and a round that is not there at
 * all (a pane of the previous build still writing at the old spelling) — which must refuse by name
 * rather than spare nothing.
 */

import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir, withAgentDir } from "../../../../test/helpers/env.ts";
import { billingCard } from "../../../../test/helpers/fixtures/board-cards.ts";
import { createFakePi } from "../../../../test/helpers/fakes.ts";
import { namesIn, storeIdOf, planStoreOf, writeAgedPlan, writeBound } from "../../../../test/helpers/plan-store.ts";
import { pruneAll, pruneText } from "./prune.ts";

const NOW = Date.parse("2026-11-22T12:00:00.000Z");

/** A card naming `plan`, in one directory of the round. */
function writeCardIn(dir: string, plan: string): void {
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, "0004.json"), JSON.stringify(billingCard({ planPath: plan })));
}

describe("the round a sweep reads", () => {
	test("sweeps past a round it could not read, because an unreadable card names nothing", async () => {
		await withAgentDir(async (agentDir) => {
			const cwd = tempDir("plan-round-cwd-");
			writeBound(cwd, { keep: 1, maxAgeDays: 180 });
			const store = planStoreOf(agentDir, cwd);
			writeAgedPlan(store, "newest.md", 1, NOW);
			writeAgedPlan(store, "gone.md", 400, NOW);
			const pile = join(agentDir, "repos", storeIdOf(cwd), "team", "cards");
			mkdirSync(pile, { recursive: true });
			writeFileSync(join(pile, "0004.json"), "{ not a card");
			// A card this build cannot parse is no card: it cannot spare a plan it never named, and it
			// must not stop a pass either — the second half is what keeps a corrupt file from pinning a
			// store for ever.
			const result = await pruneAll(createFakePi().pi, cwd, { nowMs: NOW });
			expect(result.stores).toBe(1);
			expect(result.spared).toBe(0);
			expect(await namesIn(store)).toEqual(["newest.md"]);
		});
	});

	test("refuses by name when the round is at the spelling this build moved it from", async () => {
		await withAgentDir(async (agentDir) => {
			const cwd = tempDir("plan-round-cwd-");
			writeBound(cwd, { keep: 1, maxAgeDays: 180 });
			const store = planStoreOf(agentDir, cwd);
			writeAgedPlan(store, "newest.md", 1, NOW);
			writeAgedPlan(store, "open.md", 400, NOW);
			// A pane of the build before this one is still writing cards where the round used to live.
			// The pass cannot know which plans those cards name, so it takes nothing and says where the
			// round it cannot read is: sparing nothing here would be every plan in the store.
			writeCardIn(join(agentDir, "repos", storeIdOf(cwd), "board", "cards"), "open.md");
			const result = await pruneAll(createFakePi().pi, cwd, { nowMs: NOW });
			expect(result.refused).toHaveLength(1);
			expect(result.refused?.[0]).toContain("board");
			expect(result.removed).toBe(0);
			expect(await namesIn(store)).toEqual(["newest.md", "open.md"]);
			expect(pruneText(result, false)).toContain("not swept:");
		});
	});

	test("takes nothing when one store in a machine-wide pass cannot read its round", async () => {
		// The scope is the same decision over more stores: a refusal in one must not become a removal
		// in it, and must not stop the pass reaching the one beside it.
		await withAgentDir(async (agentDir) => {
			const cwd = tempDir("plan-round-cwd-");
			writeBound(cwd, { keep: 1, maxAgeDays: 180 });
			const store = planStoreOf(agentDir, cwd);
			writeAgedPlan(store, "newest.md", 1, NOW);
			writeAgedPlan(store, "open.md", 400, NOW);
			writeCardIn(join(agentDir, "repos", storeIdOf(cwd), "board", "cards"), "open.md");
			const result = await pruneAll(createFakePi().pi, cwd, { nowMs: NOW, dryRun: true });
			expect(result.refused).toHaveLength(1);
			expect(result.removed).toBe(0);
		});
	});
});
