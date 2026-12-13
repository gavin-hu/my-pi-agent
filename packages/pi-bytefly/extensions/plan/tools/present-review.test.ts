/**
 * `present` seen through each surface a person answers on: the dialog, the TUI review screen, the
 * browser page, and a remote turn's prompts.
 *
 * One question, four renderings — which is why these cases sit together rather than beside the
 * `present` decisions: what a surface hands back decides whether the plan is approved, refined,
 * kept, or abandoned. Moved out of `tools.test.ts` when that suite was split one tool per file
 * (#1241).
 */

import { describe, expect, test } from "bun:test";
import { basename } from "node:path";
import { callTool, resultText } from "../../../../../test/helpers/tools.ts";
import { planCtx } from "../../../../../test/helpers/fixtures/plan.ts";
import { remoteCtx } from "../../../../../test/helpers/remote-ui.ts";
import { sectionDigests } from "../doc/digest.ts";
import { surfaceOptions } from "../render/dialog.ts";
import { PLAN_REVIEW_TIMEOUT_MS } from "../review.ts";
import {
	planAgentScope,
	planApprovingWeb,
	planCancellingWeb,
	planSavingWeb,
	planStepsFixture,
	planToolWorld,
	enterPlanThroughTool,
	savePlanThroughTool,
	signPlan,
} from "../../../../../test/helpers/plan-tool.ts";

/** The agent-dir scope is registered by the helper, so this suite holds one home for its plans. */
planAgentScope("pi-plan-present-review-agent-");

describe("plan present through a review surface", () => {
	test("approves from the page and records the steps", async () => {
		const { web, starts } = planApprovingWeb([]);
		const world = planToolWorld(web);
		const { enter, write, runtime, root } = world;
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("- [ ] one"));

		const { ctx } = planCtx({ mode: "tui", custom: { action: "browser" }, cwd: root });
		const result = await signPlan(world, planPath, ctx);
		expect(starts[0]?.canApprove).toBe(true);
		expect(result.details).toMatchObject({ signed: true });
	});

	test("returns the user's refinement and stays in plan mode", async () => {
		const { enter, present, write, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(
			write,
			planCtx({ cwd: root }).ctx,
			planStepsFixture("1. Use a generator"),
		);

		const { ctx } = planCtx({ select: "revise", editor: "Use a hand-written lexer instead.", cwd: root });
		const result = await callTool(present, { file: planPath }, ctx);
		expect(result.details.answer).toBe("refined");
		expect(result.details.refinement).toBe("Use a hand-written lexer instead.");
		expect(result.content[0].text).toContain("Use a hand-written lexer instead.");
		expect(runtime.isEnabled()).toBe(true);
	});

	test("an answer the options do not name keeps planning instead of becoming feedback", async () => {
		const { enter, present, write, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(
			write,
			planCtx({ cwd: root }).ctx,
			planStepsFixture("1. Use a generator"),
		);

		const { ctx } = planCtx({ select: "1. make step 2 smaller", cwd: root });
		const result = await callTool(present, { file: planPath }, ctx);
		expect(result.details.answer).not.toBe("refined");
		expect(result.details.signed).toBeUndefined();
		expect(runtime.isEnabled()).toBe(true);
	});

	test("an empty review keeps planning without approving", async () => {
		const { enter, present, write, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(
			write,
			planCtx({ cwd: root }).ctx,
			planStepsFixture("1. Use a generator"),
		);

		const { ctx } = planCtx({ select: "   ", cwd: root });
		const result = await callTool(present, { file: planPath }, ctx);
		expect(result.details.answer).not.toBe("cancelled");
		expect(result.details.signed).toBeUndefined();
		expect(runtime.isEnabled()).toBe(true);
	});

	test("uses the review screen in TUI mode", async () => {
		const world = planToolWorld();
		const { enter, write, runtime, root } = world;
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("1. Do it"));

		const { ctx } = planCtx({ mode: "tui", custom: { action: "approve" }, cwd: root });
		const result = await signPlan(world, planPath, ctx);
		expect(result.details).toMatchObject({ signed: true });
		expect(runtime.isEnabled()).toBe(false);
	});

	test("carries an inline TUI refinement through", async () => {
		const { enter, present, write, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(
			write,
			planCtx({ cwd: root }).ctx,
			planStepsFixture("1. Use a generator"),
		);

		const { ctx } = planCtx({
			mode: "tui",
			custom: { action: "refine", refinement: "use a hand-written lexer" },
			cwd: root,
		});
		const result = await callTool(present, { file: planPath }, ctx);
		expect(result.details.answer).toBe("refined");
		expect(result.details.refinement).toBe("use a hand-written lexer");
		expect(result.content[0].text).toContain("use a hand-written lexer");
		expect(runtime.isEnabled()).toBe(true);
	});

	test("a browser save returns the comments as a refinement", async () => {
		const note = { at: "2026-12-09T10:00:00.000Z", section: "outcome", quote: "one", text: "make it concrete" };
		const { enter, present, write, runtime, root } = planToolWorld(planSavingWeb([note]));
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("- one"));

		const { ctx, notifications } = planCtx({ mode: "tui", custom: { action: "browser" }, cwd: root });
		const result = await callTool(present, { file: planPath }, ctx);
		expect(result.details.answer).toBe("refined");
		expect(result.details.refinement).toContain("make it concrete");
		// A round of notes with no direction still asks for a revision: the model is told which shape it
		// was handed rather than left to read a bug report with no ask in it.
		expect(result.content[0].text).toContain("left notes on the plan and asks for the revision they describe");
		expect(runtime.isEnabled()).toBe(true);
		expect(notifications.some((message) => message.includes("Plan review:"))).toBe(true);
	});

	test("a browser save carrying a direction is reported as an instruction to rewrite", async () => {
		const note = {
			at: "2026-12-09T10:00:00.000Z",
			section: "outcome",
			text: "lead with the guarantee",
			intent: "refine" as const,
			scope: "plan" as const,
		};
		const { enter, present, write, runtime, root } = planToolWorld(planSavingWeb([note]));
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("- one"));

		const { ctx } = planCtx({ mode: "tui", custom: { action: "browser" }, cwd: root });
		const result = await callTool(present, { file: planPath }, ctx);

		expect(result.details.answer).toBe("refined");
		expect(result.content[0].text).toContain("asked to refine the plan");
		expect(result.content[0].text).toContain("[refine \u00b7 plan]");
		expect(runtime.isEnabled()).toBe(true);
	});

	test("a second review compares against what the first one showed", async () => {
		const { web, starts } = planApprovingWeb([]);
		const { enter, present, write, runtime, root } = planToolWorld(web);
		await enterPlanThroughTool(enter, runtime, root);
		const ctx = planCtx({ cwd: root }).ctx;
		const planPath = await savePlanThroughTool(write, ctx, planStepsFixture("- [ ] One"));

		const first = planCtx({ mode: "tui", cwd: root }).ctx;
		first.ui.custom = async () => ({ action: "refine", refinement: "tighten the goal" });
		await callTool(present, { file: planPath }, first);

		await callTool(write, { title: "Test plan", body: planStepsFixture("- [ ] One"), file: planPath }, ctx);

		const second = planCtx({ mode: "tui", custom: { action: "browser" }, cwd: root }).ctx;
		const result = await callTool(present, { file: planPath }, second);

		expect(result.details).toMatchObject({ answer: "approved", signed: true });
		expect(starts[0].baseline).toEqual(sectionDigests(planStepsFixture("- [ ] One")));
		expect(starts[0].baseline).not.toEqual(sectionDigests(planStepsFixture("- [ ] Two")));
	});

	test("a browser approve leaves plan mode and seeds the todo list", async () => {
		const note = { at: "2026-12-09T10:00:00.000Z", section: "outcome", quote: "one", text: "ship it" };
		const { web, starts } = planApprovingWeb([note]);
		const { enter, present, write, runtime, root, activeTools } = planToolWorld(web);
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(
			write,
			planCtx({ cwd: root }).ctx,
			planStepsFixture("1. Read the parser\n2. Update tests"),
		);

		const { ctx, toolCalls } = planCtx({ mode: "tui", custom: { action: "browser" }, cwd: root });
		const shown = await callTool(present, { file: planPath }, ctx);

		expect(starts[0]).toMatchObject({ canApprove: true });
		expect(shown.details.signed).toBe(true);
		// The comments the ask carried travel with its result; the sign rejects nothing they name.
		expect(shown.details.notes).toEqual([note]);
		expect(shown.content[0].text).toContain("ship it");
		expect(runtime.isEnabled()).toBe(false);
		expect(activeTools()).toContain("write");
		expect(toolCalls[0]?.name).toBe("todo");
		expect(shown.content[0].text).toContain("Plan approved");
	});

	test("an aborted call never opens the browser review", async () => {
		const { web, starts } = planApprovingWeb([]);
		const { enter, present, write, runtime, root } = planToolWorld(web);
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("- one"));

		const controller = new AbortController();
		controller.abort();
		const { ctx } = planCtx({ mode: "tui", custom: { action: "browser" }, cwd: root });
		const result = await present.execute("call-1", { file: planPath }, controller.signal, undefined, ctx);

		expect(starts).toEqual([]);
		expect(result.details).toMatchObject({ answer: "kept" });
		expect(resultText(result)).toContain("Plan not approved");
		expect(runtime.isEnabled()).toBe(true);
	});

	test("the surface is asked once, and Back to Pi lands on the screen without asking again", async () => {
		const { enter, present, write, runtime, root } = planToolWorld(planCancellingWeb());
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("- one"));

		const { ctx, selects } = planCtx({ mode: "tui", select: "Browser page", cwd: root });
		let calls = 0;
		ctx.ui.custom = async () => {
			calls += 1;
			return { action: "keep" };
		};
		const result = await callTool(present, { file: planPath }, ctx);

		// The page was closed, so the reader lands on the screen — and the question they already
		// answered is not asked a second time inside the same present.
		expect(selects).toEqual([surfaceOptions("en")]);
		expect(calls).toBe(1);
		expect(result.details.signed).toBeUndefined();
		expect(runtime.isEnabled()).toBe(true);
	});

	test("a cancelled browser review returns to the review screen", async () => {
		const { enter, present, write, runtime, root } = planToolWorld(planCancellingWeb());
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("- one"));

		const { ctx } = planCtx({ mode: "tui", cwd: root });
		let calls = 0;
		ctx.ui.custom = async () => (calls++ === 0 ? { action: "browser" } : { action: "keep" });
		const result = await callTool(present, { file: planPath }, ctx);
		expect(calls).toBe(2);
		expect(result.details.signed).toBeUndefined();
		expect(result.details.answer).not.toBe("refined");
		expect(runtime.isEnabled()).toBe(true);
	});

	test("uses dialogs on a remote turn instead of the review screen", async () => {
		const { enter, present, write, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("1. Do it"));

		const { ctx, customCalls, files, posted, selects, events, timeouts } = remoteCtx({
			cwd: root,
			select: ["Terminal", "approve"],
		});
		const result = await callTool(present, { file: planPath }, ctx);
		expect(result.details).toMatchObject({ answer: "approved", signed: true });
		expect(customCalls).toEqual([]);
		expect(files).toEqual([{ path: planPath, name: basename(planPath) }]);
		// The surface is asked before the plan goes out: a file is not sent to a page nobody chose.
		expect(events).toEqual(["select", "file", "post", "select"]);
		expect(selects).toEqual([
			["Terminal", "Browser page"],
			["Approve", "Keep planning", "Exit plan mode", "Revise"],
		]);
		const digest = posted[0] ?? "";
		expect(digest).toContain("(1 step)");
		expect(digest).toContain("Plan mode is on");
		expect(digest).toContain("1. Do it");
		expect(digest).toContain("The plan is above.");
		expect(timeouts).toEqual([PLAN_REVIEW_TIMEOUT_MS]);
	});

	test("the digest names the plan title when the file has one", async () => {
		const { enter, present, write, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("1. Do it"));

		const { ctx, posted } = remoteCtx({ cwd: root, select: "exit" });
		await callTool(present, { file: planPath }, ctx);
		expect(posted[0]).toContain("Plan: Test plan (1 step)");
	});

	test("keeps planning when the keep option is chosen", async () => {
		const { enter, present, write, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("1. Do it"));

		const { ctx, posted, files, editorCalls, timeouts } = remoteCtx({ cwd: root, select: "keep" });
		const result = await callTool(present, { file: planPath }, ctx);
		expect(result.details.signed).toBeUndefined();
		expect(runtime.isEnabled()).toBe(true);
		expect(files).toEqual([{ path: planPath, name: basename(planPath) }]);
		expect(posted).toHaveLength(1);
		expect(editorCalls).toEqual([]);
		expect(timeouts).toEqual([PLAN_REVIEW_TIMEOUT_MS]);
	});

	test("asks for the revision only after the revise option", async () => {
		const { enter, present, write, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("1. Do it"));

		const { ctx, events } = remoteCtx({ cwd: root, select: ["Terminal", "revise"], editor: "make step 2 smaller" });
		const result = await callTool(present, { file: planPath }, ctx);
		expect(result.details.refinement).toBe("make step 2 smaller");
		expect(events).toEqual(["select", "file", "post", "select", "editor"]);
	});

	test("falls back to the plan text when the file cannot be sent", async () => {
		const { enter, present, write, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("1. Do it"));

		const { ctx, posted, events, setFileResult } = remoteCtx({ cwd: root, select: ["Terminal", "approve"] });
		setFileResult(false);
		await callTool(present, { file: planPath }, ctx);
		expect(events).toEqual(["select", "file", "post", "post", "select"]);
		expect(posted[0]).toContain("# Test plan");
		expect(posted[0]).toContain("1. Do it");
	});

	test("mounts the review screen as a full-screen overlay", async () => {
		const { enter, present, write, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("1. Do it"));

		const { ctx } = planCtx({ mode: "tui", cwd: root });
		const seen: unknown[] = [];
		ctx.ui.custom = async (_factory: unknown, options: unknown) => {
			seen.push(options);
			return "approve";
		};
		await callTool(present, { file: planPath }, ctx);

		expect(seen).toEqual([
			{
				overlay: true,
				overlayOptions: { width: "100%", maxHeight: "100%", anchor: "top-left", margin: 0 },
			},
		]);
	});
});
