/**
 * The `/plans` door: the list it opens, and the one sentence a typed word gets.
 *
 * The runtime and the browser are doubles, so nothing here writes a plan or opens a socket. What
 * the keys do to a store is `store-actions.test.ts`'s and the screen's is `plan-index.test.ts`'s;
 * this suite holds the command, which is a door and nothing else.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { mountCustom } from "../../../../test/helpers/context.ts";
import { makePlanPi, planCtx, storedSamplePlan } from "../../../../test/helpers/fixtures/plan.ts";
import { fakePlanRuntime, type PlanCommandOptions } from "../../../../test/helpers/plan-command.ts";
import type { PlanSummary, StoredPlan } from "./plans.ts";
import { registerPlansCommand } from "./plans-command.ts";
import type { PlanReviewOptions, PlanReviewResult, PlanWebReview } from "./web.ts";

const summaries: PlanSummary[] = [
	{
		path: "~/.pi/agent/plans/a1f9c02/2026-10-16-1030-add-rate-limiting.md",
		relativePath: "~/.pi/agent/plans/a1f9c02/2026-10-16-1030-add-rate-limiting.md",
		title: "Add rate limiting",
		modified: Date.UTC(2026, 9, 16, 10, 30),
		bytes: 512,
		steps: { done: 3, total: 7 },
		state: "approved",
	},
];

function fakeWeb() {
	const started: StoredPlan[] = [];
	const starts: PlanReviewOptions[] = [];
	const web: PlanWebReview = {
		start: async (_cwd, candidate, options) => {
			started.push(candidate);
			starts.push(options ?? {});
			return {
				kind: "open",
				session: {
					url: "http://127.0.0.1:1234/?token=tok",
					port: 1234,
					path: candidate.path,
					done: Promise.resolve({ status: "cancelled" } as PlanReviewResult),
					parked: false,
					close: async () => {},
				},
			};
		},
		current: () => undefined,
		parkedFor: () => false,
		closeFor: async () => {},
		closeAll: async () => {},
	};
	return { web, started, starts };
}

/**
 * Install `ui.custom` with one key script per mount, in the order the command mounts them: the list,
 * the read it opens, and the list the read returns to. A mount with no script presses nothing, which
 * is how the loop is told it has nowhere else to go.
 */
function mountScript(ctx: ExtensionContext, scripts: ReadonlyArray<readonly string[]>): { mounts: () => number } {
	let mounted = 0;
	mountCustom(ctx, {
		mounted: (component) => {
			for (const key of scripts[mounted] ?? []) component.handleInput(key);
			mounted += 1;
		},
	});
	return { mounts: () => mounted };
}

function setup(options: PlanCommandOptions = {}) {
	const { runtime, readCalls, indexCalls } = fakePlanRuntime(options);
	const { web, started, starts } = fakeWeb();
	const pi = makePlanPi();
	registerPlansCommand(pi.pi, runtime, web);
	const { ctx, notifications } = planCtx({ cwd: "/repo" });
	const send = async (line: string, into = ctx): Promise<void> => {
		await pi.commands.get("plans")?.handler(line, into);
	};
	return { pi, ctx, notifications, readCalls, indexCalls, started, starts, send };
}

describe("the command", () => {
	test("takes no words: every one of them is the same sentence, and nothing is sent", async () => {
		// The four the command used to take, and a task-shaped line, which a person who learned the
		// old vocabulary would still type on the first day.
		for (const line of ["read 2026-10", "delete 2026-10", "prune --dry-run", "path", "write the plan"]) {
			const { notifications, pi, send } = setup();
			await send(line);
			expect(notifications.at(-1), line).toBe("/plans takes no words — the list is the screen.");
			expect(pi.sentMessages).toEqual([]);
		}
	});

	test("a bare call opens the list instead of answering the sentence", async () => {
		const { notifications, indexCalls, send } = setup({ summaries });

		await send("   ");

		expect(indexCalls).toEqual(["/repo"]);
		expect(notifications.some((line) => line.includes("Add rate limiting"))).toBe(true);
	});
});

describe("the listing", () => {
	test("lists the plans directory as a notice outside the TUI", async () => {
		const { ctx, notifications, indexCalls, send } = setup({ summaries });

		await send("");

		expect(indexCalls).toEqual(["/repo"]);
		expect(notifications.at(-1)).toContain("Add rate limiting");
		expect(ctx.customCalls).toHaveLength(0);
	});

	test("opens the index in the TUI and reads the chosen plan on the terminal", async () => {
		const { readCalls, started, send } = setup({ file: storedSamplePlan(), summaries });
		const { ctx: tuiCtx, notifications } = planCtx({ mode: "tui", cwd: "/repo" });
		// The list's Enter picks the first plan; the read answers Esc; the third mount is the list
		// the read returned to, which presses nothing and so ends the command.
		const { mounts } = mountScript(tuiCtx, [["\r"], ["\u001b"], []]);

		await send("", tuiCtx);

		expect(readCalls).toEqual([summaries[0]?.path]);
		expect(mounts()).toBe(3);
		expect(started).toEqual([]);
		expect(notifications.some((line) => line.includes("Plan view:"))).toBe(false);
	});

	test("returns to the row and the lane the read was opened from", async () => {
		const at = (name: string, extra: Partial<PlanSummary>) => {
			const path = `~/.pi/agent/plans/a1f9c02/${name}.md`;
			return { ...summaries[0], path, relativePath: path, title: name, ...extra };
		};
		const unsigned = at("unsigned-one", { state: "unsigned" });
		const first = at("approved-one", {});
		const second = at("approved-two", {});
		const { readCalls, send } = setup({ file: storedSamplePlan(), summaries: [unsigned, first, second] });
		const { ctx: tuiCtx } = planCtx({ mode: "tui", cwd: "/repo" });
		// Tab to `Approved`, down to the second row, Enter to read it; Esc back; then Enter again. The
		// plan read the second time is the whole proof: a restored lane and a restored row are one
		// fact from outside, and a list re-opened on `Unsigned` row one would read a different plan.
		mountScript(tuiCtx, [["\t", "\u001b[B", "\r"], ["\u001b"], ["\r"], ["\u001b"], []]);

		await send("", tuiCtx);

		expect(readCalls).toEqual([second.path, second.path]);
	});

	test("w opens the page, and the list comes back under it", async () => {
		const { started, starts, send } = setup({ file: storedSamplePlan(), summaries });
		const { ctx: tuiCtx, notifications } = planCtx({ mode: "tui", cwd: "/repo" });
		const { mounts } = mountScript(tuiCtx, [["\r"], ["w"], []]);

		await send("", tuiCtx);

		expect({ started: started.length, mode: starts[0]?.mode, mounts: mounts() }).toEqual({
			started: 1,
			mode: "view",
			mounts: 3,
		});
		expect(notifications.at(-1)).toContain("Plan view: opened");
	});

	test("draws the list again when the plan moved between the list and the read", async () => {
		const { readCalls, send } = setup({ summaries });
		const { ctx: tuiCtx, notifications } = planCtx({ mode: "tui", cwd: "/repo" });
		const { mounts } = mountScript(tuiCtx, [["\r"], []]);

		await send("", tuiCtx);

		expect(readCalls).toEqual([summaries[0]?.path]);
		expect(mounts()).toBe(2);
		expect(notifications.at(-1)).toContain("it moved since the list");
	});

	test("hides the goal and todo rails while the index is open", async () => {
		const { pi, send } = setup({ summaries });
		const seen: unknown[] = [];
		pi.pi.events.on("my-pi-agent/rails-screen", (value: unknown) => seen.push(value));
		const { ctx: tuiCtx } = planCtx({ mode: "tui", cwd: "/repo" });
		tuiCtx.ui.custom = async () => undefined;

		await send("", tuiCtx);

		expect(seen).toEqual([true, false]);
	});
});
