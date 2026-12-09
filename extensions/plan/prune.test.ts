import { describe, expect, test } from "bun:test";
import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import { tempDir, withAgentDir } from "../../test/helpers/env.ts";
import { writeConfig } from "../../test/helpers/fixtures/footer.ts";
import { planDeferred } from "../../test/helpers/fixtures/plan.ts";
import { createFakePi } from "../../test/helpers/fakes.ts";
import { billingCard } from "../../test/helpers/fixtures/board-cards.ts";
import { repoKeyOf } from "../../lib/record/store/repo-key.ts";
import { loadPlanConfig } from "./config.ts";
import { pruneAll, type PruneReport, pruneText, sweepOne, sweepQuestion, sweepQuietly } from "./prune.ts";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-11-22T12:00:00.000Z");

/**
 * The id one directory's state is filed under, computed from the identity rules rather than asked
 * of the resolver: a sweep that names the wrong store must fail here, not follow the code it tests.
 */
function storeIdOf(cwd: string): string {
	return `local-${repoKeyOf(cwd)}`;
}

/** The plan store the `plan` tool writes: one repository's state, one directory. */
function storeOf(agentDir: string, cwd: string): string {
	return join(agentDir, "repos", storeIdOf(cwd), "plans");
}

/** A plan file `days` old, written by hand so the suite needs no store. */
function writeAgedPlan(dir: string, name: string, days: number): void {
	mkdirSync(dir, { recursive: true });
	const path = join(dir, name);
	writeFileSync(path, `# ${name}\n`);
	// Seconds, not a `Date`: the age bound reads an mtime, and a test that builds a clock
	// would be the clock it is trying to be independent of.
	utimesSync(path, (NOW - days * DAY) / 1_000, (NOW - days * DAY) / 1_000);
}

/** A file in the store that is not a plan: the screenshots the bound can never reach. */
function writeArtefact(dir: string, name: string, bytes: number): void {
	mkdirSync(dir, { recursive: true });
	const path = join(dir, name);
	writeFileSync(path, Buffer.alloc(bytes, 1));
	utimesSync(path, (NOW - 400 * DAY) / 1_000, (NOW - 400 * DAY) / 1_000);
}

/** One card that records `plan` as its plan, in the board beside the store. */
function writeCard(agentDir: string, cwd: string, plan: string): void {
	writeCardIn(agentDir, cwd, plan, "cards");
}

/** The same card in one of the board's three piles: the round, or the two a finished card leaves. */
function writeCardIn(agentDir: string, cwd: string, plan: string, pile: "cards" | "ended" | "archive"): void {
	const dir = join(agentDir, "repos", storeIdOf(cwd), "board", pile);
	mkdirSync(dir, { recursive: true });
	const card = billingCard({ planPath: plan });
	// The fixture carries the version the reader gates on, so the file is written as it says.
	writeFileSync(join(dir, "0004.json"), JSON.stringify(card));
}

/** A board a session could not read: the file the old protection set would have declined on. */
function writeBrokenBoard(agentDir: string, cwd: string): void {
	const pile = join(agentDir, "repos", storeIdOf(cwd), "board", "cards");
	mkdirSync(pile, { recursive: true });
	writeFileSync(join(pile, "0004.json"), "{ not a card");
}

/** A project document that states the bound a case is about. */
function writeBound(cwd: string, plan: Record<string, unknown>): void {
	writeConfig(join(cwd, CONFIG_DIR_NAME), "bytefly.json", { plan });
}

/** The plan names one store holds now, by name. */
async function namesIn(dir: string): Promise<string[]> {
	const { readPlanStore } = await import("./retention.ts");
	// The sort is the assertion's, not the store's: `readPlanStore` hands back `readdir` order,
	// which is the filesystem's. The compat job read this array in a different order on the same
	// code — `gone.md`, `newest.md`, `recorded.md` — so a machine whose `readdir` happens to be
	// sorted (this one, five runs without the sort) cannot show the defect the sort fixes.
	return (await readPlanStore(dir)).map((entry) => entry.name).sort();
}

/** A report as a run builds it: the numbers a reader already knows, and the held clause. */
function report(overrides: Partial<PruneReport> = {}): PruneReport {
	return {
		stores: 146,
		removed: 36_912,
		spared: 0,
		kept: 2_206,
		bytes: 385 * 1024 * 1024,
		heldBytes: 512 * 1024 * 1024,
		planBytes: 22 * 1024 * 1024,
		artefacts: [
			{ kind: "png", count: 1_790, bytes: 480 * 1024 * 1024 },
			{ kind: "pdf", count: 14, bytes: 2 * 1024 * 1024 },
		],
		...overrides,
	};
}

describe("pruneAll", () => {
	test("removes what the store's own bounds name, in one pass over the store the tool writes", async () => {
		await withAgentDir(async (agentDir) => {
			const cwd = tempDir("plan-prune-cwd-");
			writeBound(cwd, { keep: 1, maxAgeDays: 180 });
			const store = storeOf(agentDir, cwd);
			writeAgedPlan(store, "newest.md", 1);
			writeAgedPlan(store, "gone.md", 400);
			const result = await pruneAll(createFakePi().pi, cwd, { nowMs: NOW });
			// Both directions in one pass, because either half alone passes on an inert sweep: a pass
			// that read the flat tree the mover emptied would take neither, and one that read no bound
			// would take both.
			expect(result).toEqual({
				stores: 1,
				removed: 1,
				spared: 0,
				kept: 1,
				bytes: expect.any(Number),
				heldBytes: expect.any(Number),
				planBytes: expect.any(Number),
				artefacts: [],
			});
			expect(result.bytes).toBeGreaterThan(0);
			expect(await namesIn(store)).toEqual(["newest.md"]);
		});
	});

	test("spares the plan a card in the round still names", async () => {
		await withAgentDir(async (agentDir) => {
			const cwd = tempDir("plan-prune-cwd-");
			writeBound(cwd, { keep: 1, maxAgeDays: 180 });
			const store = storeOf(agentDir, cwd);
			writeAgedPlan(store, "newest.md", 1);
			writeAgedPlan(store, "recorded.md", 400);
			writeCard(agentDir, cwd, "recorded.md");
			// Both triggers would take it — outside `keep: 1` and 400 days old — and a card that
			// still names it is the one thing that outranks either: the card would point at a file
			// nothing can restore.
			const result = await pruneAll(createFakePi().pi, cwd, { nowMs: NOW });
			expect(result.removed).toBe(0);
			expect(result.spared).toBe(1);
			expect(await namesIn(store)).toEqual(["newest.md", "recorded.md"]);
			// And the sentence says why fewer plans left than the bound named.
			expect(pruneText(result, false)).toContain("1 plan stays: a card in the round still names it");
		});
	});

	test("spares nothing for a card that is archived or ended: a finished card has no claim", async () => {
		await withAgentDir(async (agentDir) => {
			const cwd = tempDir("plan-prune-cwd-");
			writeBound(cwd, { keep: 1, maxAgeDays: 180 });
			const store = storeOf(agentDir, cwd);
			writeAgedPlan(store, "newest.md", 1);
			writeAgedPlan(store, "ended.md", 400);
			writeAgedPlan(store, "archived.md", 400);
			writeCardIn(agentDir, cwd, "ended.md", "ended");
			writeCardIn(agentDir, cwd, "archived.md", "archive");
			// The piles a finished card is set aside in are not the round: a board nobody ever closed
			// would otherwise keep every plan it ever wrote, and `keep` would stop bounding anything.
			expect((await pruneAll(createFakePi().pi, cwd, { nowMs: NOW })).removed).toBe(2);
			expect(await namesIn(store)).toEqual(["newest.md"]);
		});
	});

	test("spares the plan a review tab is serving, as the door's d already refused it", async () => {
		await withAgentDir(async (agentDir) => {
			const cwd = tempDir("plan-prune-cwd-");
			writeBound(cwd, { keep: 1, maxAgeDays: 180 });
			const store = storeOf(agentDir, cwd);
			writeAgedPlan(store, "newest.md", 1);
			writeAgedPlan(store, "open.md", 400);
			// `s` and `S` take the same reachability set a delete owes: a tab reading a plan is the
			// one live thing a sweep could strand, and it is named by the path the session holds.
			const result = await sweepOne(store, {
				config: loadPlanConfig(cwd),
				nowMs: NOW,
				review: join(store, "open.md"),
			});
			expect(result.removed).toBe(0);
			expect(result.spared).toBe(1);
			expect(await namesIn(store)).toEqual(["newest.md", "open.md"]);
		});
	});

	test("sweeps past a board it could not read, because an unreadable card names nothing", async () => {
		await withAgentDir(async (agentDir) => {
			const cwd = tempDir("plan-prune-cwd-");
			writeBound(cwd, { keep: 1, maxAgeDays: 180 });
			const store = storeOf(agentDir, cwd);
			writeAgedPlan(store, "newest.md", 1);
			writeAgedPlan(store, "gone.md", 400);
			writeBrokenBoard(agentDir, cwd);
			// A card this build cannot parse is no card: it cannot spare a plan it never named, and
			// it must not stop a pass either — the second half is what keeps a corrupt file from
			// pinning a store for ever.
			const result = await pruneAll(createFakePi().pi, cwd, { nowMs: NOW });
			expect(result.stores).toBe(1);
			expect(result.spared).toBe(0);
			expect(await namesIn(store)).toEqual(["newest.md"]);
		});
	});

	test("spares in the quiet pass too, because it is the pass nobody asked for", async () => {
		await withAgentDir(async (agentDir) => {
			const cwd = tempDir("plan-prune-cwd-");
			writeBound(cwd, { keep: 1, maxAgeDays: 180 });
			const store = storeOf(agentDir, cwd);
			writeAgedPlan(store, "newest.md", 1);
			writeAgedPlan(store, "recorded.md", 400);
			writeCard(agentDir, cwd, "recorded.md");
			// `session_start` and every write run this one, so a card that only protected a plan from
			// the person's pass would still lose it the moment the session next started.
			const pi = createFakePi().pi;
			await sweepQuietly(pi, cwd, { nowMs: NOW, deferred: planDeferred() });
			expect(await namesIn(store)).toEqual(["newest.md", "recorded.md"]);
		});
	});

	test("a dry run reports the same decision and removes nothing", async () => {
		await withAgentDir(async (agentDir) => {
			const cwd = tempDir("plan-prune-cwd-");
			writeBound(cwd, { keep: 1, maxAgeDays: 180 });
			const store = storeOf(agentDir, cwd);
			writeAgedPlan(store, "newest.md", 1);
			writeAgedPlan(store, "gone.md", 400);
			const planned = await pruneAll(createFakePi().pi, cwd, { nowMs: NOW, dryRun: true });
			expect(planned.removed).toBe(1);
			// The same decision, one door: the file a dry run names is still there.
			const acted = await pruneAll(createFakePi().pi, cwd, { nowMs: NOW });
			expect(acted.removed).toBe(1);
			const after = await pruneAll(createFakePi().pi, cwd, { nowMs: NOW });
			expect(after.removed).toBe(0);
		});
	});

	test("runs even when the automatic passes are off, because that switch is not the person's", async () => {
		await withAgentDir(async (agentDir) => {
			const cwd = tempDir("plan-prune-cwd-");
			writeBound(cwd, { enabled: false, keep: 1, maxAgeDays: 180 });
			const store = storeOf(agentDir, cwd);
			writeAgedPlan(store, "newest.md", 1);
			writeAgedPlan(store, "gone.md", 400);
			expect((await pruneAll(createFakePi().pi, cwd, { nowMs: NOW })).removed).toBe(1);
		});
	});
});

describe("sweepOne", () => {
	test("sweeps the directory it is handed, reported as the one store it read", async () => {
		await withAgentDir(async (agentDir) => {
			const cwd = tempDir("plan-one-cwd-");
			writeBound(cwd, { keep: 1, maxAgeDays: 180 });
			const store = storeOf(agentDir, cwd);
			writeAgedPlan(store, "newest.md", 1);
			writeAgedPlan(store, "gone.md", 400);
			const result = await sweepOne(store, { config: loadPlanConfig(cwd), nowMs: NOW });
			expect([result.stores, result.removed, result.kept]).toEqual([1, 1, 1]);
			expect(await namesIn(store)).toEqual(["newest.md"]);
		});
	});

	test("ignores the automatic switch, and a dry pass answers the counts it would act on", async () => {
		await withAgentDir(async (agentDir) => {
			const cwd = tempDir("plan-one-cwd-");
			writeBound(cwd, { enabled: false, keep: 1, maxAgeDays: 180 });
			const store = storeOf(agentDir, cwd);
			writeAgedPlan(store, "newest.md", 1);
			writeAgedPlan(store, "gone.md", 400);
			const planned = await sweepOne(store, { config: loadPlanConfig(cwd), nowMs: NOW, dryRun: true });
			expect(planned.removed).toBe(1);
			expect(await namesIn(store)).toEqual(["gone.md", "newest.md"]);
			// `enabled: false` governs the automatic passes; a person asking is not one of them.
			expect((await sweepOne(store, { config: loadPlanConfig(cwd), nowMs: NOW })).removed).toBe(1);
			expect(await namesIn(store)).toEqual(["newest.md"]);
		});
	});
});

describe("sweepQuietly", () => {
	test("leaves a store alone when every plan is young and inside the count", async () => {
		await withAgentDir(async (agentDir) => {
			const cwd = tempDir("plan-quiet-cwd-");
			writeBound(cwd, { keep: 100, maxAgeDays: 180 });
			// The store the tool resolved for this directory; both plans are young and inside
			// `keep: 100`, so neither trigger fires.
			const store = storeOf(agentDir, cwd);
			writeAgedPlan(store, "one.md", 1);
			writeAgedPlan(store, "two.md", 2);
			await sweepQuietly(createFakePi().pi, cwd, { nowMs: NOW, deferred: planDeferred() });
			expect(await namesIn(store)).toEqual(["one.md", "two.md"]);
		});
	});

	test("removes a stale plan from a store the count bound would have spared", async () => {
		await withAgentDir(async (agentDir) => {
			const cwd = tempDir("plan-quiet-cwd-");
			writeBound(cwd, { keep: 100, maxAgeDays: 180 });
			const store = storeOf(agentDir, cwd);
			writeAgedPlan(store, "fresh.md", 1);
			writeAgedPlan(store, "stale.md", 400);
			await sweepQuietly(createFakePi().pi, cwd, { nowMs: NOW, deferred: planDeferred() });
			// The automatic pass reads a short store too, because the age trigger is its own reason.
			expect(await namesIn(store)).toEqual(["fresh.md"]);
		});
	});

	test("does nothing when retention is off, and sweeps when it is on", async () => {
		await withAgentDir(async (agentDir) => {
			const cwd = tempDir("plan-quiet-cwd-");
			const store = storeOf(agentDir, cwd);
			writeAgedPlan(store, "newest.md", 1);
			writeAgedPlan(store, "gone.md", 400);
			writeBound(cwd, { enabled: false, keep: 1, maxAgeDays: 180 });
			await sweepQuietly(createFakePi().pi, cwd, { nowMs: NOW, deferred: planDeferred() });
			expect(await namesIn(store)).toEqual(["gone.md", "newest.md"]);
			// The same files and the same bounds, with the switch the other way: the plan that trips a
			// bound goes, and the first half is the switch's doing.
			writeBound(cwd, { enabled: true, keep: 1, maxAgeDays: 180 });
			await sweepQuietly(createFakePi().pi, cwd, { nowMs: NOW, deferred: planDeferred() });
			expect(await namesIn(store)).toEqual(["newest.md"]);
		});
	});
});

describe("sweepQuestion", () => {
	test("names the scope, and the counts the dry pass decided", () => {
		// One store: the sentence is about that store, so the count of stores would be noise.
		expect(sweepQuestion(report({ stores: 1, removed: 4, kept: 12 }), "store")).toBe(
			"Sweep this store: remove 4 plans · 12 kept? y/N",
		);
		// Every store: how many it would walk is part of the blast radius.
		expect(sweepQuestion(report({ stores: 3, removed: 9, kept: 40 }), "machine")).toBe(
			"Sweep every store: remove 9 plans from 3 stores · 40 kept? y/N",
		);
	});
});

describe("what a sweep cannot touch", () => {
	test("names the artefacts by kind with count and bytes, and never removes one", async () => {
		await withAgentDir(async (agentDir) => {
			const cwd = tempDir("plan-prune-cwd-");
			writeBound(cwd, { keep: 1, maxAgeDays: 180 });
			const store = storeOf(agentDir, cwd);
			writeAgedPlan(store, "stale.md", 400);
			writeArtefact(store, "team-page.png", 3_000);
			writeArtefact(store, "width-1280.png", 1_000);
			writeArtefact(store, "notes.txt", 10);
			// A revision is a dotfile: a plan's own history, not something the bound cannot see.
			writeArtefact(store, ".stale.md.rev1", 5);

			const result = await pruneAll(createFakePi().pi, cwd, { nowMs: NOW });
			expect(result.artefacts).toEqual([
				{ kind: "png", count: 2, bytes: 4_000 },
				{ kind: "txt", count: 1, bytes: 10 },
			]);
			// The arithmetic, not only the output: `kept` and `removed` count plans, so a `.png`
			// cannot enter either however the store is swept.
			expect([result.removed, result.kept]).toEqual([1, 0]);
			expect(result.planBytes).toBeGreaterThan(0);
			expect(result.heldBytes).toBeGreaterThan(result.planBytes);
			// A dry run and a real sweep leave the screenshots exactly where they are.
			expect((await namesIn(store)).sort()).toEqual([".stale.md.rev1", "notes.txt", "team-page.png", "width-1280.png"]);
		});
	});

	test("takes the summary from the listing the decision used, so the two cannot disagree", async () => {
		await withAgentDir(async (agentDir) => {
			const cwd = tempDir("plan-prune-cwd-");
			writeBound(cwd, { keep: 1, maxAgeDays: 180 });
			const store = storeOf(agentDir, cwd);
			writeAgedPlan(store, "newest.md", 1);
			writeAgedPlan(store, "stale.md", 400);
			writeArtefact(store, "shot.png", 200);
			const { sweepPlanStore, readPlanStore, storeSummary } = await import("./retention.ts");
			const entries = await readPlanStore(store);
			const swept = await sweepPlanStore(store, {
				config: { ...loadPlanConfig(cwd), enabled: true },
				nowMs: NOW,
				dryRun: true,
			});
			// One listing: the summary a sweep reports is the summary of the entries it decided from.
			expect(swept.summary).toEqual(storeSummary(entries));
			expect(swept.summary.plans).toBe(2);
			expect(swept.summary.artefacts).toEqual([{ kind: "png", count: 1, bytes: 200 }]);
		});
	});
});

describe("pruneText", () => {
	test("names what a run did, and what a dry run would do", () => {
		expect(pruneText(report(), true)).toContain("would remove 36912 plans from 146 stores");
		expect(pruneText(report(), false)).toContain("removed 36912 plans from 146 stores");
		expect(pruneText(report(), false)).toContain("385 MB freed");
		expect(pruneText(report({ stores: 1, removed: 1, kept: 0, bytes: 12 }), false)).toContain(
			"removed 1 plan from 1 store",
		);
	});

	test("adds the held bytes and the kinds it cannot sweep, after the numbers it already printed", () => {
		const line = pruneText(report(), true);
		expect(line).toContain("512 MB held");
		expect(line).toContain("482 MB of it in 1804 files a sweep cannot remove (png 1790, pdf 14)");
		// The numbers a reader already knows keep their places: the clause is the end of the line.
		expect(line.indexOf("385 MB")).toBeLessThan(line.indexOf("512 MB held"));
	});

	test("says all of it plans when nothing is there but plans", () => {
		expect(pruneText(report({ artefacts: [] }), true)).toContain("all of it plans");
	});
});
