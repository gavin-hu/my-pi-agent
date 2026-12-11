/**
 * The `/plan` command and the review gate: the one act `/plan` is, and the decision
 * flow shared by the `present` action and the browser.
 *
 * The runtime and the browser server are doubles, so nothing here writes a plan
 * or opens a socket. `review.ts` is driven through its context and web seams,
 * which is where the abort, baseline, and re-offer rules live. The store's own
 * door is `plans-command.test.ts`'s.
 */

import { describe, expect, test } from "bun:test";
import { registerCommands } from "./commands.ts";
import { sectionDigests } from "./doc/digest.ts";
import { type ReviewBaselines, reviewPlan, runBrowserReview } from "./review.ts";
import { planCtx, makePlanPi, storedSamplePlan } from "../../test/helpers/fixtures/plan.ts";
import { fakePlanRuntime, type PlanCommandOptions } from "../../test/helpers/plan-command.ts";
import { postedNote } from "../../test/helpers/fixtures/plan-web.ts";

import type { PlanReviewOptions, PlanReviewResult, PlanWebReview } from "./web.ts";

const PATH = "~/.pi/agent/plans/a1f9c02/2026-10-14-1600-demo.md";

function setup(options: PlanCommandOptions & { idle?: boolean } = {}) {
	const { runtime, enableCalls, marks } = fakePlanRuntime(options);
	const pi = makePlanPi();
	registerCommands(pi.pi, runtime);
	const { ctx, notifications } = planCtx({ cwd: "/repo", isIdle: () => options.idle ?? true });
	return { pi, ctx, notifications, runtime, enableCalls, marks };
}

describe("/plan takes only tasks", () => {
	test("sends every line after it as the task, the words the store used to reserve included", async () => {
		// `share`, `cancel`, and `review` were retired subcommands; `list` and `prune` moved to
		// `/plans`. One rule now: the line is the task, and entering the mode comes first.
		const lines = ["list", "prune", "list the untracked files", "review", "cancel that idea", "share the load"];
		const { pi, runtime, ctx } = setup();

		for (const line of lines) await pi.commands.get("plan").handler(line, ctx);

		expect(pi.sentMessages.map((message) => message.content)).toEqual(lines);
		expect(runtime.isEnabled()).toBe(true);
	});

	test("toggles the mode and says which way it went", async () => {
		const { pi, ctx, notifications, runtime } = setup();

		await pi.commands.get("plan").handler("", ctx);
		expect(notifications).toEqual(["Plan mode enabled — read-only until you approve or leave."]);

		await pi.commands.get("plan").handler("", ctx);
		expect(notifications.at(-1)).toBe("Plan mode disabled — full access restored.");
		expect(runtime.isEnabled()).toBe(false);
	});

	test("says nothing extra when the branch refuses the toggle", async () => {
		// The branch holds the seat, so the runtime refuses and says why. A door that then
		// announced "disabled" would be claiming a change nobody made.
		const refusal = "Lead mode holds the seat: `/lead drop` gives it back before planning.";
		const { pi, ctx, notifications } = setup({ refuseToggle: refusal });

		await pi.commands.get("plan").handler("", ctx);

		expect(notifications).toEqual([refusal]);
	});
});

/** A baselines seam that records what was marked and reports the last one. */
function baselines(initial?: string): ReviewBaselines & { marked: Array<{ path: string; content: string }> } {
	const marked: Array<{ path: string; content: string }> = [];
	let shown = initial === undefined ? undefined : sectionDigests(initial);
	return {
		marked,
		reviewed: () => shown,
		markReviewed: (path, content) => {
			marked.push({ path, content });
			shown = sectionDigests(content);
		},
	};
}

/** A browser review that stays open until its page acts or its turn is aborted. */
function webThatWaits() {
	const starts: PlanReviewOptions[] = [];
	const closes: number[] = [];
	const web: PlanWebReview = {
		start: async (_cwd, _plan, options) => {
			starts.push(options ?? {});
			let settle: (result: PlanReviewResult) => void = () => {};
			const done = new Promise<PlanReviewResult>((resolve) => {
				settle = resolve;
			});
			let closed = false;
			const close = async () => {
				if (closed) return;
				closed = true;
				closes.push(1);
				settle({ status: "cancelled" });
			};
			options?.signal?.addEventListener("abort", () => void close());
			return {
				kind: "open",
				session: { url: "http://127.0.0.1:1/?token=t", port: 1, done, parked: false, close },
			};
		},
		current: () => undefined,
		closeFor: async () => {},
		closeAll: async () => {},
	};
	return { web, starts, closes };
}

/** A browser review whose page answers immediately. */
function webThatResolves(result: PlanReviewResult) {
	const starts: PlanReviewOptions[] = [];
	const closes: number[] = [];
	const web: PlanWebReview = {
		start: async (_cwd, _plan, options) => {
			starts.push(options ?? {});
			return {
				kind: "open",
				session: {
					url: "http://127.0.0.1:1/?token=t",
					port: 1,
					done: Promise.resolve(result),
					parked: false,
					close: async () => {
						closes.push(1);
					},
				},
			};
		},
		current: () => undefined,
		closeFor: async () => {},
		closeAll: async () => {},
	};
	return { web, starts, closes };
}

/** A browser review whose server never binds: the mount's own reason, as the `refused` arm. */
function webThatFails(): PlanWebReview {
	return {
		start: async () => ({ kind: "refused", reason: "bind failed" }),
		current: () => undefined,
		closeFor: async () => {},
		closeAll: async () => {},
	};
}

/** The failure the arm does not carry: a lazy seam whose own import threw. */
function webThatThrows(): PlanWebReview {
	return {
		...webThatFails(),
		start: async () => {
			throw new Error("no server module");
		},
	};
}

/** A TUI context whose review screen answers with `choices`, in order. */
function tuiCtx(choices: unknown[], editorAnswers: Array<string | undefined> = []) {
	const { ctx, notifications } = planCtx({ mode: "tui" });
	const queue = [...choices];
	const answers = [...editorAnswers];
	let editorCalls = 0;
	ctx.ui.custom = async () => queue.shift();
	ctx.ui.editor = async () => {
		editorCalls++;
		return answers.shift();
	};
	return { ctx, notifications, editorCalls: () => editorCalls };
}

/** Let the loop reach its first await. */
async function started(starts: unknown[]): Promise<void> {
	for (let tick = 0; tick < 20 && starts.length === 0; tick++) await Promise.resolve();
}

const readingPlans = (content = storedSamplePlan()) => ({ read: async () => content });

describe("review gate", () => {
	test("an aborted turn closes the browser review and keeps planning", async () => {
		const controller = new AbortController();
		const { web, starts, closes } = webThatWaits();
		const { ctx } = tuiCtx([{ action: "browser" }]);

		const pending = reviewPlan({
			ctx,
			web,
			plans: readingPlans(),
			baselines: baselines(),
			plan: storedSamplePlan(),
			signal: controller.signal,
		});
		await started(starts);
		controller.abort();
		const decision = await pending;

		expect(decision.action).toBe("keep");
		expect(closes).toEqual([1]);
		expect(starts[0]?.canApprove).toBe(true);
		expect(starts[0]?.signal).toBe(controller.signal);
	});

	test("an already-aborted turn never opens a screen or a server", async () => {
		const controller = new AbortController();
		controller.abort();
		const { web, starts } = webThatWaits();
		const { ctx } = tuiCtx([{ action: "browser" }]);

		const decision = await reviewPlan({
			ctx,
			web,
			plans: readingPlans(),
			baselines: baselines(),
			plan: storedSamplePlan(),
			signal: controller.signal,
		});

		expect(decision.action).toBe("keep");
		expect(starts).toEqual([]);
	});

	test("an approval carries the notes the page collected", async () => {
		const notes = [postedNote("steps", "ship it", { quote: "one" })];
		const { web, closes } = webThatResolves({ status: "approved", plan: storedSamplePlan(), notes });
		const { ctx } = tuiCtx([{ action: "browser" }]);

		const decision = await reviewPlan({
			ctx,
			web,
			plans: readingPlans(),
			baselines: baselines(),
			plan: storedSamplePlan(),
		});

		expect(decision).toMatchObject({ action: "approve", notes });
		expect(closes).toEqual([1]);
	});

	test("a save comes back as a browser refinement, not an approval", async () => {
		const notes = [postedNote("steps", "make it concrete", { quote: "one" })];
		const revised = storedSamplePlan();
		const { web } = webThatResolves({ status: "saved", plan: revised, notes });
		const { ctx } = tuiCtx([{ action: "browser" }]);

		const decision = await reviewPlan({
			ctx,
			web,
			plans: readingPlans(),
			baselines: baselines(),
			plan: storedSamplePlan(),
		});

		expect(decision).toMatchObject({ action: "refine", direction: false, notes });
		if (decision.action !== "refine") throw new Error("expected a refinement");
		expect(decision.refinement).toContain("make it concrete");
		// A note is a record in the ledger, not a marker in the body: the plan the model is handed
		// is the text the page rendered.
		expect(decision.plan.content).toBe(revised.content);
	});

	test("a save with no notes returns to the review screen", async () => {
		const { web } = webThatResolves({ status: "saved", plan: storedSamplePlan(), notes: [] });
		const { ctx } = tuiCtx([{ action: "browser" }, { action: "approve" }]);
		const seam = baselines();

		const decision = await reviewPlan({ ctx, web, plans: readingPlans(), baselines: seam, plan: storedSamplePlan() });

		// Nothing was asked for, so the screen is shown again rather than the model being
		// told to read comments that do not exist.
		expect(decision.action).toBe("approve");
		expect(seam.marked).toHaveLength(2);
	});

	test("a server that cannot start names why and re-offers the review screen", async () => {
		const { ctx, notifications } = tuiCtx([{ action: "browser" }, { action: "approve" }]);
		const seam = baselines();

		const decision = await reviewPlan({
			ctx,
			web: webThatFails(),
			plans: readingPlans(),
			baselines: seam,
			plan: storedSamplePlan(),
		});

		expect(decision.action).toBe("approve");
		// The refusal is `serve`'s sentence, not a fixed line: `bind failed` is what the seam here
		// refused with.
		expect(notifications).toContain("Plan review: the browser review server did not start (bind failed).");
		// The screen was shown twice, so the baseline advanced twice.
		expect(seam.marked).toHaveLength(2);
	});

	test("an empty refine editor returns to the review screen", async () => {
		const { ctx, editorCalls } = tuiCtx([{ action: "refine" }, { action: "approve" }], [""]);

		const decision = await reviewPlan({
			ctx,
			web: webThatFails(),
			plans: readingPlans(),
			baselines: baselines(),
			plan: storedSamplePlan(),
		});

		expect(decision.action).toBe("approve");
		expect(editorCalls()).toBe(1);
	});

	test("a typed refinement is reported as the user's request", async () => {
		const { ctx } = tuiCtx([{ action: "refine" }], ["add tests"]);

		const decision = await reviewPlan({
			ctx,
			web: webThatFails(),
			plans: readingPlans(),
			baselines: baselines(),
			plan: storedSamplePlan(),
		});

		expect(decision).toMatchObject({ action: "refine", refinement: "add tests", direction: true });
		if (decision.action !== "refine") throw new Error("expected a refinement");
		expect(decision.notes).toEqual([]);
	});

	test("a direction typed at the screen is filed where it was written, as a plan-scope refine", async () => {
		const { ctx } = tuiCtx([{ action: "refine", refinement: "tighten it", place: "steps" }]);

		const decision = await reviewPlan({
			ctx,
			web: webThatFails(),
			plans: readingPlans(),
			baselines: baselines(),
			plan: storedSamplePlan(),
		});

		if (decision.action !== "refine") throw new Error("expected a refinement");
		expect(decision.direction).toBe(true);
		expect(decision.notes).toHaveLength(1);
		expect(decision.notes[0]).toMatchObject({ section: "steps", intent: "refine", scope: "plan", text: "tighten it" });
		// The line the model reads is the one every surface writes for a direction.
		expect(decision.refinement).toContain("[refine \u00b7 plan]");
	});

	test("a send carries its notes and asks for no direction", async () => {
		const drafts = [{ place: "steps", kind: "note" as const, body: "make it concrete" }];
		const { ctx } = tuiCtx([{ action: "send", drafts }]);

		const decision = await reviewPlan({
			ctx,
			web: webThatFails(),
			plans: readingPlans(),
			baselines: baselines(),
			plan: storedSamplePlan(),
		});

		if (decision.action !== "refine") throw new Error("expected a refinement");
		expect(decision.direction).toBe(false);
		expect(decision.notes.map((note) => note.text)).toContain("make it concrete");
		expect(decision.refinement).toContain("make it concrete");
	});

	test("a send with nothing queued returns to the screen instead of asking for nothing", async () => {
		const { ctx } = tuiCtx([{ action: "send" }, { action: "approve" }]);

		const decision = await reviewPlan({
			ctx,
			web: webThatFails(),
			plans: readingPlans(),
			baselines: baselines(),
			plan: storedSamplePlan(),
		});

		expect(decision.action).toBe("approve");
	});

	test("the baseline is what the screen showed, not what the page opened", async () => {
		const current = storedSamplePlan("# New plan");
		const { web, starts } = webThatResolves({ status: "approved", plan: current, notes: [] });
		const { ctx } = tuiCtx([{ action: "browser" }]);
		const seam = baselines("# Old plan");

		await reviewPlan({ ctx, web, plans: readingPlans(current), baselines: seam, plan: current });

		expect(starts[0]?.baseline).toEqual(sectionDigests("# Old plan"));
		expect(seam.marked).toEqual([{ path: PATH, content: "# New plan" }]);
	});

	test("an unrecognized screen action keeps planning", async () => {
		const { ctx } = tuiCtx(["approve"]);
		const { web, starts } = webThatWaits();

		const decision = await reviewPlan({
			ctx,
			web,
			plans: readingPlans(),
			baselines: baselines(),
			plan: storedSamplePlan(),
		});

		expect(decision.action).toBe("keep");
		expect(starts).toEqual([]);
	});
});

describe("runBrowserReview", () => {
	test("names why a server cannot start", async () => {
		const result = await runBrowserReview(webThatFails(), "/repo", storedSamplePlan(), { canApprove: false });
		expect(result).toEqual({ kind: "refused", reason: "bind failed" });
	});

	test("a deferred import that fails is still one refusal, not a throw", async () => {
		// The lazy seam throws where the loaded module refuses, and that reason is owed too: the
		// loader's error is named the same way rather than escaping the door.
		const result = await runBrowserReview(webThatThrows(), "/repo", storedSamplePlan(), { canApprove: false });
		expect(result).toEqual({ kind: "refused", reason: "no server module" });
	});

	test("an aborted turn never opens the server", async () => {
		const controller = new AbortController();
		controller.abort();
		const { web, starts } = webThatWaits();

		const result = await runBrowserReview(web, "/repo", storedSamplePlan(), {
			canApprove: true,
			signal: controller.signal,
		});

		expect(result).toEqual({ kind: "reviewed", result: { status: "cancelled" } });
		expect(starts).toEqual([]);
	});

	test("reports the session as opened, then closes it", async () => {
		const { web, closes } = webThatResolves({ status: "cancelled" });
		const opened: string[] = [];

		const result = await runBrowserReview(web, "/repo", storedSamplePlan(), {
			canApprove: false,
			onOpened: (session) => opened.push(session.url),
		});

		expect(result).toEqual({ kind: "reviewed", result: { status: "cancelled" } });
		expect(opened).toEqual(["http://127.0.0.1:1/?token=t"]);
		expect(closes).toEqual([1]);
	});
});
