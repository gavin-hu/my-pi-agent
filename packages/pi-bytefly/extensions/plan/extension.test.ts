/**
 * The plan extension's Pi integration: registration and disablement, the toggle and
 * leave requests from other extensions, session restore and shutdown, injected context,
 * and the command. The per-call tool gate has its own suite, `gate.test.ts`.
 *
 * Every hook is driven through the shared fake runtime and context doubles, so
 * the suite proves the wiring rather than the runtime's own state machine.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { readFileSync, rmSync } from "node:fs";
import planMode, { PLAN_MODE_MARKER } from "./index.ts";
import { PLAN_TOOL } from "./runtime.ts";
import { composeSchemaTwo } from "./plan-compose.ts";
import { createPlanStore } from "./plans.ts";
import { ENV_DISABLED_EXTENSIONS } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { requestPlanToggle } from "@gavin-hu/pi-bytefly/lib/host/mode-entry.ts";
import { TODO_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { otherMessage } from "../../../../test/helpers/entries.ts";
import { tempDir, useEnv, withEnv } from "../../../../test/helpers/env.ts";
import { emitCollect as emit } from "../../../../test/helpers/fakes.ts";
import { olderGoalEntry, resultEntry } from "../../../../test/helpers/fixtures/goal.ts";
import {
	enabledPlanPi as enabledPi,
	fixedPlanDate,
	planCtx,
	makePlanPi,
	planDeferred,
	planExec,
	planModeMessage,
	planRepoPi,
	stateEntry,
} from "../../../../test/helpers/fixtures/plan.ts";

describe("plan-mode registration", () => {
	test("registers nothing when disabled through PI_DISABLED_EXTENSIONS", async () => {
		await withEnv({ [ENV_DISABLED_EXTENSIONS]: "plan" }, () => {
			const { pi, tools, commands, shortcuts, flags, handlers } = makePlanPi();
			planMode(pi);
			expect(tools.size).toBe(0);
			expect(commands.size).toBe(0);
			expect(shortcuts.size).toBe(0);
			expect(flags.size).toBe(0);
			expect(handlers.size).toBe(0);
		});
	});

	test("registers the tools, the command, and the flag", () => {
		const { pi, tools, commands, shortcuts, flags } = makePlanPi();
		planMode(pi);

		expect(tools.has(PLAN_TOOL)).toBe(true);
		expect(tools.size).toBe(1);
		expect(commands.has("plan")).toBe(true);
		expect(shortcuts.size).toBe(0);
		expect(flags.has("plan")).toBe(true);
	});
});

describe("plan-mode requests", () => {
	async function listening() {
		const fakePi = makePlanPi({ active: ["read", "bash", "write", "todo", PLAN_TOOL] });
		planMode(fakePi.pi);
		const start = planCtx({ branch: [] });
		await emit(fakePi.pi, "session_start", { reason: "startup" }, start.ctx);
		return fakePi;
	}

	test("toggles for a caller, answering with each state", async () => {
		const fakePi = await listening();
		const caller = planCtx({ mode: "rpc", hasUI: true });

		expect(await requestPlanToggle(fakePi.pi, caller.ctx)).toBe(true);
		expect(fakePi.activeTools()).not.toContain("write");
		expect(caller.notifications.at(-1)).toContain("Plan mode enabled");

		expect(await requestPlanToggle(fakePi.pi, caller.ctx)).toBe(false);
		expect(fakePi.activeTools()).toContain("write");
		expect(caller.notifications.at(-1)).toContain("Plan mode disabled");
	});

	test("reports no answer to a toggle when the plan extension is not loaded", async () => {
		const bare = makePlanPi();
		expect(await requestPlanToggle(bare.pi, planCtx().ctx)).toBeUndefined();
	});

	test("stops answering toggle requests after shutdown", async () => {
		const fakePi = await listening();
		await emit(fakePi.pi, "session_shutdown", {}, planCtx().ctx);

		expect(await requestPlanToggle(fakePi.pi, planCtx().ctx)).toBeUndefined();
	});
});

describe("plan-mode session lifecycle", () => {
	test("restores enabled state and applies gating on session start", async () => {
		const { fakePi, statusCalls } = await enabledPi();

		expect(fakePi.activeTools()).not.toContain("write");
		expect(fakePi.activeTools()).toContain(PLAN_TOOL);
		expect(statusCalls.at(-1)).toEqual({ key: "plan-mode", text: `${GLYPHS.plan} plan` });
	});

	test("starts in plan mode with the --plan flag", async () => {
		const fakePi = makePlanPi({ planFlag: true, active: ["read", "bash", "write", "edit", PLAN_TOOL] });
		planMode(fakePi.pi);
		await emit(fakePi.pi, "session_start", { reason: "startup" }, planCtx().ctx);

		expect(fakePi.activeTools()).not.toContain("edit");
		expect(fakePi.activeTools()).toContain(PLAN_TOOL);
	});

	test("clears the status on shutdown", async () => {
		const fakePi = makePlanPi();
		planMode(fakePi.pi);
		const { ctx, statusCalls } = planCtx();

		await emit(fakePi.pi, "session_shutdown", {}, ctx);

		expect(statusCalls.at(-1)).toEqual({ key: "plan-mode", text: undefined });
	});
});

describe("plan-mode context injection", () => {
	test("injects the marker before the agent starts while enabled", async () => {
		const { fakePi, ctx } = await enabledPi();
		const [result] = await emit(fakePi.pi, "before_agent_start", {}, ctx);

		expect(result.message.customType).toBe("plan-mode-context");
		expect(result.message.content).toContain(PLAN_MODE_MARKER);
		expect(result.message.content).toContain("action `write`");
		expect(result.message.display).toBe(false);
	});

	test("restates an active session goal while planning", async () => {
		const fakePi = makePlanPi({ active: ["read", "bash", PLAN_TOOL] });
		planMode(fakePi.pi);
		const { ctx } = planCtx({
			branch: [stateEntry(true), resultEntry({ objective: "Add rate limiting", status: "active" })],
		});
		await emit(fakePi.pi, "session_start", { reason: "startup" }, ctx);

		const [result] = await emit(fakePi.pi, "before_agent_start", {}, ctx);

		expect(result.message.content).toContain("- Current session goal: Add rate limiting");
	});

	test("restates a goal an older build recorded as a draft", async () => {
		// `planning` is not a state of this build; the fold reads it as active, and plan restates it.
		const fakePi = makePlanPi({ active: ["read", "bash", PLAN_TOOL] });
		planMode(fakePi.pi);
		const { ctx } = planCtx({
			branch: [stateEntry(true), olderGoalEntry("Add rate limiting", "planning")],
		});
		await emit(fakePi.pi, "session_start", { reason: "startup" }, ctx);

		const [result] = await emit(fakePi.pi, "before_agent_start", {}, ctx);

		expect(result.message.content).toContain("- Current session goal: Add rate limiting");
	});

	test("does not restate a finished goal", async () => {
		const fakePi = makePlanPi({ active: ["read", "bash", PLAN_TOOL] });
		planMode(fakePi.pi);
		const { ctx } = planCtx({
			branch: [stateEntry(true), olderGoalEntry("done already", "achieved")],
		});
		await emit(fakePi.pi, "session_start", { reason: "startup" }, ctx);

		const [result] = await emit(fakePi.pi, "before_agent_start", {}, ctx);

		expect(result.message.content).not.toContain("Current session goal");
	});

	test("does not inject when disabled", async () => {
		const fakePi = makePlanPi();
		planMode(fakePi.pi);
		const { ctx } = planCtx();

		const [result] = await emit(fakePi.pi, "before_agent_start", {}, ctx);

		expect(result).toBeUndefined();
	});

	test("filters stale plan-mode context when disabled", async () => {
		const fakePi = makePlanPi();
		planMode(fakePi.pi);
		const { ctx } = planCtx();

		const [result] = await emit(fakePi.pi, "context", { messages: [planModeMessage(), otherMessage()] }, ctx);

		expect(result.messages).toEqual([otherMessage()]);
	});

	test("keeps messages while enabled", async () => {
		const { fakePi, ctx } = await enabledPi();
		const [result] = await emit(fakePi.pi, "context", { messages: [planModeMessage()] }, ctx);
		expect(result).toBeUndefined();
	});

	test("keeps only the newest injection while enabled", async () => {
		const { fakePi, ctx } = await enabledPi();
		const newest = planModeMessage();

		const [result] = await emit(fakePi.pi, "context", { messages: [planModeMessage(), otherMessage(), newest] }, ctx);

		expect(result.messages).toEqual([otherMessage(), newest]);
	});

	test("keeps a real user message that quotes the marker", async () => {
		const fakePi = makePlanPi();
		planMode(fakePi.pi);
		const { ctx } = planCtx();
		const quoted = { role: "user", content: "why does [PLAN MODE ACTIVE] show up?" };

		const [result] = await emit(fakePi.pi, "context", { messages: [planModeMessage(), quoted] }, ctx);

		expect(result.messages).toEqual([quoted]);
	});
});

describe("/plan command", () => {
	test("toggles plan mode on and off", async () => {
		const fakePi = makePlanPi({ active: ["read", "bash", "write", "edit", PLAN_TOOL] });
		planMode(fakePi.pi);
		const { ctx, notifications } = planCtx();

		await fakePi.commands.get("plan").handler("", ctx);
		expect(fakePi.activeTools()).not.toContain("write");
		expect(notifications.at(-1)).toContain("Plan mode enabled");

		await fakePi.commands.get("plan").handler("", ctx);
		expect(fakePi.activeTools()).toContain("write");
		expect(notifications.at(-1)).toContain("Plan mode disabled");
	});

	test("/plan <prompt> enters plan mode and sends the prompt", async () => {
		const fakePi = makePlanPi({ active: ["read", "bash", "write", "edit", PLAN_TOOL] });
		planMode(fakePi.pi);
		const { ctx, notifications } = planCtx();

		await fakePi.commands.get("plan").handler("  add a login page  ", ctx);

		expect(fakePi.activeTools()).not.toContain("write");
		expect(fakePi.activeTools()).toContain(PLAN_TOOL);
		expect(notifications.at(-1)).toContain("Plan mode enabled");
		expect(fakePi.sentMessages).toEqual([{ content: "add a login page", options: undefined }]);
	});

	test("/plan <prompt> while already planning only sends the prompt", async () => {
		const fakePi = makePlanPi({ active: ["read", "bash", "write", "edit", PLAN_TOOL] });
		planMode(fakePi.pi);
		const { ctx, notifications } = planCtx();

		await fakePi.commands.get("plan").handler("", ctx);
		const noticesAfterToggle = notifications.length;
		await fakePi.commands.get("plan").handler("refactor auth", ctx);

		expect(fakePi.activeTools()).not.toContain("write");
		expect(notifications).toHaveLength(noticesAfterToggle);
		expect(fakePi.sentMessages).toEqual([{ content: "refactor auth", options: undefined }]);
	});
});

describe("the step tick follows the list", () => {
	const AGENT = tempDir("pi-plan-tick-agent-");
	afterAll(() => {
		rmSync(AGENT, { recursive: true, force: true });
	});

	const PLAN_BODY = [
		"# Tick a step",
		"## Goal",
		"The plan's steps show which are done.",
		"## Context",
		"Steps are read from the todo list and nowhere else.",
		"— files: ~ `extensions/plan/plans.ts`",
		"## Contracts",
		"",
		"— none: no interface moves in this plan",
		"",
		"",
		"- Not touching the claims",
		"## Changes",
		"### `plans.ts`",
		"— list: one seam, and a third caller",
		"- One body-write seam, a third caller",
		"## Risks",
		"- A tick could move a digest; it does not — guard: the approval digest stays identical",
		"## Verification",
		"— keeps: a tick leaves it identical → it still does",
		"",
		"- [ ] A tick leaves the approval byte-identical — run: `bun test extensions/plan/extension.test.ts`",
		"## Steps",
		"",
		"- Fold the writers — gate: judged",
		"- Land the tick — gate: judged",
		"## Files",
		"- ~ `extensions/plan/plans.ts`",
		"",
	].join("\n");

	/** The branch a session holds after one `todo` write completed step 1 of `path`. */
	function todoBranch(path: string): unknown[] {
		return [
			{
				type: "message",
				message: {
					role: "toolResult",
					toolName: TODO_TOOL,
					details: {
						todos: [
							{
								content: "Fold the writers — gate: judged",
								status: "completed",
								planStep: { path, step: 1 },
							},
						],
					},
				},
			},
		];
	}

	/** A composed plan in a temporary store, signed or not, and the tree the session works in. */
	async function plan(approve: boolean) {
		const root = tempDir("pi-plan-tick-root-");
		const scoped = useEnv({ PI_CODING_AGENT_DIR: AGENT });
		try {
			const store = createPlanStore(planRepoPi(root), { now: () => fixedPlanDate(), deferred: planDeferred() });
			const composed = composeSchemaTwo({ content: PLAN_BODY });
			if (!composed.ok) throw new Error(composed.message);
			const file = await store.write(root, { title: "Tick a step", content: composed.text });
			if (approve) await store.setApproval(root, file.path, "2026-12-06T03:00:00.000Z");
			return { root, file, scoped };
		} catch (error) {
			scoped.restore();
			throw error;
		}
	}

	test("an approved plan's completed row ticks that step", async () => {
		const { root, file, scoped } = await plan(true);
		try {
			const fakePi = makePlanPi({ active: ["read", "todo", PLAN_TOOL], exec: planExec(root) });
			planMode(fakePi.pi);
			const { ctx } = planCtx({ branch: todoBranch(file.path), cwd: root });

			await emit(
				fakePi.pi,
				"tool_execution_end",
				{ toolName: TODO_TOOL, isError: false, result: { details: {} } },
				ctx,
			);

			const text = readFileSync(file.path, "utf-8");
			expect(text).toContain("- [x] Fold the writers");
			expect(text).toContain("- Land the tick");
		} finally {
			scoped.restore();
		}
	});

	test("an unsigned plan is left alone, and so is a failed call", async () => {
		const { root, file, scoped } = await plan(false);
		try {
			const fakePi = makePlanPi({ active: ["read", "todo", PLAN_TOOL], exec: planExec(root) });
			planMode(fakePi.pi);
			const { ctx } = planCtx({ branch: todoBranch(file.path), cwd: root });

			await emit(fakePi.pi, "tool_execution_end", { toolName: TODO_TOOL, isError: true, result: {} }, ctx);
			await emit(fakePi.pi, "tool_execution_end", { toolName: TODO_TOOL, isError: false, result: {} }, ctx);

			expect(readFileSync(file.path, "utf-8")).not.toContain("- [x]");
		} finally {
			scoped.restore();
		}
	});

	test("a planning turn writes nothing, however complete the list is", async () => {
		const { root, file, scoped } = await plan(true);
		try {
			const fakePi = makePlanPi({ active: ["read", "todo", PLAN_TOOL], exec: planExec(root) });
			planMode(fakePi.pi);
			const { ctx } = planCtx({ branch: [stateEntry(true), ...todoBranch(file.path)], cwd: root });
			await emit(fakePi.pi, "session_start", { reason: "startup" }, ctx);

			await emit(
				fakePi.pi,
				"tool_execution_end",
				{ toolName: TODO_TOOL, isError: false, result: { details: {} } },
				ctx,
			);

			expect(readFileSync(file.path, "utf-8")).not.toContain("- [x]");
		} finally {
			scoped.restore();
		}
	});
});
