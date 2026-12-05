/**
 * The `exit` action's own decisions: what it refuses, what it does with an answer that keeps
 * planning, where the plan file it is handed may live, and the approval it writes into the file.
 *
 * The cases moved out of `tools.test.ts` when that suite was split one tool per file (#1241). The
 * review surfaces are `exit-review.test.ts`, the todo seed `todo-seed.test.ts`, and the block the
 * call prints `exit-render.test.ts`.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { callTool } from "../../../test/helpers/tools.ts";
import { planCtx } from "../../../test/helpers/fixtures/plan.ts";
import { shortenPath } from "../../../lib/kernel/core/text.ts";
import { readPlanDocument, MAX_STEPS } from "../doc/projections.ts";
import { composeSchemaTwo } from "../plan-compose.ts";
import {
	planAgentScope,
	planStepsFixture,
	planTodoBranch,
	planToolWorld,
	planWithStepCount,
	enterPlanThroughTool,
	savePlanThroughTool,
} from "../../../test/helpers/plan-tool.ts";

/** The agent-dir scope is registered by the helper, so this suite holds one home for its plans. */
const { plansDir } = planAgentScope("pi-plan-exit-agent-");

describe("plan exit", () => {
	test("a second exit is not a second approval: it asks nothing, seeds nothing, and restamps nothing", async () => {
		const { enter, exit, write, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const ctx = planCtx({ cwd: root }).ctx;
		const planPath = await savePlanThroughTool(write, ctx, planStepsFixture("- [ ] Wire the limiter"));
		// The reader's own item words the step the same way, so the approval claims nothing.
		const once = planCtx({
			select: "approve",
			branch: planTodoBranch([{ content: "Wire the limiter", status: "pending" }]),
			cwd: root,
		});
		await callTool(exit, { plan_path: planPath }, once.ctx);
		expect(runtime.seeded(planPath)).toEqual([]);
		const approved = readPlanDocument(readFileSync(planPath, "utf-8"));
		expect(approved.ok).toBe(true);
		if (!approved.ok) return;
		const stamp = approved.document.approved?.at;
		expect(stamp).toMatch(/^\d{4}-/);

		// The approval ended plan mode and is written into the ledger, so nothing approves the plan
		// again: the second exit asks, seeds and stamps nothing, and the ledger is left as it was.
		const { ctx: again, toolCalls, confirms } = planCtx({ select: "approve", confirm: true, cwd: root });
		await callTool(exit, { plan_path: planPath }, again);

		expect(toolCalls).toEqual([]);
		// An approved plan's exit is the close: it asks that, and stamps nothing.
		expect(confirms.map((ask) => ask.title)).toEqual([expect.stringContaining("Close")]);
		const restamped = readPlanDocument(readFileSync(planPath, "utf-8"));
		expect(restamped.ok ? restamped.document.approved?.at : undefined).toBe(stamp);
	});

	test("rejects when not in plan mode", async () => {
		const { exit, root } = planToolWorld();
		const { ctx } = planCtx({ select: "approve", cwd: root });
		const result = await callTool(exit, { plan_path: join(plansDir(root), "x.md") }, ctx);
		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("Not in plan mode");
	});

	test("rejects a missing plan file and a path outside the plans directory", async () => {
		const { enter, exit, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const { ctx } = planCtx({ cwd: root });

		const missing = await callTool(exit, { plan_path: join(plansDir(root), "nope.md") }, ctx);
		expect(missing.isError).toBe(true);
		expect(missing.content[0].text).toContain("No plan file");

		writeFileSync(join(root, "secret.md"), "s");
		const outside = await callTool(exit, { plan_path: join(root, "secret.md") }, ctx);
		expect(outside.isError).toBe(true);
		expect(runtime.isEnabled()).toBe(true);
	});

	test("reports an error without a UI", async () => {
		const { enter, exit, write, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("1. Do it"));

		const { ctx } = planCtx({ hasUI: false, cwd: root });
		const result = await callTool(exit, { plan_path: planPath }, ctx);
		expect(result.isError).toBe(true);
		expect(result.details.unavailable).toBe(true);
		expect(runtime.isEnabled()).toBe(true);
	});

	test("refuses to present a plan file over the step cap", async () => {
		const { enter, exit, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		// A hand-edited (or older-session) file can exceed the cap without the write action; it is
		// still a schema-2 plan, so the cap is read from its `## Approach` list.
		const store = plansDir(root);
		mkdirSync(store, { recursive: true });
		const planPath = join(store, "big.md");
		const composed = composeSchemaTwo({ content: planWithStepCount(MAX_STEPS + 1), given: [] });
		if (!composed.ok) throw new Error(composed.message);
		writeFileSync(planPath, composed.text);

		const { ctx } = planCtx({ select: "approve", cwd: root });
		const result = await callTool(exit, { plan_path: planPath }, ctx);

		expect(result.isError).toBe(true);
		expect(result.details.approved).toBe(false);
		expect(result.content[0].text).toContain(`${MAX_STEPS + 1} top-level steps`);
		expect(result.content[0].text).toContain("`plan` action `write`");
		// Nothing was approved: the session is still planning.
		expect(runtime.isEnabled()).toBe(true);
	});

	test("keeps planning when the user chooses that option", async () => {
		const { enter, exit, write, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("1. Do it"));

		const { ctx } = planCtx({ select: "keep", cwd: root });
		const result = await callTool(exit, { plan_path: planPath }, ctx);
		expect(result.details.approved).toBe(false);
		expect(result.isError).toBeUndefined();
		expect(runtime.isEnabled()).toBe(true);
	});

	test("keeps planning when the plan review is dismissed", async () => {
		// Nothing is not a decision: leaving plan mode restores write access, so it takes an answer.
		const { enter, exit, write, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("1. Do it"));

		const { ctx } = planCtx({ select: undefined, cwd: root });
		const result = await callTool(exit, { plan_path: planPath }, ctx);
		expect(result.details).toMatchObject({ approved: false });
		expect(result.details.cancelled).toBeUndefined();
		expect(result.content[0].text).toContain("Stay in plan mode");
		expect(runtime.isEnabled()).toBe(true);
	});

	test("leaves plan mode through the Exit review option, reporting it once", async () => {
		const { enter, exit, write, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("1. Do it"));

		const { ctx, notices } = planCtx({ select: "cancel", cwd: root });
		const result = await callTool(exit, { plan_path: planPath }, ctx);
		expect(result.details.cancelled).toBe(true);
		expect(runtime.isEnabled()).toBe(false);
		expect(notices).toEqual([]);
		expect(result.content[0].text).toContain("The plan was not approved");
		expect(existsSync(planPath)).toBe(true);
	});

	test("accepts a plan_path named relative to the store", async () => {
		const { enter, exit, write, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("1. Do it"));

		const { ctx } = planCtx({ select: "approve", cwd: root });
		const result = await callTool(exit, { plan_path: basename(planPath) }, ctx);
		expect(result.details.approved).toBe(true);
	});

	test("accepts a plan_path spelled the way the tool displays it", async () => {
		const { enter, exit, write, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("1. Do it"));

		const { ctx } = planCtx({ select: "approve", cwd: root });
		const result = await callTool(exit, { plan_path: shortenPath(planPath) }, ctx);
		expect(result.details.approved).toBe(true);
	});

	test("writes the approval into the plan, and a refinement that only ticks a step keeps it", async () => {
		const { enter, exit, write, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const ctx = planCtx({ cwd: root }).ctx;
		const planPath = await savePlanThroughTool(write, ctx, planStepsFixture("- [ ] One"));

		const { ctx: review } = planCtx({ select: "approve", cwd: root });
		await callTool(exit, { plan_path: planPath }, review);

		const approved = readPlanDocument(readFileSync(planPath, "utf-8"));
		expect(approved.ok).toBe(true);
		if (!approved.ok) return;
		const stamp = approved.document.approved;
		// One digest per signed section, seven hex characters each, and the instant it was taken.
		expect(Object.keys(stamp?.sections ?? {}).length).toBeGreaterThan(0);
		for (const digest of Object.values(stamp?.sections ?? {})) expect(digest).toMatch(/^[0-9a-f]{7}$/);
		expect(stamp?.at).toMatch(/^\d{4}-/);
		const revision = approved.document.ledger?.revision ?? 0;

		// A refinement that only moves a checkbox keeps the stamp: progress is not the words the
		// approval covered, so ticking a step is not re-approving the plan.
		await enterPlanThroughTool(enter, runtime, root);
		await callTool(write, { title: "Test plan", content: planStepsFixture("- [x] One"), plan_path: planPath }, ctx);
		const replanned = readPlanDocument(readFileSync(planPath, "utf-8"));
		expect(replanned.ok).toBe(true);
		if (!replanned.ok) return;
		expect(replanned.document.approved).toEqual(stamp);
		expect(replanned.document.ledger?.revision).toBe(revision + 1);
	});

	test("reads a step's tick from the todo list, not the file", async () => {
		const { enter, exit, write, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("1. One\n2. Two"));
		const { ctx: review } = planCtx({ select: "approve", cwd: root });
		await callTool(exit, { plan_path: planPath }, review);

		// Progress is the list's: one row says its step is done, and the file says nothing.
		const { ctx } = planCtx({
			confirm: true,
			branch: planTodoBranch([
				{ content: "One", status: "completed", planStep: { path: planPath, step: 1 } },
				{ content: "Two", status: "pending", planStep: { path: planPath, step: 2 } },
			]),
			cwd: root,
		});
		const closed = await callTool(exit, { plan_path: planPath }, ctx);

		expect(closed.details).toMatchObject({ closed: true, done: 1, total: 2 });
		// The close writes the ledger's answer; the words a reader approved are untouched, and no
		// checkbox moved because the tick exists only on the todo row.
		expect(readFileSync(planPath, "utf-8")).not.toContain("[x]");
	});

	test("drops the approval when a refinement changes the promise", async () => {
		const { enter, exit, write, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const ctx = planCtx({ cwd: root }).ctx;
		const planPath = await savePlanThroughTool(write, ctx, planStepsFixture("- [ ] One"));
		const { ctx: review } = planCtx({ select: "approve", cwd: root });
		await callTool(exit, { plan_path: planPath }, review);

		// One edited sentence in a signed section is a different promise, so the stamp goes.
		await enterPlanThroughTool(enter, runtime, root);
		const refined = planStepsFixture("- [ ] One").replace("The change lands.", "A different promise.");
		await callTool(write, { title: "Test plan", content: refined, plan_path: planPath }, ctx);

		const widened = readPlanDocument(readFileSync(planPath, "utf-8"));
		expect(widened.ok).toBe(true);
		if (!widened.ok) return;
		expect(widened.document.approved).toBeUndefined();
		expect(widened.document.promise.outcome).toBe("A different promise.");
	});
});
