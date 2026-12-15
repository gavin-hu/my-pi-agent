/**
 * What the approval question says, and the facts `present` hands it.
 *
 * The screen draws the sentence and drops a clause the approval will not carry
 * out; `present` owns the two facts behind it — the steps the approval seeds and
 * whether the session goal is set — so the seam is driven through the real tool.
 * A blank plan is refused there too, before any surface can offer `a` for it.
 */

import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GOAL_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { useEnv } from "../../../../test/helpers/env.ts";
import { fakeTheme } from "../../../../test/helpers/fakes.ts";
import { resultEntry, todoEntry } from "../../../../test/helpers/fixtures/goal.ts";
import {
	makePlanPi,
	planCtx,
	planAct as act,
	planEnter as enter,
	planExec,
} from "../../../../test/helpers/fixtures/plan.ts";
import { planReview, REVIEW_TUI, renderReview } from "../../../../test/helpers/plan-view.ts";
import { LEDGER_SCHEMA, renderLedger } from "./ledger.ts";
import { approvalFacts } from "./review/approval.ts";
import { createPlanRuntime, PLAN_TOOL } from "./runtime.ts";
import { createPlanPolicy } from "./policy.ts";
import { registerTools } from "./tools.ts";
import type { PlanViewOptions } from "./render/tui.ts";
import type { ApprovalEffects } from "./types.ts";

/** One agent directory for this file: plans land outside the project now. */
const AGENT = mkdtempSync(join(tmpdir(), "pi-plan-answer-agent-"));
let scoped: { restore: () => void } | undefined;
let root = "";
beforeEach(() => {
	scoped = useEnv({ PI_CODING_AGENT_DIR: AGENT });
	root = mkdtempSync(join(tmpdir(), "pi-plan-answer-"));
});
afterEach(() => {
	scoped?.restore();
	scoped = undefined;
	rmSync(root, { recursive: true, force: true });
});
afterAll(() => {
	rmSync(AGENT, { recursive: true, force: true });
});

/** A plan tool registered the way the extension registers it. */
function harness() {
	const fake = makePlanPi({
		active: ["read", "bash", "write", "edit", PLAN_TOOL, "todo"],
		// A normal install has `goal` registered by its sibling extension; the
		// approval probes for it before recording the session goal.
		allTools: [{ name: GOAL_TOOL }],
		exec: planExec(root),
	});
	const runtime = createPlanRuntime(fake.pi, createPlanPolicy(fake.pi));
	registerTools(fake.pi, runtime);
	return { ...fake, runtime, plan: fake.tools.get(PLAN_TOOL) };
}

/** A schema-2 plan body whose `## Steps` holds `content`. */
/**
 * A schema-2 plan file whose `## Steps` holds `content`.
 *
 * It carries a ledger because a plan that has not been saved yet still has to read as schema 2: the
 * step count a review draws comes from the schema's heading, and only the ledger says which.
 */
function planBody(content: string): string {
	const gated = content
		.split("\n")
		.map((line) =>
			/^\s*(?:[-*+]|\d+[.)])\s+/.test(line) && !line.includes("— gate:") ? `${line} — gate: judged` : line,
		)
		.join("\n");
	const body = [
		"## Goal",
		"The change lands.",
		"",
		"## Context",
		"Why now.",
		"",
		"— files: ~ `extensions/plan/tools/present.ts`",
		"",
		"## Contracts",
		"",
		"— none: no interface moves in this plan",
		"",
		"",
		"- Not renaming anything",
		"",
		"## Changes",
		"",
		"### API",
		"— list: the change is a list of edits",
		"",
		"",
		"- the response shape is unchanged",
		"",
		"## Risks",
		"",
		"- Nothing moves that the suite does not read — guard: the suite reads every moved line",
		"",
		"## Verification",
		"",
		"— keeps: it passes → it still passes",
		"",
		"- [ ] The suites pass — run: `bun test`",
		"",
		"## Steps",
		gated,
		"",
		"## Files",
		"",
		"- ~ `extensions/plan/tools/present.ts`",
	].join("\n");
	return `${body}\n\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 1, sections: {}, deviations: [] })}`;
}

/** Save a plan through the real tool and return its path. */
async function savePlan(plan: unknown, content: string): Promise<string> {
	const result = await act(plan, "write", { title: "Test plan", body: content }, planCtx({ cwd: root }).ctx);
	expect(result.isError).toBeUndefined();
	return (result.details as { path: string }).path;
}

/**
 * The approval facts `review.ts` handed the screen.
 *
 * The screen keeps what its constructor was given, and its options are private:
 * the factory's one product is that screen, so reading the field back is the only
 * way to see what `present` said to it.
 */
function handedApproval(factory: unknown): ApprovalEffects | undefined {
	const build = factory as (tui: unknown, theme: unknown, keys: unknown, done: unknown) => unknown;
	const component = build(REVIEW_TUI, fakeTheme, {}, () => {}) as unknown as { options: PlanViewOptions };
	return component.options.model.approval;
}

/** The footer line a review draws with a pending `y/N` question. */
function questionLine(content: string, approval?: ApprovalEffects, width = 80): string {
	const { component } = planReview(content, approval === undefined ? {} : { approval });
	component.handleInput("a");
	return renderReview(component, width).at(-2) ?? "";
}

describe("the approval question", () => {
	test("names the steps it seeds and the goal it sets, in the sentence the page draws too", () => {
		const line = questionLine(planBody("- [ ] one\n- [ ] two\n- [ ] three"));
		// The facts are `approvalFacts`' — one function, two renderings — so the assertion is the same
		// string the page's dialog is built from, not a second copy of its words.
		expect(line).toContain(`Approve & run the plan? y/N \u2014 ${approvalFacts({ steps: 3, setsGoal: true })}`);
	});

	test("says one step, not one steps", () => {
		const line = questionLine(planBody("- [ ] one"));
		expect(line).toContain("1 step to todo");
	});

	test("drops the goal clause when the goal is already final", () => {
		expect(questionLine(planBody("- [ ] one\n- [ ] two"), { steps: 2, setsGoal: false })).toContain(
			"plan mode off \u00b7 2 steps to todo",
		);
		expect(questionLine(planBody("- [ ] one\n- [ ] two"), { steps: 2, setsGoal: false })).not.toContain("goal");
	});

	test("drops the step clause for a plan with no steps, and keeps the mode change alone", () => {
		expect(questionLine("# Plan\n\nNo steps yet.", { steps: 0, setsGoal: true })).toContain(
			"plan mode off \u00b7 goal set",
		);
		const bare = questionLine("# Plan\n\nNo steps yet.", { steps: 0, setsGoal: false });
		expect(bare).toContain("plan mode off");
		expect(bare).not.toContain("todo");
		expect(bare).not.toContain("goal");
	});

	test("keeps its answer when the footer is narrow", () => {
		const approval = { steps: 3, setsGoal: true };
		for (const width of [80, 60, 40]) {
			expect(questionLine(planBody("- [ ] one\n- [ ] two\n- [ ] three"), approval, width)).toContain("y/N");
		}
	});
});

describe("the facts present hands the screen", () => {
	test("counts the plan's steps and promises the goal", async () => {
		const { plan, runtime } = harness();
		await enter(plan, runtime, root);
		const path = await savePlan(plan, planBody("- [ ] one\n- [ ] two"));

		const { ctx, customCalls } = planCtx({ mode: "tui", custom: { action: "keep" }, cwd: root });
		await act(plan, "present", { file: path }, ctx);

		expect(handedApproval(customCalls[0])).toEqual({ steps: 2, setsGoal: true });
	});

	test("names the steps the approval adds, not the plan's own count", async () => {
		// The list already holds both steps, so an approval adds nothing: the question must
		// drop the clause rather than promise a merge the run will not make.
		const { plan, runtime } = harness();
		await enter(plan, runtime, root);
		const path = await savePlan(plan, planBody("- [ ] one\n- [ ] two"));

		const { ctx, customCalls } = planCtx({
			mode: "tui",
			custom: { action: "keep" },
			cwd: root,
			branch: [
				todoEntry([
					{ content: "one — gate: judged", status: "pending" },
					{ content: "two — gate: judged", status: "pending" },
				]),
			],
		});
		await act(plan, "present", { file: path }, ctx);

		expect(handedApproval(customCalls[0])).toEqual({ steps: 0, setsGoal: true });
	});

	test("names the goal in the approval whatever the branch already holds", async () => {
		const { plan, runtime } = harness();
		await enter(plan, runtime, root);
		const path = await savePlan(plan, planBody("- [ ] one"));

		const { ctx, customCalls } = planCtx({
			mode: "tui",
			custom: { action: "keep" },
			cwd: root,
			branch: [resultEntry({ objective: "the user's own goal", status: "active" })],
		});
		const result = await act(plan, "present", { file: path }, ctx);

		// Approving the plan sets the goal, so the clause is offered whatever the branch holds.
		expect(handedApproval(customCalls[0])).toEqual({ steps: 1, setsGoal: true });
		expect(result.details.answer).toBe("kept");
	});

	test("refuses a blank plan before any screen opens", async () => {
		const { plan, runtime } = harness();
		await enter(plan, runtime, root);
		const path = await savePlan(plan, planBody("- [ ] one"));
		// A hand-edited or truncated file: `write` refuses empty content, so this is
		// the only way a blank plan reaches the review.
		writeFileSync(path, "");

		const { ctx, customCalls } = planCtx({ mode: "tui", custom: { action: "approve" }, cwd: root });
		const result = await act(plan, "present", { file: path }, ctx);

		expect(result.isError).toBe(true);
		expect(result.details.refused).toBe("present");
		expect(result.content[0].text).toContain("is empty");
		expect(result.content[0].text).toContain("`exit`");
		expect(customCalls).toEqual([]);
		expect(runtime.isEnabled()).toBe(true);
	});
});
