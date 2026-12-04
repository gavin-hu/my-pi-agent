/**
 * What a store verb does: the view a plan opens, the delete's two refusals, and the sweep's
 * question.
 *
 * The door is a double — a runtime whose store is read and removed through, and a browser seam
 * that answers with one page — so a case proves the sentence a person reads and the file that is
 * left on disk, not a socket. The sweeps run against a real directory, because the counts a
 * question carries are the store's own.
 */

import { describe, expect, test } from "bun:test";
import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import { tempDir, withAgentDir } from "../../test/helpers/env.ts";
import { writeConfig } from "../../test/helpers/fixtures/footer.ts";
import { planCtx, storedSamplePlan } from "../../test/helpers/fixtures/plan.ts";
import { type FakePlanRuntime, type PlanCommandOptions, fakePlanRuntime } from "../../test/helpers/plan-command.ts";
import { remoteCtx } from "../../test/helpers/remote-ui.ts";
import type { PlanReviewResult, PlanWebReview } from "./web.ts";
import { type StoreDoor, removePlan, sweepAnswer, viewPlan } from "./store-actions.ts";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-11-22T12:00:00.000Z");

/** A page a session is serving, as `web.start` and `web.current` answer with one. */
function page(path: string) {
	return {
		url: "http://127.0.0.1:1234/?token=tok",
		port: 1234,
		path,
		done: Promise.resolve({ status: "cancelled" } as PlanReviewResult),
		close: async () => {},
	};
}

/** The door a verb is handed: the runtime double, a browser seam, and this turn's context. */
function door(options: PlanCommandOptions & { open?: string } = {}, mode: "tui" | "remote" = "tui") {
	const runtime: FakePlanRuntime = fakePlanRuntime(options);
	const opened: string[] = [];
	const web: PlanWebReview = {
		start: async (_cwd, candidate) => {
			opened.push(candidate.path);
			return { kind: "open", session: page(candidate.path) };
		},
		current: () => (options.open === undefined ? undefined : page(options.open)),
		share: async () => undefined,
		stopSharing: async () => undefined,
		shareState: () => undefined,
		closeAll: async () => {},
	};
	const { ctx, notifications } = mode === "tui" ? planCtx({ cwd: "/repo" }) : remoteCtx({ cwd: "/repo" });
	const store: StoreDoor = { pi: undefined as never, runtime: runtime.runtime, web, ctx };
	return { store, opened, notifications, removeCalls: runtime.removeCalls };
}

/** A plan store on disk with the given names, each `days` old. */
function planStore(prefix: string, names: Array<[string, number]>): string {
	const dir = tempDir(prefix);
	mkdirSync(dir, { recursive: true });
	for (const [name, days] of names) {
		const path = join(dir, name);
		writeFileSync(path, `# ${name}\n`);
		utimesSync(path, (NOW - days * DAY) / 1_000, (NOW - days * DAY) / 1_000);
	}
	return dir;
}

describe("viewPlan", () => {
	test("opens the plan's read-only page", async () => {
		const { store, opened, notifications } = door({ file: storedSamplePlan() });

		await viewPlan(store, storedSamplePlan());

		expect(opened).toEqual([storedSamplePlan().path]);
		expect(notifications.at(-1)).toContain("Plan view: opened");
	});

	test("names the file on a remote turn, where there is no browser to drive", async () => {
		const { store, opened, notifications } = door({ file: storedSamplePlan() }, "remote");

		await viewPlan(store, storedSamplePlan());

		expect(opened).toEqual([]);
		expect(notifications.at(-1)).toContain("needs a browser on this machine");
		expect(notifications.at(-1)).toContain(storedSamplePlan().relativePath);
	});
});

describe("removePlan", () => {
	test("removes the plan and counts the revisions that went with it", async () => {
		const { store, removeCalls } = door({ file: storedSamplePlan(), revisions: 2 });

		expect(await removePlan(store, storedSamplePlan())).toEqual({ removed: 2 });
		expect(removeCalls).toEqual([storedSamplePlan().path]);
	});

	test("refuses a plan whose review is open in a tab", async () => {
		const plan = storedSamplePlan();
		const { store, removeCalls } = door({ file: plan, open: plan.path });

		expect(await removePlan(store, plan)).toEqual({
			refused: "2026-10-14-1600-demo.md stays: its review is open in a browser tab.",
		});
		expect(removeCalls).toEqual([]);
	});

	test("answers that a plan the store no longer holds was already gone", async () => {
		const { store } = door();

		expect(await removePlan(store, storedSamplePlan())).toEqual({
			refused: "2026-10-14-1600-demo.md was already gone.",
		});
	});
});

describe("sweepAnswer", () => {
	test("says a scope with nothing to take is empty rather than asking about it", async () => {
		const dir = planStore("plan-answer-empty-", [["fresh.md", 1]]);
		const { store } = door({ dir });

		const answer = await sweepAnswer(store, "store");

		if (!("report" in answer)) throw new Error("a store with nothing to take reports instead of asking");
		expect(answer.report).toContain("nothing to remove");
		expect(answer.report).toContain("1 kept in 1 store");
	});

	test("asks with the counts one store would lose, then removes them and reports", async () => {
		const dir = planStore("plan-answer-store-", [
			["fresh.md", 1],
			["old.md", 400],
		]);
		const { store } = door({ dir });
		const answer = await sweepAnswer(store, "store");
		if (!("question" in answer)) throw new Error("a store with a stale plan must ask first");
		// The question is the dry pass's own decision: one plan goes, one stays.
		expect(answer.question).toContain("Sweep this store: remove 1 plan");
		expect(answer.question.endsWith("y/N")).toBe(true);

		expect(await answer.run()).toContain("plan: removed 1 plan from 1 store");
	});

	test("names the stores a machine-wide pass would read", async () => {
		await withAgentDir(async (agentDir) => {
			const cwd = tempDir("plan-answer-cwd-");
			writeConfig(join(cwd, CONFIG_DIR_NAME), "bytefly.json", { plan: { keep: 1, maxAgeDays: 180 } });
			const storeDir = join(agentDir, "repos", "local-abc", "plans");
			mkdirSync(storeDir, { recursive: true });
			for (const [name, days] of [
				["fresh.md", 1],
				["old.md", 400],
			] as Array<[string, number]>) {
				const path = join(storeDir, name);
				writeFileSync(path, `# ${name}\n`);
				utimesSync(path, (NOW - days * DAY) / 1_000, (NOW - days * DAY) / 1_000);
			}
			const { store } = door({ dir: storeDir });

			const answer = await sweepAnswer(store, "machine");

			if (!("question" in answer)) throw new Error("a store with a stale plan must ask first");
			expect(answer.question).toContain("Sweep every store: remove 1 plan from 1 store");
			expect(await answer.run()).toContain("plan: removed 1 plan from 1 store");
		});
	});
});
