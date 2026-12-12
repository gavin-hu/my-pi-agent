import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PLAN_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { PLAN_ENTER_ONCE } from "@gavin-hu/pi-bytefly/lib/host/mode-entry.ts";
import { createPlanPolicy } from "@gavin-hu/pi-bytefly/extensions/plan/policy.ts";
import { type StoredPlan, createPlanStore } from "@gavin-hu/pi-bytefly/extensions/plan/plans.ts";
import planMode from "@gavin-hu/pi-bytefly/extensions/plan/index.ts";
import {
	createPlanRuntime,
	type PlanAction,
	type PlanRuntime,
	planDeferred,
} from "@gavin-hu/pi-bytefly/extensions/plan/runtime.ts";
export { planDeferred } from "@gavin-hu/pi-bytefly/extensions/plan/runtime.ts";
import { LEDGER_SCHEMA, renderLedger } from "@gavin-hu/pi-bytefly/extensions/plan/ledger.ts";
import { repoKeyOf } from "@gavin-hu/pi-bytefly/lib/record/store/repo-key.ts";
import { toolResultEntry } from "../entries.ts";
import { createFakePi, emitCollect as emit, type AnyHandler } from "../fakes.ts";
import { callTool } from "../tools.ts";
import { fakeCtx, type FakeCtxOptions, type FakeCtxResult } from "../context.ts";

interface PlanPi {
	pi: any;
	tools: Map<string, any>;
	commands: Map<string, any>;
	shortcuts: Map<string, any>;
	flags: Map<string, any>;
	entries: Array<{ type: string; customType: string; data?: unknown }>;
	handlers: Map<string, AnyHandler[]>;
	sentMessages: Array<{ content: unknown; options: unknown }>;
	activeTools(): string[];
}

/** Minimal `ExtensionAPI` double covering the surface the plan-mode extension uses. */
export function makePlanPi(
	options: { active?: string[]; planFlag?: boolean; exec?: any; allTools?: any[] } = {},
): PlanPi {
	const defaultActive = ["read", "bash", "edit", "write", "grep", "find", "ls"];
	const fake = createFakePi({
		active: options.active ?? defaultActive,
		exec: options.exec,
		allTools: options.allTools,
	});
	fake.pi.registerFlag = (name: string, opts: any) => {
		fake.flags.set(name, { ...opts, default: name === "plan" && options.planFlag ? true : opts.default });
	};
	return {
		pi: fake.pi,
		tools: fake.tools,
		commands: fake.commands,
		shortcuts: fake.shortcuts,
		flags: fake.flags,
		entries: fake.entries,
		handlers: fake.handlers,
		sentMessages: fake.sentMessages,
		activeTools: fake.activeTools,
	};
}

/**
 * The `git rev-parse` seam a plan store keys on: every cwd is its own repository root, and the
 * common-directory probe answers `<root>/.git` the way a real checkout does.
 */
export function planExec(root: string) {
	return async (command: string, args: string[]) => {
		if (command !== "git" || args[0] !== "rev-parse") return { stdout: "", stderr: "", code: 1 };
		const out = args.includes("--git-common-dir") ? join(root, ".git") : root;
		return { stdout: `${out}\n`, stderr: "", code: 0 };
	};
}

/**
 * A pi whose `git rev-parse` reports `root` as the repository root, so a plan store keys on
 * `root`'s common git directory instead of landing in the unkeyed directory.
 */
export function planRepoPi(root: string): any {
	return createFakePi({ exec: planExec(root) }).pi;
}

/** The folded plan tool's one action, as Pi calls it. */
export function planAct(plan: unknown, action: PlanAction, params: Record<string, unknown>, ctx: unknown) {
	return callTool(plan, { ...params, action }, ctx);
}

/** Enter plan mode through the real tool in the repository `root` names, and refuse to go quiet. */
export async function planEnter(plan: unknown, runtime: { isEnabled(): boolean }, root: string): Promise<void> {
	// "Allow once" rather than the session label: this helper turns the mode on, and a case that
	// cares what the ask remembers answers it itself.
	await planAct(plan, "enter", {}, planCtx({ select: PLAN_ENTER_ONCE, cwd: root }).ctx);
	if (!runtime.isEnabled()) throw new Error("plan mode did not come on");
}

/** A plan-mode context: RPC by default so `ctx.mode === "tui"` branches stay off. */
export function planCtx(options: FakeCtxOptions = {}): FakeCtxResult {
	return fakeCtx({ mode: "rpc", hasUI: true, ...options });
}

/**
 * A pi that has been started with plan mode restored as enabled, beside the context that drove
 * the start and the status calls it made. Both plan-mode suites need the same started pi.
 */
export async function enabledPlanPi(): Promise<{
	fakePi: PlanPi;
	ctx: FakeCtxResult["ctx"];
	statusCalls: FakeCtxResult["statusCalls"];
}> {
	const fakePi = makePlanPi({ active: ["read", "bash", "write", "edit", PLAN_TOOL, "todo", "subagent"] });
	planMode(fakePi.pi);
	const { ctx, statusCalls } = planCtx({ branch: [stateEntry(true)] });
	await emit(fakePi.pi, "session_start", { reason: "startup" }, ctx);
	return { fakePi, ctx, statusCalls };
}

/** A persisted plan-mode custom entry. */
export function stateEntry(enabled: boolean, removed?: string[]): unknown {
	return { type: "custom", customType: "plan-mode", data: removed === undefined ? { enabled } : { enabled, removed } };
}

/** An injected plan-mode context message, as `before_agent_start` returns it. */
export function planModeMessage(): unknown {
	return { role: "custom", customType: "plan-mode-context", content: "[PLAN MODE ACTIVE] investigate" };
}

/** A fixed local date for deterministic plan-stamp and store-clock tests. */
/**
 * A plan body as the tool writes one: the words, then the ledger a note has to live in.
 *
 * The store's save refuses a file with no machine half — a note is a record, not a quote in the prose —
 * so a suite that writes a fragment of markdown seals it here rather than repeating the block.
 */
export function sealedPlan(body: string): string {
	return `${body}\n\n${renderLedger({ schema: LEDGER_SCHEMA, revision: 1, sections: {}, deviations: [] })}`;
}

export function fixedPlanDate(): Date {
	return new Date(2026, 9, 8, 15, 30); // 2026-10-08 15:30 local
}

/** The plan a store's read answers with in a command suite, so two suites need not declare it. */
export function storedSamplePlan(content = "- one"): StoredPlan {
	return {
		path: "~/.pi/agent/plans/a1f9c02/2026-10-14-1600-demo.md",
		relativePath: "~/.pi/agent/plans/a1f9c02/2026-10-14-1600-demo.md",
		content,
		bytes: content.length,
	};
}

/** A persisted plan-baseline custom entry. */
export function baselineEntry(
	path: string,
	sections: Array<{ title: string; digest: string; blocks?: string[] }>,
): unknown {
	return { type: "custom", customType: "plan-baseline", data: { path, sections } };
}

/** A successful `plan` `write` result, which is the one fact the footer chip replays after a restore. */
export function writeEntry(path: string): unknown {
	return toolResultEntry(PLAN_TOOL, { action: "write", path, relativePath: path, bytes: 12 });
}

/**
 * A plan runtime over a fake pi, with the context that drives it and the branch a restore
 * reads. The one shape both runtime suites build, so neither declares its own.
 */
export function planRuntimeSetup(
	options: { active?: string[]; planFlag?: boolean; branch?: unknown[] } = {},
): PlanPi & { runtime: PlanRuntime; ctx: FakeCtxResult["ctx"]; statusCalls: FakeCtxResult["statusCalls"] } {
	const fake = makePlanPi({
		active: options.active ?? ["read", "bash", "write", "edit", PLAN_TOOL, "todo"],
		planFlag: options.planFlag,
	});
	if (options.planFlag) fake.flags.set("plan", { default: true });
	const runtime = createPlanRuntime(fake.pi, createPlanPolicy(fake.pi));
	const { ctx, statusCalls } = planCtx({ branch: options.branch });
	return { ...fake, runtime, ctx, statusCalls };
}

/**
 * Where one repository's plans land: the agent directory, keyed by the repository's common git dir.
 *
 * A fixture rather than a helper per suite: the store's shape is one fact, and two copies of it
 * drift the day the key changes.
 */
export function planStoreDir(agent: string, root: string): string {
	return join(agent, "repos", `local-${repoKeyOf(join(root, ".git"))}`, "plans");
}

/**
 * One agent directory for a suite: plans live outside the project, so a case that writes one must
 * not reach the machine's real agent dir. The suite removes it in its own `afterAll`.
 */
export function planAgentRoot(): string {
	return mkdtempSync(join(tmpdir(), "pi-plan-agent-"));
}

/**
 * A fresh repository root a case keys its store to, canonicalized the way git reports it.
 *
 * Native real path: `repoRoot` canonicalizes git's output the same way, so an expected and a
 * returned path compare equal on Windows, where `tmpdir()` hands out 8.3 short names.
 */
export function planTempRoot(): string {
	return realpathSync.native(mkdtempSync(join(tmpdir(), "pi-plan-")));
}

/** A store in the repository rooted at `root`, under the fixture's clock unless one is given. */
export function planStoreFor(root: string, now: Date = fixedPlanDate()) {
	return createPlanStore(planRepoPi(root), { now: () => now, deferred: planDeferred() });
}

/** A fake pi outside any repository: its `git` fails, so a path keys as `local-`. */
export function planNoRepoPi(): any {
	return createFakePi({ exec: async () => ({ stdout: "", stderr: "", code: 128 }) }).pi;
}

/** A fake pi whose `git rev-parse` answers for the checkout it is asked about. */
export function planWorktreePi(main: string, worktree: string): any {
	return createFakePi({
		exec: async (command: string, args: string[], options?: { cwd?: string }) => {
			if (command !== "git" || args[0] !== "rev-parse") return { stdout: "", stderr: "", code: 1 };
			// The common dir is shared by both checkouts, exactly as git reports it.
			if (args.includes("--git-common-dir")) return { stdout: `${join(main, ".git")}\n`, stderr: "", code: 0 };
			return { stdout: `${options?.cwd === worktree ? worktree : main}\n`, stderr: "", code: 0 };
		},
	}).pi;
}

/**
 * A pi whose `git` answers `stdout` and records every command it was asked to run.
 *
 * The seat of a case that is about the *argv* a store spends rather than about the file list it
 * gets back: `calls` is what the caller actually asked git for.
 */
export function planRecordingPi(
	stdout: string,
	code = 0,
): { pi: ReturnType<typeof createFakePi>["pi"]; calls: string[][] } {
	const calls: string[][] = [];
	const fake = createFakePi({
		exec: async (command: string, args: string[]) => {
			calls.push([command, ...args]);
			return { stdout, stderr: "", code };
		},
	});
	return { pi: fake.pi, calls };
}
