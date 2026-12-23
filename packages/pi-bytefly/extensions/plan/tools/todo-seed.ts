/**
 * The nested `todo` write the plan tools make: seeding a new plan's steps at
 * approval. Progress is the todo list's own afterwards — the `todo` tool is the
 * only writer — so nothing here mirrors a plan file back into the list.
 *
 * The todo list is whole-list replacement, so the seed goes through `todos.ts`'s
 * pure merge against the list the branch holds, and a nested failure is reported
 * in the result rather than becoming an error result.
 */

import type { ExtensionAPI, ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import { TODO_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { MAX_TODOS } from "@gavin-hu/pi-bytefly/lib/record/todo/item.ts";
import { elideStep, extractPlanSteps, judgedClaimTexts, planChecks, type PlanStep } from "../doc/projections.ts";
import { branchTodos, completedStepNumbers, mergeTodos, type SeededStep, type TodoMerge } from "../todos.ts";
import { firstTextLine } from "./nested.ts";

/**
 * The todo tool's item cap, read from its registered schema so the merge stops
 * before the nested call would reject the list. Falls back to the cap this
 * package's `todo` declares, for a session where that tool is not registered.
 */
function todoMaxItems(pi: ExtensionAPI): number {
	const info = pi.getAllTools().find((tool) => tool.name === TODO_TOOL);
	const parameters = info?.parameters as { properties?: { todos?: { maxItems?: unknown } } } | undefined;
	const max = parameters?.properties?.todos?.maxItems;
	return typeof max === "number" && Number.isInteger(max) && max > 0 ? max : MAX_TODOS;
}

/**
 * The merge an approval would make, before anything is written.
 *
 * One computation for two callers: the screen says how many steps the approval seeds, and
 * the write does it, so both ask this. The number is what the run *adds* — a step the list
 * already holds is the reader's item and is never added again, and a full list takes none —
 * which is why the question cannot report the plan's own step count.
 *
 * The branch fold is loaded here rather than at registration: an approval is the only
 * thing that reads the list, so the plan entry does not pay a module for a verb most
 * sessions never run.
 */
/**
 * The closing row an approval appends after the plan's steps: what the person must judge when the
 * work lands, or the commands that prove the rest. One row rather than one per claim, because the
 * verification list is read on the plan and the todo list is a reminder of what is next.
 */
function sealStep(plan: string): SeededStep | undefined {
	const judged = judgedClaimTexts(plan);
	if (judged.length > 0) {
		return {
			content: elideStep(`Accept the plan's judged checks: ${judged.join("; ")}`),
			status: "pending",
			seal: true,
		};
	}
	const run = planChecks(plan).filter((check) => check.run !== undefined).length;
	if (run === 0) return undefined;
	return {
		content: `Run the plan's verification checks (${run})`,
		status: "pending",
		seal: true,
	};
}

async function planMerge(
	pi: ExtensionAPI,
	ctx: ExtensionToolContext,
	plan: string,
	path: string,
	previous?: readonly string[],
) {
	// A todo item is one line, so the plan's own text is shortened here rather than in
	// extraction: the file and the `steps` guard keep the whole step. The marker travels with
	// the step, so the row records where it came from without another parameter.
	const steps = extractPlanSteps(plan).map((step, index) => ({
		...step,
		content: elideStep(step.content),
		planStep: { path, step: index + 1 },
	}));
	if (steps.length === 0) return { steps };
	const seal = sealStep(plan);
	const merged = mergeTodos(
		await branchTodos(ctx.sessionManager.getBranch()),
		seal === undefined ? steps : [...steps, seal],
		todoMaxItems(pi),
		previous,
	);
	return { steps, merged };
}

/**
 * How many items an approval of `plan` would add: the number the question names.
 *
 * `ApprovalEffects.steps` is the steps the approval seeds, so a plan whose steps the list
 * already holds adds nothing and the question drops the clause — the same answer the run
 * then reports.
 */
export async function seededCount(
	pi: ExtensionAPI,
	ctx: ExtensionToolContext,
	plan: string,
	path: string,
	previous?: readonly string[],
): Promise<number> {
	const { merged } = await planMerge(pi, ctx, plan, path, previous);
	if (merged === undefined) return 0;
	return merged.added - merged.seals;
}

/**
 * Record the plan's steps in the todo list. The list is whole-list replacement,
 * so the steps are merged into what the branch already holds: existing items
 * keep their place and status, duplicates are skipped, and the cap defers the
 * rest. Returns what happened for the approval message.
 */
export async function seedTodos(
	pi: ExtensionAPI,
	ctx: ExtensionToolContext,
	plan: string,
	path: string,
	/** What an earlier approval of the same plan appended, when it was approved before. */
	previous?: readonly string[],
): Promise<{ steps: PlanStep[]; merged?: TodoMerge; error?: string }> {
	const { steps, merged } = await planMerge(pi, ctx, plan, path, previous);
	if (merged === undefined) return { steps };
	// Nothing new to write: every step (and the verification item) is already in
	// the list, or the list is full, so a rewrite would only churn the widget.
	if (merged.added === 0 && merged.replaced === 0) return { steps, merged };
	const outcome = await ctx.executeTool(TODO_TOOL, { todos: merged.todos });
	if (!outcome.isError) return { steps, merged };
	// The nested call fails both when the tool is unavailable and when it rejects
	// the steps; surface its first line so the caller reports the real reason.
	return { steps, merged, error: firstTextLine(outcome) };
}

/**
 * The steps of `path` the todo list reports completed.
 *
 * One read of the branch, through the same replay the seed uses, so a surface that draws a
 * plan's progress asks the list and never the signed file.
 */
export async function completedSteps(ctx: ExtensionToolContext, path: string): Promise<number[]> {
	return completedStepNumbers(path, await branchTodos(ctx.sessionManager.getBranch()));
}
