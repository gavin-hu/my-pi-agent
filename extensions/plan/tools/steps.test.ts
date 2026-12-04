/**
 * The `steps` action: ticking a plan's own steps and the todo items its approval seeded.
 *
 * `steps.test.ts` beside the extension owns what a step *is*; these cases drive the verb, so they
 * read and rewrite a plan file through the tool. Moved out of `tools.test.ts` when that suite was
 * split one tool per file (#1241).
 */

import { describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { TODO_TOOL } from "../../../lib/host/tool-names.ts";
import { fakeTheme } from "../../../test/helpers/fakes.ts";
import { callTool } from "../../../test/helpers/tools.ts";
import { planCtx } from "../../../test/helpers/fixtures/plan.ts";
import { shortenPath } from "../../../lib/core/text.ts";
import {
	planAgentScope,
	planStepList,
	planStepsFixture,
	planTodoBranch,
	planToolWorld,
	enterPlanThroughTool,
	savePlanThroughTool,
	approvePlanThroughTool,
} from "../../../test/helpers/plan-tool.ts";

/** The agent-dir scope is registered by the helper, so this suite holds one home for its plans. */
const { plansDir } = planAgentScope("pi-plan-steps-agent-");

describe("plan steps", () => {
	test("ticks steps off in an approved plan and reports progress", async () => {
		const { enter, exit, write, setSteps, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(
			write,
			planCtx({ cwd: root }).ctx,
			planStepsFixture("1. One\n2. Two\n3. Three"),
		);
		await approvePlanThroughTool(exit, planPath, root);

		const { ctx } = planCtx({ cwd: root });
		const result = await callTool(
			setSteps,
			{
				plan_path: planPath,
				updates: [
					{ step: 1, status: "completed", expected: "One" },
					{ step: 3, status: "completed", expected: "Three" },
				],
			},
			ctx,
		);
		const details = result.details as { done: number; total: number };

		expect(result.isError).toBeUndefined();
		expect(details.done).toBe(2);
		expect(details.total).toBe(3);
		expect(result.content[0].text).toContain("Steps 1, 3 completed (2/3 done)");
		expect(planStepList(planPath)).toBe("1. [x] One\n2. Two\n3. [x] Three");
	});

	test("reopens a step and drops its DONE marker", async () => {
		const { enter, exit, write, setSteps, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(
			write,
			planCtx({ cwd: root }).ctx,
			planStepsFixture("- First [DONE:1]\n- Second"),
		);
		await approvePlanThroughTool(exit, planPath, root);

		const { ctx } = planCtx({ cwd: root });
		const result = await callTool(
			setSteps,
			{ plan_path: planPath, updates: [{ step: 1, status: "pending", expected: "First" }] },
			ctx,
		);
		const details = result.details as { done: number };

		expect(result.isError).toBeUndefined();
		expect(details.done).toBe(0);
		expect(planStepList(planPath)).toBe("- [ ] First\n- Second");
	});

	test("refuses a stale expected text and leaves the file unchanged", async () => {
		const { enter, exit, write, setSteps, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("1. One\n2. Two"));
		await approvePlanThroughTool(exit, planPath, root);

		const { ctx } = planCtx({ cwd: root });
		const result = await callTool(
			setSteps,
			{ plan_path: planPath, updates: [{ step: 2, status: "completed", expected: "Wire it" }] },
			ctx,
		);

		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain('Step 2 no longer reads "Wire it"');
		expect(planStepList(planPath)).toBe("1. One\n2. Two");
	});

	test("accepts an expected text that matches after normalization", async () => {
		const { enter, exit, write, setSteps, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("1. One\n2. Two"));
		await approvePlanThroughTool(exit, planPath, root);

		const { ctx } = planCtx({ cwd: root });
		const result = await callTool(
			setSteps,
			{ plan_path: planPath, updates: [{ step: 1, status: "completed", expected: "  ONE " }] },
			ctx,
		);

		expect(result.isError).toBeUndefined();
		expect(planStepList(planPath)).toBe("1. [x] One\n2. Two");
	});

	test("ticks the todo item approval seeded from the same step", async () => {
		const { enter, exit, write, setSteps, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("1. One\n2. Two"));
		await approvePlanThroughTool(exit, planPath, root);

		const { ctx, toolCalls } = planCtx({
			cwd: root,
			branch: planTodoBranch([
				{ content: "One", status: "pending" },
				{ content: "Two", status: "pending" },
			]),
		});
		const result = await callTool(
			setSteps,
			{ plan_path: planPath, updates: [{ step: 1, status: "completed", expected: "One" }] },
			ctx,
		);

		expect(result.isError).toBeUndefined();
		expect(toolCalls).toHaveLength(1);
		expect(toolCalls[0]?.name).toBe(TODO_TOOL);
		expect(toolCalls[0]?.args).toMatchObject({
			todos: [
				{ content: "One", status: "completed" },
				{ content: "Two", status: "pending" },
			],
		});
		expect(result.content[0].text).toContain("; 1 todo item updated");
		expect(planStepList(planPath)).toBe("1. [x] One\n2. Two");
	});

	test("writes nothing when the matching item is already in that state", async () => {
		const { enter, exit, write, setSteps, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("1. One"));
		await approvePlanThroughTool(exit, planPath, root);

		const { ctx, toolCalls } = planCtx({
			cwd: root,
			branch: planTodoBranch([{ content: "One", status: "completed" }]),
		});
		const result = await callTool(
			setSteps,
			{ plan_path: planPath, updates: [{ step: 1, status: "completed", expected: "One" }] },
			ctx,
		);

		expect(result.isError).toBeUndefined();
		expect(toolCalls).toHaveLength(0);
		expect(result.content[0].text).toContain(`(1/1 done) in ${shortenPath(plansDir(root))}`);
		expect(result.content[0].text).not.toContain("todo item");
	});

	test("reports a step with no matching todo item instead of inventing one", async () => {
		const { enter, exit, write, setSteps, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("1. One"));
		await approvePlanThroughTool(exit, planPath, root);

		const { ctx, toolCalls } = planCtx({
			cwd: root,
			branch: planTodoBranch([{ content: "Renamed", status: "pending" }]),
		});
		const result = await callTool(
			setSteps,
			{ plan_path: planPath, updates: [{ step: 1, status: "completed", expected: "One" }] },
			ctx,
		);

		expect(toolCalls).toHaveLength(0);
		expect(result.content[0].text).toContain("; 1 step has no matching todo item");
		expect(planStepList(planPath)).toBe("1. [x] One");
	});

	test("reports a failed todo write without turning the written plan into an error", async () => {
		const { enter, exit, write, setSteps, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("1. One"));
		await approvePlanThroughTool(exit, planPath, root);

		const { ctx } = planCtx({
			cwd: root,
			branch: planTodoBranch([{ content: "One", status: "pending" }]),
			executeError: "at most 50 todos are allowed",
		});
		const result = await callTool(
			setSteps,
			{ plan_path: planPath, updates: [{ step: 1, status: "completed", expected: "One" }] },
			ctx,
		);

		expect(result.isError).toBeUndefined();
		expect(result.content[0].text).toContain("could not update 1 todo item in the todo list");
		expect(result.content[0].text).toContain("at most 50 todos are allowed");
		expect(planStepList(planPath)).toBe("1. [x] One");
	});

	test("refuses when any step is out of range and leaves the file unchanged", async () => {
		const { enter, exit, write, setSteps, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("- One"));
		await approvePlanThroughTool(exit, planPath, root);

		const { ctx } = planCtx({ cwd: root });
		const result = await callTool(
			setSteps,
			{
				plan_path: planPath,
				updates: [
					{ step: 1, status: "completed", expected: "One" },
					{ step: 5, status: "completed", expected: "Five" },
				],
			},
			ctx,
		);

		expect(result.isError).toBe(true);
		expect(result.content[0].text).toContain("out of range");
		expect(planStepList(planPath)).toBe("- One");
	});

	test("refuses a plan outside the plans directory", async () => {
		const { enter, setSteps, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		runtime.disable(planCtx({ cwd: root }).ctx);
		writeFileSync(join(root, "secret.md"), "- One");

		const { ctx } = planCtx({ cwd: root });
		const result = await callTool(
			setSteps,
			{ plan_path: join(root, "secret.md"), updates: [{ step: 1, status: "completed", expected: "One" }] },
			ctx,
		);

		expect(result.isError).toBe(true);
		expect(readFileSync(join(root, "secret.md"), "utf-8")).toBe("- One");
	});

	test("refuses while still in plan mode", async () => {
		const { enter, write, setSteps, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("- One"));

		const { ctx } = planCtx({ cwd: root });
		const result = await callTool(
			setSteps,
			{ plan_path: planPath, updates: [{ step: 1, status: "completed", expected: "One" }] },
			ctx,
		);

		expect(result.isError).toBe(true);
		expect(runtime.isEnabled()).toBe(true);
		expect(planStepList(planPath)).toBe("- One");
	});

	test("renders the completion state", () => {
		const { setSteps } = planToolWorld();
		const component = setSteps.renderResult(
			{
				details: {
					action: "steps",
					path: "/x/plans/p.md",
					relativePath: ".pi/plans/p.md",
					updates: [{ step: 2, status: "completed" }],
					done: 2,
					total: 5,
				},
			},
			{ expanded: false },
			fakeTheme,
		);
		const text = component.render(80).join("\n");
		expect(text).toContain("Step 2 done");
		expect(text).toContain("2/5");
	});
});
