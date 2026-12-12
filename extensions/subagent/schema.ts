/**
 * Tool parameter schema and mode resolution.
 *
 * `resolveMode` keeps the three execution shapes mutually exclusive and runs
 * before anything else, so an invalid call returns a readable error instead of
 * spawning a process.
 */

import { Type, type Static } from "typebox";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import type { SubagentMode } from "./types.ts";

/** Hard cap on tasks in one parallel call. */
export const MAX_PARALLEL_TASKS = 8;
/** Hard cap on steps in one chain. */
export const MAX_CHAIN_STEPS = 8;
/** How many parallel tasks may run at once. */
export const MAX_CONCURRENCY = 4;
/**
 * Delegated children one session may have in flight from tool calls, counted across calls.
 * A single call caps its own concurrency, but sibling calls run in parallel, so without this
 * a turn's worth of calls multiplies the pool; a bound rather than a setting, because no
 * caller has a reason to want more children than the machine can run.
 */
export const MAX_LIVE_CHILDREN = 8;
/** Model-facing bytes returned per task, per chain step, or for a failed run's error text. */
export const MODEL_OUTPUT_CAP = 50 * 1024;
/**
 * Bytes of a prior step's output one chain step's prompt carries through `{previous}`.
 *
 * The task rides as a single argv element: Linux refuses a string over 128 KiB with
 * `spawn E2BIG`, and Windows caps the whole command line at 32,767 characters. A first
 * step that printed more would fail the next step instead of prompting it, so the
 * substitution is bounded inside both, with the omitted part left in the tool details.
 */
export const PREVIOUS_OUTPUT_CAP = 24 * 1024;
/** Bytes of assistant items one run record keeps, counted from the tail. */
export const RECORD_ITEMS_BUDGET = 16 * 1024;
/** Bytes one record item's text keeps. */
export const RECORD_ITEM_TEXT_CAP = 2 * 1024;
/** Bytes of final assistant output one record keeps. */
export const RECORD_OUTPUT_CAP = 8 * 1024;
/** Bytes of the child's stderr tail one record keeps. */
export const RECORD_STDERR_CAP = 4 * 1024;
/** Bytes of the task, or chain template, one record keeps. */
export const RECORD_TASK_CAP = 4 * 1024;

/** Display items shown per result before collapsing. */
export const COLLAPSED_ITEM_COUNT = 10;
/** Text lines shown per item in a collapsed result. */
export const COLLAPSED_TEXT_LINES = 3;
/** Max characters of error detail shown in a collapsed result. */
export const COLLAPSED_ERROR_MAX = 300;

const TaskItem = Type.Object({
	agent: Type.String({ description: "Name of the agent to invoke" }),
	task: Type.String({ description: "Task to delegate to the agent" }),
	cwd: Type.Optional(Type.String({ description: "Working directory for the agent process" })),
});

const ChainItem = Type.Object({
	agent: Type.String({ description: "Name of the agent to invoke" }),
	task: Type.String({
		description: "Task with an optional {previous} placeholder for the prior step's output",
	}),
	cwd: Type.Optional(Type.String({ description: "Working directory for the agent process" })),
});

export const SubagentParams = Type.Object({
	agent: Type.Optional(Type.String({ description: "Name of the agent to invoke (single mode)" })),
	task: Type.Optional(Type.String({ description: "Task to delegate (single mode)" })),
	tasks: Type.Optional(
		Type.Array(TaskItem, {
			description: "Array of {agent, task} for parallel execution",
			maxItems: MAX_PARALLEL_TASKS,
		}),
	),
	chain: Type.Optional(
		Type.Array(ChainItem, {
			description: "Array of {agent, task} for sequential execution; {previous} is replaced by the prior output",
			maxItems: MAX_CHAIN_STEPS,
		}),
	),
	cwd: Type.Optional(Type.String({ description: "Working directory for the agent process (single mode)" })),
	agentScope: Type.Optional(
		StringEnum(["user", "project", "both"] as const, {
			description: 'Which external agent directories to load. Default: "user"; "both" includes project-local agents.',
			default: "user",
		}),
	),
	readOnly: Type.Optional(
		Type.Boolean({
			description:
				"Force a read-only tool set: the workspace readers and `read_doc` — no writing tool, no shell, " +
				"no fetch or search. Plan mode sets this.",
		}),
	),
});

export type SubagentArgs = Static<typeof SubagentParams>;

type ModeResolution = { mode: SubagentMode } | { error: string };

/**
 * Return the single requested mode, or an error describing what is wrong.
 *
 * A parallel call over the task cap is rejected here because the schema's
 * `maxItems` is not enforced for programmatic callers such as `codemode`.
 */
export function resolveMode(params: SubagentArgs): ModeResolution {
	const chainCount = params.chain?.length ?? 0;
	const taskCount = params.tasks?.length ?? 0;
	const hasChain = chainCount > 0;
	const hasTasks = taskCount > 0;
	const hasSingle = Boolean(params.agent && params.task);

	if (hasChain && hasTasks) return { error: "Provide either `chain` or `tasks`, not both." };
	if (hasChain && hasSingle) return { error: "Provide either `chain` or `agent`+`task`, not both." };
	if (hasTasks && hasSingle) return { error: "Provide either `tasks` or `agent`+`task`, not both." };
	if (!hasChain && !hasTasks && !hasSingle) {
		return { error: "Provide one mode: `agent`+`task`, `tasks`, or `chain`." };
	}
	if (hasTasks && taskCount > MAX_PARALLEL_TASKS) {
		return { error: `Too many parallel tasks (${taskCount}). Max is ${MAX_PARALLEL_TASKS}.` };
	}
	if (hasChain && chainCount > MAX_CHAIN_STEPS) {
		return { error: `Too many chain steps (${chainCount}). Max is ${MAX_CHAIN_STEPS}.` };
	}

	return { mode: hasChain ? "chain" : hasTasks ? "parallel" : "single" };
}
