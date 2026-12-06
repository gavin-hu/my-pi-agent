/**
 * The `enter` and `cancel` actions: the mode's two doors.
 *
 * Both are the plan tool's own vocabulary, and both change the session rather than a plan file — a
 * `cancel` restores write access and touches neither a todo list nor the goal. The cases moved out of
 * `tools.test.ts` when that suite was split one tool per file (#1241).
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";
import { fakeTheme } from "../../../test/helpers/fakes.ts";
import { callTool } from "../../../test/helpers/tools.ts";
import { planCtx } from "../../../test/helpers/fixtures/plan.ts";
import { PLAN_CONSENT_SHORT } from "../../../lib/kernel/host/mode-entry.ts";
import { remoteCtx } from "../../../test/helpers/remote-ui.ts";
import { planAgentScope, planToolWorld, enterPlanThroughTool } from "../../../test/helpers/plan-tool.ts";

/** The agent-dir scope is registered by the helper, so this suite holds one home for its plans. */
planAgentScope("pi-plan-enter-agent-");

/** State the model's entry door, the way a person would: one leaf in the project document. */
function writeEnterMode(root: string, enter: "auto" | "manual"): void {
	mkdirSync(join(root, CONFIG_DIR_NAME), { recursive: true });
	writeFileSync(join(root, CONFIG_DIR_NAME, "bytefly.json"), JSON.stringify({ plan: { enter } }));
}

describe("plan enter and its cancel", () => {
	test("enables plan mode, keeps the plan tool, and names the folded calls", async () => {
		const { enter, plan, runtime, activeTools, root } = planToolWorld();
		const { ctx } = planCtx({ confirm: true, cwd: root });
		const result = await callTool(enter, {}, ctx);

		expect(result.details).toEqual({ action: "enter", entered: true });
		expect(runtime.isEnabled()).toBe(true);
		expect(activeTools()).not.toContain("write");
		expect(activeTools()).toContain(plan.name);
		expect(result.content[0].text).toContain("`plan` action `write`");
	});

	test("stays in normal mode when the user declines", async () => {
		const { enter, runtime, root } = planToolWorld();
		const { ctx } = planCtx({ confirm: false, cwd: root });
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
		// A `false` answer would keep the mode off, so entering proves nothing was asked.
		const { ctx, confirms } = planCtx({ confirm: false, cwd: root });
		const result = await callTool(enter, {}, ctx);

		expect(confirms).toEqual([]);
		expect(result.details).toEqual({ action: "enter", entered: true });
		expect(runtime.isEnabled()).toBe(true);
	});

	test("reports an error without a UI", async () => {
		const { enter, runtime, root } = planToolWorld();
		const { ctx } = planCtx({ hasUI: false, cwd: root });
		const result = await callTool(enter, {}, ctx);

		expect(result.isError).toBe(true);
		expect(result.details.unavailable).toBe(true);
		expect(runtime.isEnabled()).toBe(false);
	});

	test("plan cancel restores write access without touching todos or goals, reporting it once", async () => {
		const { enter, cancel, runtime, activeTools, root } = planToolWorld();
		await enterPlanThroughTool(enter, runtime, root);

		const { ctx, notices, toolCalls } = planCtx({ cwd: root });
		const result = await callTool(cancel, {}, ctx);
		expect(result.details.cancelled).toBe(true);
		expect(runtime.isEnabled()).toBe(false);
		expect(activeTools()).toContain("write");
		expect(toolCalls).toEqual([]);
		expect(notices).toEqual([]);
		expect(result.content[0].text).toContain("write access is restored");
	});

	test("remote entry names the mode and its exit", async () => {
		const { enter, runtime, root } = planToolWorld();
		const { ctx, notices, confirms } = remoteCtx({ cwd: root, confirm: true });
		await callTool(enter, {}, ctx);
		expect(runtime.isEnabled()).toBe(true);
		expect(notices.some((notice) => notice.message.includes("write access is off"))).toBe(true);
		// A phone gets the short consent: the read-only summary would fill a bubble alone.
		expect(confirms).toEqual([{ title: "Enter plan mode?", message: PLAN_CONSENT_SHORT }]);
	});

	test("refuses outside plan mode", async () => {
		const { cancel } = planToolWorld();
		const { ctx } = planCtx();
		const result = await callTool(cancel, {}, ctx);
		expect(result.isError).toBe(true);
		expect(result.details.refused).toBe("cancel");
		expect(result.content[0].text).toContain("nothing to cancel");
	});
});
