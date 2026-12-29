/**
 * The plan's own tick marks: step boxes completed in the todo list, and verification claims whose
 * `-- run:` command just ran.
 *
 * Both write only into an approved plan and only add ticks; the branch fold and the plan file are
 * read on the tool result that needs them, and the last approved plan is cached by stat so a
 * session's ordinary shell commands do not re-read the plan file every time.
 */

import { statSync } from "node:fs";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { BASH_TOOL, TODO_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { checkMarks, extractPlanSteps } from "./doc/projections.ts";
import type { PlanRuntime } from "./runtime.ts";
import type { StoredPlanRead } from "./plans.ts";
import { branchTodos, unmarkedSteps } from "./todos.ts";

/** One approved-plan read, with the stat it was read at. */
interface PlanSnapshot {
	mtimeMs: number;
	size: number;
	plan: StoredPlanRead;
}

function statOf(path: string): { mtimeMs: number; size: number } | undefined {
	try {
		const info = statSync(path);
		return { mtimeMs: info.mtimeMs, size: info.size };
	} catch {
		return undefined;
	}
}

/** Tick the steps a completed todo row asks the plan to mark. */
async function tickSteps(runtime: PlanRuntime, ctx: ExtensionContext): Promise<void> {
	const todos = await branchTodos(ctx.sessionManager.getBranch());
	const paths = new Set(todos.flatMap((todo) => (todo.planStep === undefined ? [] : [todo.planStep.path])));
	if (paths.size === 0) return;
	for (const path of paths) {
		const file = await runtime.plans.read(ctx.cwd, path);
		if (file === undefined || file.state.state !== "approved") continue;
		const marks = unmarkedSteps(path, extractPlanSteps(file.content), todos);
		if (marks.length === 0) continue;
		try {
			await runtime.ledger.markSteps(ctx.cwd, file.path, marks);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			ctx.ui.notify(`plan: could not mark ${marks.length} step(s) in ${file.relativePath}: ${message}`, "warning");
		}
	}
}

/** Tick the claims whose command the plan named and the session just ran. */
async function tickClaims(
	runtime: PlanRuntime,
	ctx: ExtensionContext,
	command: string,
	snapshots: Map<string, PlanSnapshot>,
): Promise<void> {
	const rawPath = runtime.lastPlanPath();
	if (rawPath === undefined) return;
	const cached = snapshots.get(rawPath);
	const cachedStat = cached === undefined ? undefined : statOf(cached.plan.path);
	if (
		cached !== undefined &&
		cachedStat !== undefined &&
		cached.mtimeMs === cachedStat.mtimeMs &&
		cached.size === cachedStat.size
	) {
		await markClaims(runtime, ctx, rawPath, cached.plan, command, snapshots);
		return;
	}
	const file = await runtime.plans.read(ctx.cwd, rawPath);
	if (file === undefined) {
		snapshots.delete(rawPath);
		return;
	}
	const stat = statOf(file.path);
	snapshots.set(rawPath, {
		mtimeMs: stat?.mtimeMs ?? Number.NaN,
		size: stat?.size ?? Number.NaN,
		plan: file,
	});
	await markClaims(runtime, ctx, rawPath, file, command, snapshots);
}

async function markClaims(
	runtime: PlanRuntime,
	ctx: ExtensionContext,
	rawPath: string,
	file: StoredPlanRead,
	command: string,
	snapshots: Map<string, PlanSnapshot>,
): Promise<void> {
	if (file.state.state !== "approved") return;
	const marks = checkMarks(file.content, command);
	if (marks.length === 0) return;
	try {
		await runtime.ledger.markChecks(ctx.cwd, file.path, marks);
		snapshots.delete(rawPath);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		ctx.ui.notify(`plan: could not tick ${marks.length} claim(s) in ${file.relativePath}: ${message}`, "warning");
	}
}

/** Register the tool-result ticks: todo step boxes and verification claim boxes. */
export function registerToolTicks(pi: ExtensionAPI, runtime: PlanRuntime): void {
	// The command a bash call is running, by call id: the end event carries the result and not the
	// args, so the ask is recorded where it is made and the tick judged where it returns.
	const bashCommands = new Map<string, string>();
	const snapshots = new Map<string, PlanSnapshot>();

	pi.on("tool_execution_start", (event) => {
		if (event.toolName !== BASH_TOOL) return;
		const command = (event.args as { command?: unknown } | undefined)?.command;
		if (typeof command === "string" && command.trim() !== "") bashCommands.set(event.toolCallId, command);
	});

	pi.on("tool_execution_end", async (event, ctx) => {
		if (event.toolName === BASH_TOOL) {
			const command = bashCommands.get(event.toolCallId);
			bashCommands.delete(event.toolCallId);
			if (command === undefined || event.isError || runtime.isEnabled()) return;
			await tickClaims(runtime, ctx, command, snapshots);
			return;
		}
		if (event.isError || event.toolName !== TODO_TOOL || runtime.isEnabled()) return;
		await tickSteps(runtime, ctx);
	});

	pi.on("session_shutdown", () => {
		bashCommands.clear();
		snapshots.clear();
	});
}
