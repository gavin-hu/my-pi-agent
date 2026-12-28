/**
 * Tool parameter schema and mode resolution.
 *
 * `resolveMode` keeps the two execution shapes mutually exclusive and runs
 * before anything else, so an invalid call returns a readable error instead of
 * spawning a process. The graph's *shape* is checked there — ids, parents,
 * sizes — and its waves and cycles are `workflow.ts`'s, also before a spawn.
 *
 * There were four: `tasks[]` was N roots of a graph nobody declared and `chain[]` a
 * line of them, so both are what `steps[]` already says. They are refused rather than
 * translated (#1695), and the two words they wrote live on in `RecordedMode` — a result
 * recorded before that change still draws through the view that holds them.
 */

import { Type, type Static } from "typebox";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import type { SubagentMode } from "./types.ts";

/** How many delegated runs one call may have in flight at once. */
export const MAX_CONCURRENCY = 4;
/** Most runs one fan-out dispatches: one step, no more runs than a batch was allowed. */
export const MAX_FANOUT_CAP = 8;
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
/** Model-facing bytes returned per run, or for a failed run's error text. */
export const MODEL_OUTPUT_CAP = 50 * 1024;
/**
 * Bytes of a prior step's output one step's prompt carries through `{previous}`.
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
/** Bytes of the task, or step template, one record keeps. */
export const RECORD_TASK_CAP = 4 * 1024;

/** Display items shown per result before collapsing. */
export const COLLAPSED_ITEM_COUNT = 10;
/** Text lines shown per item in a collapsed result. */
export const COLLAPSED_TEXT_LINES = 3;
/** Max characters of error detail shown in a collapsed result. */
export const COLLAPSED_ERROR_MAX = 300;

/** How a step's guard compares the value it reads. */
const GUARD_OPS = ["eq", "ne", "exists", "in", "gt", "lt"] as const;

const StepWhen = Type.Object(
	{
		field: Type.String({
			description: "Path into a parent's JSON reply: `id.field`, or bare with one parent",
		}),
		op: Type.Optional(StringEnum(GUARD_OPS, { description: "Comparison against `value`", default: "eq" })),
		value: Type.Optional(
			Type.Unknown({
				description:
					"Value compared against `field`: required for `eq`, `ne`, `in`, `gt` and `lt`; for `exists`, when present existence must match it.",
			}),
		),
	},
	{ description: "Run this step only when a parent's JSON field passes a comparison." },
);

const StepItems = Type.Object(
	{
		over: Type.String({ description: "Field holding the array to run one agent per item" }),
		max: Type.Optional(
			Type.Integer({
				minimum: 1,
				maximum: MAX_FANOUT_CAP,
				description: `Most items to run (default and ceiling: ${MAX_FANOUT_CAP}).`,
			}),
		),
	},
	{
		description:
			"Fan this step out: run one agent per array item from a parent's JSON reply, with `{item}` in the task.",
	},
);

const WorkflowStep = Type.Object({
	id: Type.String({
		pattern: STEP_ID_PATTERN.source,
		maxLength: MAX_STEP_ID,
		description: "Name, unique in the call: lowercase letters, digits and dashes; no leading dash.",
	}),
	agent: Type.String({ description: "Name of the agent to invoke" }),
	task: Type.String({ description: "Task; may name {previous}, {id.field} or {item}" }),
	from: Type.Optional(Type.Array(Type.String(), { description: "Parent step id" })),
	when: Type.Optional(StepWhen),
	items: Type.Optional(StepItems),
	cwd: Type.Optional(Type.String({ description: "Working directory for this step, resolved from the session root." })),
});

const WorkflowBudget = Type.Object(
	{
		runs: Type.Optional(
			Type.Integer({
				minimum: 1,
				maximum: MAX_RUN_BUDGET,
				description: "Most runs; extra fan-out items past it are not dispatched and reported",
			}),
		),
		input: Type.Optional(
			Type.Integer({
				minimum: 1000,
				maximum: MAX_INPUT_BUDGET,
				description: "Most non-cached input tokens (usage.input), checked between waves",
			}),
		),
	},
	{
		description:
			"Caps a `steps` workflow's runs (before each spawn) and non-cached input tokens (between waves); an omitted field uses the built-in default.",
	},
);

export const SubagentParams = Type.Object({
	agent: Type.Optional(Type.String({ description: "Name of the agent to invoke (single mode)" })),
	task: Type.Optional(Type.String({ description: "Task to delegate (single mode)" })),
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
			description:
				"Force a read-only tool set: the workspace readers, `read_doc`, and git's reading verbs; plan mode sets it.",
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
 * A `steps` call over the step cap is rejected here because the schema's `maxItems`
 * is not enforced for programmatic callers such as `codemode`. The graph's shape is
 * checked here too — its ids and its parents — so a call that names a step twice, or
 * waits on one that does not exist, is refused whole before anything is reserved.
 */
export function resolveMode(params: SubagentArgs | undefined): ModeResolution {
	const args = (params ?? {}) as Partial<SubagentArgs> & { steps?: unknown };
	const rawSteps = args.steps;
	if (rawSteps !== undefined && !Array.isArray(rawSteps)) {
		return { error: "`steps` must be an array of workflow steps." };
	}
	const steps = (rawSteps ?? []) as readonly unknown[];
	const stepCount = steps.length;
	const hasSteps = stepCount > 0;
	const hasSingle = Boolean(args.agent && args.task);
	const shapes = Number(hasSteps) + Number(hasSingle);

	if (shapes > 1) return { error: "Provide either `steps` or `agent`+`task`, not both." };
	if (shapes === 0) return { error: "Provide one mode: `agent`+`task`, or `steps`." };
	if (args.budget && !hasSteps) {
		return { error: "`budget` caps a `steps` call; one run has no budget to spend." };
	}
	if (hasSteps) {
		if (stepCount > MAX_WORKFLOW_STEPS) {
			return { error: `Too many workflow steps (${stepCount}). Max is ${MAX_WORKFLOW_STEPS}.` };
		}
		const shape = workflowShapeError(steps);
		if (shape) return { error: shape };
	}

	return { mode: hasSteps ? "workflow" : "single" };
}

/**
 * What is wrong with the step list's shape, or `undefined` when nothing is.
 *
 * Cycles are not checked here: a cycle is only visible in the graph, and `workflow.ts` walks it.
 * Every message names the step, because a caller with twelve of them needs to know which.
 */
function workflowShapeError(steps: readonly unknown[]): string | undefined {
	const ids = new Set<string>();
	const shapes: Array<{ id: string; from: readonly unknown[] }> = [];
	for (const raw of steps) {
		if (typeof raw !== "object" || raw === null)
			return "Each workflow step must be an object with an id, agent and task.";
		const step = raw as Partial<StepSpec>;
		const rawId = step.id;
		if (typeof rawId !== "string") {
			return "Each workflow step needs an id: a lowercase name used by `from` and {id.field}.";
		}
		const id = rawId.trim();
		if (!STEP_ID_PATTERN.test(id)) {
			return `Step id "${rawId}" is not a name: use lowercase letters, digits and dashes, starting with a letter or digit.`;
		}
		if (id.length > MAX_STEP_ID) {
			return `Step id "${rawId}" is longer than ${MAX_STEP_ID} characters, and the block clips a name to a quarter of its row.`;
		}
		if (ids.has(id)) return `Two steps are named \`${id}\`: a step id is what a \`from\` and a {${id}.field} quote.`;
		ids.add(id);
		const rawFrom = step.from;
		if (rawFrom !== undefined && !Array.isArray(rawFrom)) {
			return `Step \`${id}\` has a \`from\` that is not a list of step ids.`;
		}
		const from = (rawFrom ?? []) as readonly unknown[];
		shapes.push({ id, from });
	}
	for (const { id, from } of shapes) {
		for (const parent of from) {
			if (typeof parent !== "string") {
				return `Step \`${id}\` waits on a value that is not a step id.`;
			}
			if (parent === id) return `Step \`${id}\` waits on itself.`;
			if (!ids.has(parent)) {
				return `Step \`${id}\` waits on \`${parent}\`, which is not a step in this call.`;
			}
		}
	}
	return undefined;
}
