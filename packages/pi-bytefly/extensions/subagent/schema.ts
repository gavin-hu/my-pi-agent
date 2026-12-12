/**
 * Tool parameter schema and mode resolution.
 *
 * `resolveMode` keeps the four execution shapes mutually exclusive and runs
 * before anything else, so an invalid call returns a readable error instead of
 * spawning a process. The workflow's *shape* is checked there — ids, parents,
 * sizes — and its graph (waves, cycles) is `workflow.ts`'s, also before a spawn.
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
/** Most runs one fan-out dispatches: the same cap a parallel batch lives under. */
export const MAX_FANOUT_CAP = MAX_PARALLEL_TASKS;
/** Hard cap on steps in one declared workflow. */
export const MAX_WORKFLOW_STEPS = 12;
/** Runs one workflow dispatches when it declares no budget: a bound, not a setting. */
export const DEFAULT_RUN_BUDGET = 24;
/** The most runs a caller may declare, so no call outruns the bound it was given. */
export const MAX_RUN_BUDGET = 48;
/** Ceiling on a declared input-token budget. */
export const MAX_INPUT_BUDGET = 2_000_000;
/**
 * Longest step id, in characters.
 *
 * The drawing clips a step's name to a quarter of the row, so an id past this could not be told
 * apart from its neighbour's — and the step a row is about is the one fact the row may not lose.
 */
export const MAX_STEP_ID = 24;
/** Step ids are the drawing's names and the contract's keys, so they are one word: `[a-z0-9-]`. */
export const STEP_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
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
	cwd: Type.Optional(Type.String()),
});

const ChainItem = Type.Object({
	agent: Type.String({ description: "Name of the agent to invoke" }),
	task: Type.String({ description: "Task; `{previous}` is the prior step's output" }),
	cwd: Type.Optional(Type.String()),
});

/** How a step's guard compares the value it reads. */
const GUARD_OPS = ["eq", "ne", "exists", "in", "gt", "lt"] as const;

const StepWhen = Type.Object({
	field: Type.String({
		description: "Path into a parent's JSON reply: `id.field`, or bare with one parent",
	}),
	op: Type.Optional(StringEnum(GUARD_OPS, { description: "Comparison against `value`", default: "eq" })),
	value: Type.Optional(Type.Unknown()),
});

const StepItems = Type.Object({
	over: Type.String({ description: "Field holding the array to run one agent per item" }),
	max: Type.Optional(Type.Integer({ minimum: 1, maximum: MAX_FANOUT_CAP })),
});

const WorkflowStep = Type.Object({
	id: Type.String({ description: "Name, unique in the call" }),
	agent: Type.String({ description: "Name of the agent to invoke" }),
	task: Type.String({ description: "Task; may name {previous}, {id.field} or {item}" }),
	from: Type.Optional(Type.Array(Type.String(), { description: "Parent step id" })),
	when: Type.Optional(StepWhen),
	items: Type.Optional(StepItems),
	cwd: Type.Optional(Type.String()),
});

const WorkflowBudget = Type.Object({
	runs: Type.Optional(Type.Integer({ minimum: 1, maximum: MAX_RUN_BUDGET, description: "Most runs" })),
	input: Type.Optional(Type.Integer({ minimum: 1000, maximum: MAX_INPUT_BUDGET, description: "Most input tokens" })),
});

export const SubagentParams = Type.Object({
	agent: Type.Optional(Type.String({ description: "Name of the agent to invoke (single mode)" })),
	task: Type.Optional(Type.String({ description: "Task to delegate (single mode)" })),
	tasks: Type.Optional(
		Type.Array(TaskItem, {
			description: "Independent tasks, 4 at a time",
			maxItems: MAX_PARALLEL_TASKS,
		}),
	),
	chain: Type.Optional(
		Type.Array(ChainItem, {
			description: "Sequential steps; `{previous}` is the prior output",
			maxItems: MAX_CHAIN_STEPS,
		}),
	),
	steps: Type.Optional(
		Type.Array(WorkflowStep, {
			description: "Declared workflow: `from` orders, `when` guards, `items` fans out",
			maxItems: MAX_WORKFLOW_STEPS,
		}),
	),
	budget: Type.Optional(WorkflowBudget),
	cwd: Type.Optional(Type.String({ description: "Working directory (single mode)" })),
	agentScope: Type.Optional(
		StringEnum(["user", "project", "both"] as const, {
			description: "Which agent directories to load",
			default: "user",
		}),
	),
	readOnly: Type.Optional(
		Type.Boolean({
			description: "Force a read-only tool set: the workspace readers and `read_doc`. Plan mode sets this.",
		}),
	),
});

export type SubagentArgs = Static<typeof SubagentParams>;
/** One declared step, as the call writes it. */
export type StepSpec = Static<typeof WorkflowStep>;
/** One step's guard. */
export type StepWhenSpec = Static<typeof StepWhen>;
/** One fan-out's source and cap. */
export type StepItemsSpec = Static<typeof StepItems>;
/** The cap a call declared: what it may spend, not what it spent (`WorkflowBudget` holds that). */
export type BudgetSpec = Static<typeof WorkflowBudget>;

type ModeResolution = { mode: SubagentMode } | { error: string };

/**
 * Return the single requested mode, or an error describing what is wrong.
 *
 * A parallel call over the task cap is rejected here because the schema's
 * `maxItems` is not enforced for programmatic callers such as `codemode`. A workflow's
 * shape is checked here too — its ids and its parents — so a call that names a step twice,
 * or waits on one that does not exist, is refused whole before anything is reserved.
 */
export function resolveMode(params: SubagentArgs): ModeResolution {
	const chainCount = params.chain?.length ?? 0;
	const taskCount = params.tasks?.length ?? 0;
	const stepCount = params.steps?.length ?? 0;
	const hasChain = chainCount > 0;
	const hasTasks = taskCount > 0;
	const hasSteps = stepCount > 0;
	const hasSingle = Boolean(params.agent && params.task);
	const shapes = Number(hasChain) + Number(hasTasks) + Number(hasSteps) + Number(hasSingle);

	if (shapes > 1) return { error: "Provide either `steps`, `chain`, `tasks`, or `agent`+`task`, not both." };
	if (shapes === 0) return { error: "Provide one mode: `agent`+`task`, `tasks`, `chain`, or `steps`." };
	if (params.budget && !hasSteps) {
		return { error: "`budget` caps a `steps` workflow; the other three modes have no budget to spend." };
	}
	if (hasTasks && taskCount > MAX_PARALLEL_TASKS) {
		return { error: `Too many parallel tasks (${taskCount}). Max is ${MAX_PARALLEL_TASKS}.` };
	}
	if (hasChain && chainCount > MAX_CHAIN_STEPS) {
		return { error: `Too many chain steps (${chainCount}). Max is ${MAX_CHAIN_STEPS}.` };
	}
	if (hasSteps) {
		if (stepCount > MAX_WORKFLOW_STEPS) {
			return { error: `Too many workflow steps (${stepCount}). Max is ${MAX_WORKFLOW_STEPS}.` };
		}
		const shape = workflowShapeError(params.steps ?? []);
		if (shape) return { error: shape };
	}

	return { mode: hasSteps ? "workflow" : hasChain ? "chain" : hasTasks ? "parallel" : "single" };
}

/**
 * What is wrong with the step list's shape, or `undefined` when nothing is.
 *
 * Cycles are not checked here: a cycle is only visible in the graph, and `workflow.ts` walks it.
 * Every message names the step, because a caller with twelve of them needs to know which.
 */
function workflowShapeError(steps: readonly StepSpec[]): string | undefined {
	const ids = new Set<string>();
	for (const step of steps) {
		const id = step.id.trim();
		if (!STEP_ID_PATTERN.test(id)) {
			return `Step id "${step.id}" is not a name: use lowercase letters, digits and dashes, starting with a letter or digit.`;
		}
		if (id.length > MAX_STEP_ID) {
			return `Step id "${step.id}" is longer than ${MAX_STEP_ID} characters, and the block clips a name to a quarter of its row.`;
		}
		if (ids.has(id)) return `Two steps are named \`${id}\`: a step id is what a \`from\` and a {${id}.field} quote.`;
		ids.add(id);
	}
	for (const step of steps) {
		for (const parent of step.from ?? []) {
			if (parent === step.id) return `Step \`${step.id}\` waits on itself.`;
			if (!ids.has(parent)) {
				return `Step \`${step.id}\` waits on \`${parent}\`, which is not a step in this call.`;
			}
		}
	}
	return undefined;
}
