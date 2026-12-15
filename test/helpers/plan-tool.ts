/**
 * The folded `plan` tool, bound the way a case drives one of its actions, and the world one case
 * needs to drive them.
 *
 * The tool is one registration with an `action` discriminant, so a case that exercises `write`
 * passes `write`'s fields and this adds the verb. The seam is the tool's real `execute` and
 * `renderResult`, not a stand-in for them: a moved signature fails here, and the details a case
 * reads come back as the union the extension declares rather than as `any`.
 *
 * Declared in `test/helpers/` for two reasons — the suites that use it are over the size bar, and a
 * protocol this precise belongs beside the other plan doubles (`plan-command.ts`, `plan-view.ts`)
 * rather than at the top of one file.
 *
 * The world below — the agent-dir scope, the repository root, the fake `pi` with its five bound
 * verbs, the plan fixtures and the three web doubles — was `tools.test.ts`'s own top half until that
 * suite was split one tool per file (#1241). It lives here because five suites need it and the
 * shared-helper guard fails a body declared in two test files.
 */

import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, expect } from "bun:test";
import { asRecord } from "@gavin-hu/pi-bytefly/lib/base/value.ts";
import { GOAL_TOOL, TODO_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { PLAN_ENTER_ONCE } from "@gavin-hu/pi-bytefly/lib/host/mode-entry.ts";
import { repoKeyOf } from "@gavin-hu/pi-bytefly/lib/record/store/repo-key.ts";
import { readPlanDocument } from "@gavin-hu/pi-bytefly/extensions/plan/doc/projections.ts";
import { sectionText } from "@gavin-hu/pi-bytefly/extensions/plan/doc/scan.ts";
import { createPlanPolicy } from "@gavin-hu/pi-bytefly/extensions/plan/policy.ts";
import { createPlanRuntime, PLAN_TOOL, type PlanRuntime } from "@gavin-hu/pi-bytefly/extensions/plan/runtime.ts";
import { registerTools } from "@gavin-hu/pi-bytefly/extensions/plan/tools.ts";
import { toolRenderContext } from "./fakes.ts";
import { useEnv } from "./env.ts";
import { makePlanPi, planCtx } from "./fixtures/plan.ts";
import { callTool } from "./tools.ts";

import type {
	AgentToolResult,
	ExtensionContext,
	ExtensionToolContext,
	Theme,
	ToolDefinition,
	ToolRenderResultOptions,
} from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import type { Static } from "typebox";

import type { PlanNote } from "@gavin-hu/pi-bytefly/extensions/plan/ledger.ts";

import type { PlanParams } from "@gavin-hu/pi-bytefly/extensions/plan/tools.ts";

import type { PlanAction, PlanDetails } from "@gavin-hu/pi-bytefly/extensions/plan/types.ts";
import type { PlanReviewOptions, PlanWebReview } from "@gavin-hu/pi-bytefly/extensions/plan/web.ts";

import type { ExecResult } from "./git.ts";

/** The registered plan tool, with the details its renderers read. */
export type PlanTool = ToolDefinition<typeof PlanParams, PlanDetails>;

/** The params a case passes: the tool's own fields, without the verb `boundPlanAction` adds. */
export type BoundParams = Omit<Static<typeof PlanParams>, "action">;

/** One action of the folded plan tool, as a case drives it. */
export interface BoundTool {
	execute: (
		toolCallId: string,
		params: BoundParams,
		signal: AbortSignal | undefined,
		onUpdate: ((partial: AgentToolResult<PlanDetails>) => void) | undefined,
		ctx: ExtensionToolContext,
	) => Promise<AgentToolResult<PlanDetails>>;
	/**
	 * Result rendering, driven with the fields a case builds: a rendering case spells the `details`
	 * its renderer reads rather than a whole tool result, so the body below supplies the empty
	 * content — the two required members `AgentToolResult` has are then both present.
	 */
	renderResult: (
		fields: { details?: unknown; content?: AgentToolResult<unknown>["content"] },
		options: Pick<ToolRenderResultOptions, "expanded">,
		theme: Theme,
	) => Component;
}

/**
 * Bind one action, with the verb folded into the params.
 *
 * `renderResult` takes the three arguments a case has and builds the fourth — the render context the
 * host supplies — the same way every other suite drives a renderer.
 */
export function boundPlanAction(plan: PlanTool, action: PlanAction): BoundTool {
	const render = plan.renderResult;
	if (render === undefined) throw new Error(`${plan.name} registers no renderResult`);
	return {
		execute: (toolCallId, params, signal, onUpdate, ctx) =>
			plan.execute(
				toolCallId,
				{ ...(asRecord(params) ?? {}), action } as Static<typeof PlanParams>,
				signal,
				onUpdate,
				ctx,
			),
		renderResult: (fields, options, theme) =>
			render(
				{ content: fields.content ?? [], details: fields.details } as AgentToolResult<PlanDetails>,
				{ ...options, isPartial: false },
				theme,
				toolRenderContext(options) as Parameters<typeof render>[3],
			),
	};
}

/** The exec seam the fake `pi` calls; `killed` is optional there, so it is left out. */
export type PlanToolExec = (command: string, args: string[]) => Promise<Omit<ExecResult, "killed">>;

/**
 * One agent directory for the calling suite, scoped for each case and removed after it.
 *
 * The plan store lives under the agent directory, so a suite that writes a plan must not reach the
 * machine's real one. Registered here rather than in five suites: the hooks are one body, and a
 * suite that spelled its own would be a copy of this one.
 */
export function planAgentScope(prefix: string): { plansDir(root: string): string } {
	const agent = mkdtempSync(join(tmpdir(), prefix));
	let scoped: { restore: () => void } | undefined;
	beforeEach(() => {
		scoped = useEnv({ PI_CODING_AGENT_DIR: agent });
	});
	afterEach(() => {
		scoped?.restore();
		scoped = undefined;
	});
	afterAll(() => {
		rmSync(agent, { recursive: true, force: true });
	});
	return {
		/** The store one repository's plans land in, keyed by its common git dir. */
		plansDir: (root: string) => join(agent, "repos", `local-${repoKeyOf(root)}`, "plans"),
	};
}

/** A fake `pi` whose `git rev-parse` names `root`, which is how a case's store gets a home. */
function repoExec(root: string): PlanToolExec {
	return async (command: string, args: string[]) =>
		command === "git" && args[0] === "rev-parse"
			? { stdout: `${root}\n`, stderr: "", code: 0 }
			: { stdout: "", stderr: "", code: 1 };
}

/** The world one plan tools case drives: a real repository root, the runtime, and five bound verbs. */
export function planToolWorld(web?: PlanWebReview, options: { allTools?: unknown[]; exec?: PlanToolExec } = {}) {
	const root = realpathSync.native(mkdtempSync(join(tmpdir(), "pi-plan-tools-")));
	const fake = makePlanPi({
		active: ["read", "bash", "write", "edit", PLAN_TOOL, "todo"],
		exec: options.exec ?? repoExec(root),
		// A normal install has `goal` registered by its sibling extension; the approval probes for it
		// before recording the session goal.
		allTools: options.allTools ?? [{ name: GOAL_TOOL }],
	});
	const runtime = createPlanRuntime(fake.pi, createPlanPolicy(fake.pi));
	registerTools(fake.pi, runtime, web);
	const plan = fake.tools.get(PLAN_TOOL);
	return {
		...fake,
		runtime,
		root,
		plan,
		enter: boundPlanAction(plan, "enter"),
		present: boundPlanAction(plan, "present"),
		exit: boundPlanAction(plan, "exit"),
		write: boundPlanAction(plan, "write"),
	};
}

/**
 * The one call an approval takes: show the plan, and the answer the person gives is the signature.
 *
 * A suite that once drove `present` then `approve` drives this once — the ask writes nothing, and the
 * person's yes stamps the ledger, ends the mode, seeds the steps and sets the goal. `signCtx` is kept
 * for the suites that gave the sign its own context; the review is where the person answers, so a
 * separate context can no longer read the plan the review showed.
 */
export async function signPlan(
	world: Pick<ReturnType<typeof planToolWorld>, "present">,
	planPath: string,
	reviewCtx: ExtensionToolContext,
	_signCtx: ExtensionToolContext = reviewCtx,
): Promise<AgentToolResult<PlanDetails>> {
	return await callTool(world.present, { file: planPath }, reviewCtx);
}

/**
 * A plan's body: what the file says under the promise block `write` puts on it.
 *
 * The block is bookkeeping a reader never edits by hand, so an assertion about the plan's words
 * reads the body; a file with no block (written straight to disk) is its own body.
 */
function planBody(path: string): string {
	const read = readPlanDocument(readFileSync(path, "utf-8"));
	return read.ok ? read.document.body : readFileSync(path, "utf-8");
}

/** The lines under a plan's step list, which is what a tick rewrites. */
export function planStepList(path: string): string {
	return (sectionText(planBody(path), "Approach") ?? "").trim();
}

/** A plan whose steps are the list under its `Approach` heading — the only list approval reads. */
export function planStepsFixture(content: string): string {
	const gated = content
		.split("\n")
		.map((line) =>
			/^\s*(?:[-*+]|\d+[.)])\s+/.test(line) && !line.includes("— gate:") ? `${line} — gate: judged` : line,
		)
		.join("\n");
	return [
		"# Test plan",
		"",
		"## Goal",
		"The change lands.",
		"",
		"## Context",
		"Why now.",
		"",
		"— files: ~ `extensions/plan/tools.ts`",
		"",
		"## Contracts",
		"",
		"— none: the frame's own rows settle nothing at the boundary",
		"",
		"",
		"- Not renaming anything",
		"",
		"## Changes",
		"",
		"### API",
		"",
		"— list: one option added, nothing else moves",
		"",
		"- `plan` takes a title and a body, and nothing else changes",
		"",
		"## Risks",
		"",
		"- A plan written before this frame is refused — guard: the suite reads one",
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
		"- ~ `extensions/plan/tools.ts`",
	].join("\n");
}

/** A branch carrying one successful todo tool result. */
export function planTodoBranch(
	todos: Array<{ content: string; status: string; planStep?: { path: string; step: number } }>,
	error?: string,
): unknown[] {
	return [
		{
			type: "message",
			message: {
				role: "toolResult",
				toolName: TODO_TOOL,
				details: error === undefined ? { todos, action: "write" } : { todos, action: "write", error },
			},
		},
	];
}

/** A web review controller whose session resolves with `notes` saved. */
export function planSavingWeb(notes: PlanNote[]): PlanWebReview {
	return {
		start: async (_cwd, plan) => ({
			kind: "open",
			session: {
				url: "http://127.0.0.1:1234/?token=tok",
				port: 1234,
				done: Promise.resolve({
					status: "saved" as const,
					plan,
					notes,
				}),
				close: async () => {},
			},
		}),
		current: () => undefined,
		parkedFor: () => false,
		closeFor: async () => {},
		closeAll: async () => {},
	};
}

/** A web review controller whose session resolves cancelled. */
export function planCancellingWeb(): PlanWebReview {
	return {
		start: async () => ({
			kind: "open",
			session: {
				url: "http://127.0.0.1:1234/?token=tok",
				port: 1234,
				done: Promise.resolve({ status: "cancelled" as const }),
				close: async () => {},
			},
		}),
		current: () => undefined,
		parkedFor: () => false,
		closeFor: async () => {},
		closeAll: async () => {},
	};
}

/** A web review controller whose session resolves approved, recording its start options. */
export function planApprovingWeb(notes: PlanNote[]): { web: PlanWebReview; starts: PlanReviewOptions[] } {
	const starts: PlanReviewOptions[] = [];
	const web: PlanWebReview = {
		start: async (_cwd, plan, options) => {
			starts.push(options ?? {});
			return {
				kind: "open",
				session: {
					url: "http://127.0.0.1:1234/?token=tok",
					port: 1234,
					done: Promise.resolve({ status: "approved" as const, plan, notes }),
					close: async () => {},
				},
			};
		},
		current: () => undefined,
		parkedFor: () => false,
		closeFor: async () => {},
		closeAll: async () => {},
	};
	return { web, starts };
}

/** Enter plan mode through the real tool, in a repository rooted at `cwd`. */
export async function enterPlanThroughTool(enter: BoundTool, runtime: PlanRuntime, cwd: string): Promise<void> {
	// "Allow once": this helper turns the mode on, and a case that cares what the ask remembers
	// answers it itself rather than inheriting a session grant from here.
	const { ctx } = planCtx({ select: PLAN_ENTER_ONCE, cwd });
	await callTool(enter, {}, ctx);
	expect(runtime.isEnabled()).toBe(true);
}

/**
 * The title a body already names itself by, or the fixtures' own when it carries no heading.
 *
 * `write` composes the file's H1 from `title` and refuses one that disagrees with a body that opens
 * with its own — and a fixture may rewrite that heading, which is what aiming a plan at an objective
 * does. So the title passed here is the one the body actually carries.
 */
export function titleOf(content: string): string {
	return /^#\s+(.+)$/m.exec(content)?.[1]?.trim() ?? "Test plan";
}

/** Save a plan file through the real tool and return its path. */
export async function savePlanThroughTool(write: BoundTool, ctx: ExtensionContext, content: string): Promise<string> {
	const result = await callTool(write, { title: titleOf(content), body: content }, ctx);
	expect(result.isError).toBeUndefined();
	return (result.details as { path: string }).path;
}

/** Approve a saved plan through the real tool, leaving plan mode. */
export async function approvePlanThroughTool(exit: BoundTool, planPath: string, cwd: string): Promise<void> {
	await callTool(exit, { file: planPath }, planCtx({ select: "approve", cwd }).ctx);
}

/** A plan whose `Approach` section holds `count` top-level steps. */
export function planWithStepCount(count: number): string {
	const steps = Array.from({ length: count }, (_, index) => `- [ ] step ${index}`).join("\n");
	return planStepsFixture(steps);
}
