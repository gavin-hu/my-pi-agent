/**
 * What an approval writes beyond the plan file: the todo items the plan's `Approach` seeds, the merge
 * with a list the session already holds, and the session goal the plan's outcome sets.
 *
 * `todo-seed.ts` owns the first half and `approve` the second, so both are proved here — against a real
 * todo tool result on the branch and a fake `goal` tool in the registry. Moved out of `tools.test.ts`
 * when that suite was split one tool per file (#1241).
 */

import { describe, expect, test } from "bun:test";
import { GOAL_TOOL, TODO_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { callTool, resultText } from "../../../../../test/helpers/tools.ts";
import { olderGoalEntry, resultEntry } from "../../../../../test/helpers/fixtures/goal.ts";
import { planCtx } from "../../../../../test/helpers/fixtures/plan.ts";
import {
	planAgentScope,
	planStepsFixture,
	planTodoBranch,
	planToolWorld,
	planWithStepCount,
	enterPlanThroughTool,
	savePlanThroughTool,
	signPlan,
	titleOf,
} from "../../../../../test/helpers/plan-tool.ts";

/** The agent-dir scope is registered by the helper, so this suite holds one home for its plans. */
planAgentScope("pi-plan-seed-agent-");

describe("what an approval leaves behind", () => {
	/**
	 * A plan aimed at `objective`: the title and `## Goal` name the same thing, so a case pins
	 * the objective the plan names rather than which of the two a surface reads for it.
	 */
	function aimedAt(objective: string, steps: string): string {
		return planStepsFixture(steps).replace("# Test plan", `# ${objective}`).replace("The change lands.", objective);
	}

	/** Approve `content` through the dialog path with the given fake ctx options. */
	async function approve(content: string, options: { branch?: unknown[]; executeError?: string } = {}) {
		const world = planToolWorld();
		const { enter, write, runtime, root } = world;
		await enterPlanThroughTool(enter, runtime, root);
		const { ctx: writing } = planCtx({ cwd: root });
		const saved = await callTool(write, { title: titleOf(content), body: content }, writing);
		const planPath = (saved.details as { path: string }).path;
		const fake = planCtx({
			select: "approve",
			branch: options.branch,
			executeError: options.executeError,
			cwd: root,
		});
		const result = await signPlan(world, planPath, fake.ctx);
		return { ...fake, result };
	}

	test("approves, restores write access, and seeds the todo list from the file", async () => {
		const world = planToolWorld();
		const { enter, write, runtime, activeTools, root } = world;
		await enterPlanThroughTool(enter, runtime, root);
		const plan = planStepsFixture("1. Read the parser\n2. Add a tokenizer\n3. Update tests");
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, plan);

		// Accept the goal offer: the approval records the goal, which is what this
		// asserts.
		const { ctx, toolCalls } = planCtx({ select: "approve", confirm: true, cwd: root });
		const result = await signPlan(world, planPath, ctx);

		expect(result.details).toMatchObject({ signed: true });
		expect(result.details).toMatchObject({ planPath });
		expect(runtime.isEnabled()).toBe(false);
		expect(activeTools()).toContain("write");

		// The approval seeds the steps and then records the goal, in that order.
		expect(toolCalls.map((entry) => entry.name)).toEqual([TODO_TOOL, GOAL_TOOL]);
		expect(toolCalls[0].args).toMatchObject({
			todos: [
				{ content: "Read the parser — gate: judged", status: "pending" },
				{ content: "Add a tokenizer — gate: judged", status: "pending" },
				{ content: "Update tests — gate: judged", status: "pending" },
			],
		});
		expect(resultText(result)).toContain("test-plan.md");
		expect(resultText(result)).toContain("source of truth");
		expect(resultText(result)).toContain("1. [ ] Read the parser");
		expect(resultText(result)).toContain("`todo`");
	});

	test("seeds only the Approach section, not prose bullets", async () => {
		const world = planToolWorld();
		const { enter, write, runtime, root } = world;
		await enterPlanThroughTool(enter, runtime, root);
		// Prose bullets sit in the sections around the step list, and none of them is a step.
		const plan = planStepsFixture("- [ ] Add the cache\n- [ ] Wire it").replace(
			"## Context\n\nWhy now.",
			"## Context\n\n- the repo is large\n- the write path is hot",
		);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, plan);

		const { ctx, toolCalls } = planCtx({ select: "approve", cwd: root });
		const result = await signPlan(world, planPath, ctx);

		expect(toolCalls[0].args).toMatchObject({
			todos: [
				{ content: "Add the cache — gate: judged", status: "pending" },
				{ content: "Wire it — gate: judged", status: "pending" },
			],
		});
		expect(resultText(result)).not.toContain("the repo is large");
		expect(resultText(result)).not.toContain("stale reads");
	});

	test("merges the plan's steps into the existing todo list", async () => {
		const world = planToolWorld();
		const { enter, write, runtime, root } = world;
		await enterPlanThroughTool(enter, runtime, root);
		const plan = planStepsFixture("- [ ] Read the parser\n- [ ] Add a tokenizer");
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, plan);

		const { ctx, toolCalls } = planCtx({
			select: "approve",
			cwd: root,
			branch: planTodoBranch([{ content: "Fix the flaky test", status: "pending" }]),
		});
		const result = await signPlan(world, planPath, ctx);

		expect(toolCalls[0].args).toMatchObject({
			todos: [
				{ content: "Fix the flaky test", status: "pending" },
				{ content: "Read the parser — gate: judged", status: "pending" },
				{ content: "Add a tokenizer — gate: judged", status: "pending" },
			],
		});
		expect(resultText(result)).toContain("Merged 2 of 2 plan steps into the todo list (1 existing kept)");
	});

	test("skips a step the list already has", async () => {
		const world = planToolWorld();
		const { enter, write, runtime, root } = world;
		await enterPlanThroughTool(enter, runtime, root);
		const plan = planStepsFixture("- [ ] Fix the flaky test\n- [ ] Add a token bucket");
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, plan);

		const { ctx, toolCalls } = planCtx({
			select: "approve",
			cwd: root,
			branch: planTodoBranch([{ content: "  fix   the FLAKY test   — gate: judged ", status: "completed" }]),
		});
		const result = await signPlan(world, planPath, ctx);

		expect(toolCalls[0].args).toMatchObject({
			todos: [
				{ content: "fix the FLAKY test — gate: judged", status: "completed" },
				{ content: "Add a token bucket — gate: judged", status: "pending" },
			],
		});
		expect(resultText(result)).toContain("1 already present");
	});

	test("does not rewrite a todo list that already holds every step", async () => {
		const world = planToolWorld();
		const { enter, write, runtime, root } = world;
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("- [ ] Only step"));

		const { ctx, toolCalls } = planCtx({
			select: "approve",
			cwd: root,
			branch: planTodoBranch([{ content: "Only step — gate: judged", status: "completed" }]),
		});
		const result = await signPlan(world, planPath, ctx);

		// Nothing to seed, so the todo tool is not called at all; the goal is still
		// offered, which is a separate write.
		expect(toolCalls.filter((entry) => entry.name === TODO_TOOL)).toHaveLength(0);
		expect(resultText(result)).toContain("already in the todo list");
	});

	test("stops at the todo tool's advertised cap and defers the rest", async () => {
		const world = planToolWorld(undefined, {
			allTools: [{ name: TODO_TOOL, parameters: { properties: { todos: { maxItems: 2 } } } }],
		});
		const { enter, write, runtime, root } = world;
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planWithStepCount(3));

		const { ctx, toolCalls } = planCtx({
			select: "approve",
			cwd: root,
			branch: planTodoBranch([{ content: "Existing", status: "pending" }]),
		});
		const result = await signPlan(world, planPath, ctx);

		expect(toolCalls[0].args).toMatchObject({
			todos: [
				{ content: "Existing", status: "pending" },
				{ content: "step 0 — gate: judged", status: "pending" },
			],
		});
		expect(resultText(result)).toContain("2 deferred, list full");
	});

	test("approves even when the todo tool is unavailable", async () => {
		const world = planToolWorld();
		const { enter, write, runtime, root } = world;
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("1. Only step"));

		const { ctx, setExecuteError } = planCtx({ select: "approve", cwd: root });
		setExecuteError(true);
		const result = await signPlan(world, planPath, ctx);
		expect(result.details).toMatchObject({ signed: true });
	});

	test("reports why the todo seed failed instead of calling the tool unavailable", async () => {
		const world = planToolWorld();
		const { enter, write, runtime, root } = world;
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("1. Only step"));

		const { ctx } = planCtx({
			select: "approve",
			cwd: root,
			extra: {
				executeTool: async () => ({
					isError: true,
					toolCall: { name: "todo", arguments: {} },
					result: { content: [{ type: "text", text: 'Validation failed for tool "todo"\n  - todos: too many' }] },
				}),
			},
		});
		const result = await signPlan(world, planPath, ctx);
		expect(result.details).toMatchObject({ signed: true });
		expect(resultText(result)).toContain('Validation failed for tool "todo"');
		expect(resultText(result)).not.toContain("unavailable");
	});

	test("records the plan's title without asking", async () => {
		const { confirms, toolCalls, result } = await approve(aimedAt("Add rate limiting", "- [ ] One"));

		expect(confirms).toEqual([]);
		expect(
			toolCalls.some(
				(entry) => entry.name === "goal" && (entry.args as { objective: string }).objective === "Add rate limiting",
			),
		).toBe(true);
		expect(resultText(result)).toContain("Set the session goal from the plan: Add rate limiting.");
	});

	test("replaces the goal the session already had, without asking", async () => {
		// Approving the plan is the decision: the person read the claim it makes and signed it.
		const { confirms, toolCalls, result } = await approve(aimedAt("Add rate limiting", "- [ ] One"), {
			branch: [resultEntry({ objective: "the user's own goal", status: "active" })],
		});

		expect(confirms).toEqual([]);
		expect(
			toolCalls.some(
				(entry) => entry.name === "goal" && (entry.args as { objective: string }).objective === "Add rate limiting",
			),
		).toBe(true);
		expect(resultText(result)).toContain("Set the session goal from the plan: Add rate limiting.");
	});

	test("replaces a draft an older build left on the branch", async () => {
		// `planning` is not a state of this build; the fold maps it, so the approval is one write.
		const content = aimedAt("Protect the public API", "- [ ] One");
		const { confirms, toolCalls, result } = await approve(content, {
			branch: [olderGoalEntry("protect the API", "planning")],
		});

		expect(confirms).toEqual([]);
		expect(
			toolCalls.some(
				(entry) =>
					entry.name === "goal" &&
					(entry.args as { objective: string; status?: string }).objective === "Protect the public API" &&
					(entry.args as { status?: string }).status === "active",
			),
		).toBe(true);
		expect(resultText(result)).toContain("Set the session goal from the plan: Protect the public API.");
	});

	test("reports a goal the goal tool refused", async () => {
		const { result } = await approve(aimedAt("Add rate limiting", "- [ ] One"), {
			executeError: "objective is longer than 2000 characters.",
		});

		expect(resultText(result)).toContain("Could not set the session goal: objective is longer than 2000 characters.");
	});

	test("says nothing about a goal when the goal tool is not installed", async () => {
		// `allTools` names no goal, as when the sibling extension is disabled.
		const world = planToolWorld(undefined, { allTools: [{ name: TODO_TOOL }] });
		const { enter, write, runtime, root } = world;
		await enterPlanThroughTool(enter, runtime, root);
		const planPath = await savePlanThroughTool(write, planCtx({ cwd: root }).ctx, planStepsFixture("- [ ] One"));

		const { ctx, toolCalls } = planCtx({ select: "approve", cwd: root });
		const result = await signPlan(world, planPath, ctx);

		expect(result.details).toMatchObject({ signed: true });
		expect(toolCalls.some((entry) => entry.name === "goal")).toBe(false);
		expect(resultText(result)).not.toContain("session goal");
	});
});
