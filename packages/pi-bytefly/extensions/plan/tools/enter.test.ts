/**
 * The `enter` and `exit` actions: the mode's two doors.
 *
 * Both are the plan tool's own vocabulary, and both change the session rather than a plan file — a
 * `exit` restores write access and touches neither a todo list nor the goal. The cases moved out of
 * `tools.test.ts` when that suite was split one tool per file (#1241).
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import { fakeTheme } from "../../../../../test/helpers/fakes.ts";
import { callTool } from "../../../../../test/helpers/tools.ts";
import { planCtx } from "../../../../../test/helpers/fixtures/plan.ts";
import {
	PLAN_CONSENT,
	PLAN_CONSENT_SHORT,
	PLAN_ENTER_ONCE,
	PLAN_ENTER_SESSION,
} from "@gavin-hu/pi-bytefly/lib/host/mode-entry.ts";
import { remoteCtx } from "../../../../../test/helpers/remote-ui.ts";
import { planAgentScope, planToolWorld, enterPlanThroughTool } from "../../../../../test/helpers/plan-tool.ts";

/** The agent-dir scope is registered by the helper, so this suite holds one home for its plans. */
planAgentScope("pi-plan-enter-agent-");

/** State the model's entry door, the way a person would: one leaf in the project document. */
function writeEnterMode(root: string, enter: "auto" | "manual"): void {
	mkdirSync(join(root, CONFIG_DIR_NAME), { recursive: true });
	writeFileSync(join(root, CONFIG_DIR_NAME, "bytefly.json"), JSON.stringify({ plan: { enter } }));
}

/** Record the questions this context is asked, before a case calls the door. */
function recordQuestions(ctx: ReturnType<typeof planCtx>["ctx"]): string[] {
	const titles: string[] = [];
	const select = ctx.ui.select.bind(ctx.ui);
	ctx.ui.select = async (title: string, options: string[]) => {
		titles.push(title);
		return select(title, options);
	};
	return titles;
}

describe("plan enter and its exit", () => {
	test("enables plan mode, keeps the plan tool, and names the folded calls", async () => {
		const { enter, plan, runtime, activeTools, root } = planToolWorld();
		const { ctx } = planCtx({ select: PLAN_ENTER_ONCE, cwd: root });
		const questions = recordQuestions(ctx);
		const result = await callTool(enter, {}, ctx);

		expect(result.details).toEqual({ action: "enter", entered: true });
		expect(runtime.isEnabled()).toBe(true);
		expect(activeTools()).not.toContain("write");
		expect(activeTools()).toContain(plan.name);
		expect(result.content[0].text).toContain("`plan` action `write`");
		// The guarantee the person read is the question, so it is the select's title at a terminal.
		expect(questions).toEqual([PLAN_CONSENT]);
	});

	test("`Allow once` enters without granting the session, so the next entry asks again", async () => {
		const { enter, runtime, root } = planToolWorld();
		const first = planCtx({ select: PLAN_ENTER_ONCE, cwd: root });
		await callTool(enter, {}, first.ctx);
		expect(runtime.isEnabled()).toBe(true);
		expect(runtime.enterAllowed()).toBe(false);

		// A second entry in the same session: the question is put again, and a dismissal stays off.
		runtime.disable(first.ctx);
		const second = planCtx({ select: undefined, cwd: root });
		const result = await callTool(enter, {}, second.ctx);

		expect(result.details).toEqual({ action: "enter", entered: false });
		expect(second.selects).toEqual([[PLAN_ENTER_ONCE, PLAN_ENTER_SESSION]]);
		expect(runtime.isEnabled()).toBe(false);
	});

	test("`Allow for this session` enters, and the rest of the session records no dialog", async () => {
		const { enter, runtime, root } = planToolWorld();
		const first = planCtx({ select: PLAN_ENTER_SESSION, cwd: root });
		await callTool(enter, {}, first.ctx);
		expect(runtime.isEnabled()).toBe(true);
		expect(runtime.enterAllowed()).toBe(true);

		// One dialog so far. Leave the mode, then enter again with a context that would refuse it.
		runtime.disable(first.ctx);
		const second = planCtx({ select: undefined, cwd: root });
		const result = await callTool(enter, {}, second.ctx);

		expect(result.details).toEqual({ action: "enter", entered: true });
		expect(second.selects).toEqual([]);
		expect(second.confirms).toEqual([]);
	});

	test("stays in normal mode when the question is dismissed", async () => {
		const { enter, runtime, root } = planToolWorld();
		const { ctx } = planCtx({ select: undefined, cwd: root });
		const result = await callTool(enter, {}, ctx);

		expect(result.details).toEqual({ action: "enter", entered: false });
		expect(result.isError).toBeUndefined();
		expect(runtime.isEnabled()).toBe(false);
	});

	test("reports an already-enabled mode without claiming a change", async () => {
		const { enter, runtime, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);

		const { ctx } = planCtx({ cwd: root });
		const result = await callTool(enter, {}, ctx);
		expect(result.details).toEqual({ action: "enter", entered: true, already: true });

		const text = enter.renderResult(result, { expanded: false }, fakeTheme).render(80).join("\n");
		expect(text).toContain("Already in plan mode");
		expect(text).not.toContain("Plan mode enabled");
	});

	test("under `auto`, enters with no UI and records no dialog at all", async () => {
		const { enter, runtime, activeTools, root } = planToolWorld();
		writeEnterMode(root, "auto");
		const { ctx, confirms, selects } = planCtx({ hasUI: false, cwd: root });
		const result = await callTool(enter, {}, ctx);

		// Not "did not throw": the dialog counts are the claim, and the mode is really on.
		expect(confirms).toEqual([]);
		expect(selects).toEqual([]);
		expect(result.details).toEqual({ action: "enter", entered: true });
		expect(runtime.isEnabled()).toBe(true);
		expect(activeTools()).not.toContain("write");
	});

	test("under `auto`, a UI that would have refused is never asked", async () => {
		const { enter, runtime, root } = planToolWorld();
		writeEnterMode(root, "auto");
		// A dismissal would keep the mode off, so entering proves nothing was asked.
		const { ctx, confirms, selects } = planCtx({ select: undefined, cwd: root });
		const result = await callTool(enter, {}, ctx);

		expect(confirms).toEqual([]);
		expect(selects).toEqual([]);
		expect(result.details).toEqual({ action: "enter", entered: true });
		expect(runtime.isEnabled()).toBe(true);
	});

	/**
	 * The refusal is `manual`'s alone: `auto` and a session grant are ruled out above it, and each has its
	 * own case in this file. So the sentence matters as much as the flag — it is what the model acts on
	 * (ask the user) — and a body that read only the flag would stay green while the instruction went
	 * missing. The name says which value refuses, so a change that widens it breaks a case whose name is
	 * the claim.
	 */
	test("under `manual`, refuses a no-UI enter and tells the model to ask the user", async () => {
		const { enter, runtime, root } = planToolWorld();
		const { ctx } = planCtx({ hasUI: false, cwd: root });
		const result = await callTool(enter, {}, ctx);

		expect(result.isError).toBe(true);
		expect(result.details.unavailable).toBe(true);
		// The precondition that makes `manual` the reason it was refused, rather than a missing grant.
		expect(runtime.enterAllowed()).toBe(false);
		// The instruction the model is handed, which the flag alone cannot hold.
		expect(result.content[0].text).toContain("Ask the user whether they want a plan");
		expect(runtime.isEnabled()).toBe(false);
	});

	test("plan exit restores write access without touching todos or goals, reporting it once", async () => {
		const { enter, exit, runtime, activeTools, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);

		const { ctx, notices, toolCalls } = planCtx({ cwd: root });
		const result = await callTool(exit, {}, ctx);
		expect(result.details.exited).toBe(true);
		expect(runtime.isEnabled()).toBe(false);
		expect(activeTools()).toContain("write");
		expect(toolCalls).toEqual([]);
		expect(notices).toEqual([]);
		expect(result.content[0].text).toContain("write access is restored");
	});

	test("remote entry names the mode, its exit, and asks in the short form", async () => {
		const { enter, runtime, root } = planToolWorld();
		const { ctx, notices, selects } = remoteCtx({ cwd: root, select: PLAN_ENTER_ONCE });
		const questions = recordQuestions(ctx);
		await callTool(enter, {}, ctx);
		expect(runtime.isEnabled()).toBe(true);
		expect(notices.some((notice) => notice.message.includes("write access is off"))).toBe(true);
		// A phone gets the short consent: the read-only summary would fill a bubble alone.
		expect(questions).toEqual([PLAN_CONSENT_SHORT]);
		expect(selects).toEqual([[PLAN_ENTER_ONCE, PLAN_ENTER_SESSION]]);
	});

	test("refuses outside plan mode", async () => {
		const { exit } = planToolWorld();
		const { ctx } = planCtx();
		const result = await callTool(exit, {}, ctx);
		expect(result.isError).toBe(true);
		expect(result.details.refused).toBe("exit");
		expect(result.content[0].text).toContain("nothing to exit");
	});
});
