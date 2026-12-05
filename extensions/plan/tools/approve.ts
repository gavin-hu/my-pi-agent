/**
 * The `approve` action of the `plan` tool: the sign.
 *
 * The approval is written only for a plan this session *presented* and the person answered with
 * approve — `present` records that answer by section digest, and this refuses without it. So the
 * two facts stay two: an ask that writes nothing, and a signature that covers the words the ask was
 * shown. A plan edited between the two no longer matches, and is presented again rather than signed.
 *
 * What it does on success is what an approval has always done — stamp the ledger, end plan mode,
 * seed the todo list, set the session goal — and nothing else: closing the plan is the card's
 * landing now, not a verb of this tool.
 */

import { basename } from "node:path";
import type { AgentToolResult, ExtensionAPI, ExtensionToolContext, Theme } from "@earendil-works/pi-coding-agent";
import { sanitizeLine } from "../../../lib/kernel/core/text.ts";
import { GOAL_TOOL } from "../../../lib/kernel/host/tool-names.ts";
import { textResult } from "../../../lib/kernel/host/tool-result.ts";
import { callLine, type ToolCallText, type WidthLine } from "../../../lib/surface/tui/tool.ts";
import { mergeSummary, TICK_CALL } from "../format.ts";
import { sameSections, sectionDigests } from "../doc/digest.ts";
import { readPlanDocument } from "../doc/projections.ts";
import { planTitle, type StoredPlan } from "../plans.ts";
import { PLAN_TOOL, type PlanRuntime } from "../runtime.ts";
import { firstTextLine } from "./nested.ts";
import { verdictText } from "./present.ts";
import { planRefusal } from "./refusal.ts";
import { seedTodos } from "./todo-seed.ts";

import type { ApproveDetails, PlanDetails } from "../types.ts";

/** The fields `action: "approve"` reads. */
export interface ApprovePlanArgs {
	plan_path?: string;
}

/**
 * Sign the plan the person approved, or say why this session cannot.
 *
 * The three refusals are the whole guard: no file, no approving presentation on this branch, and a
 * file whose words moved since that presentation. Each names the door — `present` — because that is
 * the only way to owe a signature again.
 */
export async function executeApprove(
	pi: ExtensionAPI,
	runtime: PlanRuntime,
	args: ApprovePlanArgs,
	ctx: ExtensionToolContext,
): Promise<AgentToolResult<PlanDetails>> {
	const planPath = args.plan_path?.trim() ?? "";

	if (planPath === "") {
		return planRefusal("approve", "`approve` needs plan_path: the file `plan` action `present` was handed.");
	}

	const file = await runtime.plans.read(ctx.cwd, planPath);
	if (!file) {
		return planRefusal(
			"approve",
			`No plan file at "${planPath}". Save the plan with \`plan\` action \`write\` and show it with \`present\` first.`,
		);
	}

	const presented = runtime.presented(file.path);
	if (presented === undefined) {
		return planRefusal(
			"approve",
			`Nothing was approved for ${file.relativePath}: this session never presented it, or the last answer was not an approval. Call \`plan\` action \`present\` first, and sign only the answer the person gave.`,
		);
	}
	if (!sameSections(presented, sectionDigests(file.content))) {
		// An edit between the ask and the sign is a different promise, and a signature over words
		// nobody read is worse than none. The record stays, so presenting again is the whole repair.
		return planRefusal(
			"approve",
			`The plan ${file.relativePath} changed since it was presented, so this signature would cover words nobody read. Call \`plan\` action \`present\` again, and approve what is shown.`,
		);
	}

	const stamped = await runtime.plans.setApproval(ctx.cwd, file.path, new Date().toISOString());
	runtime.disable(ctx);
	// The presentation is spent: a second approval needs a second ask, which is what makes the
	// record a record of *this* signature rather than a standing permission.
	runtime.clearPresented(planPath);
	const { steps, merged, error } = await seedTodos(
		pi,
		ctx,
		stamped.content,
		stamped.path,
		runtime.seeded(stamped.path),
	);
	// The record is the items this plan owns, not the plan's steps: a step the list already held is
	// the reader's item and is never claimed.
	if (error === undefined && merged !== undefined) runtime.markSeeded(stamped.path, merged.seeded);
	const goal = await finalizeGoal(pi, ctx, stamped);
	const listing =
		steps.length > 0
			? `\n\n${steps
					.map((step, index) => `${index + 1}. [${step.status === "completed" ? "x" : " "}] ${step.content}`)
					.join("\n")}`
			: "";
	const tail =
		steps.length === 0
			? " The plan has no steps to record."
			: error
				? ` Could not record the steps in the todo list: ${error}. Keep these steps in mind and tick them off with ${TICK_CALL} as you go.`
				: merged
					? mergeSummary(merged, steps)
					: ` Could not read the todo list. Record these steps with the todo tool before you start, and tick them off with ${TICK_CALL}.`;
	const goalNote =
		goal.error !== undefined
			? ` Could not set the session goal: ${goal.error}. Use the goal tool to set it.`
			: goal.set === true
				? ` Set the session goal from the plan: ${goal.objective}.`
				: "";
	return textResult(
		`Plan approved. Plan mode is off and write access is restored. The plan file ${stamped.relativePath} is the source of truth; follow its steps.${tail}${goalNote}${listing}`,
		{
			action: "approve",
			approved: true,
			plan: stamped.content,
			planPath: stamped.path,
			relativePath: stamped.relativePath,
		} satisfies ApproveDetails,
	);
}

/** How the goal ended up: nothing to do when the goal tool is not registered. */
interface GoalOutcome {
	objective: string;
	/** True once the goal tool accepted the write. */
	set?: boolean;
	error?: string;
}

/**
 * Whether an approval can set the session goal at all: the goal extension is loaded.
 *
 * Approving the plan *is* the decision — the person read the outcome and signed it — so there is no
 * second predicate. A missing `goal` tool leaves nothing to report and nothing to act on.
 */
function setsGoal(pi: ExtensionAPI): boolean {
	return pi.getAllTools().some((tool) => tool.name === GOAL_TOOL);
}

/**
 * Finalise the session goal from the approved plan, when the tool is loaded. Recording runs through
 * the goal tool — validation and the widget stay goal's, and no model turn is spent.
 */
async function finalizeGoal(pi: ExtensionAPI, ctx: ExtensionToolContext, plan: StoredPlan): Promise<GoalOutcome> {
	const objective = planObjective(plan);
	if (!setsGoal(pi)) return { objective };
	const outcome = await ctx.executeTool(GOAL_TOOL, { objective, status: "active" });
	return outcome.isError ? { objective, error: firstTextLine(outcome) } : { objective, set: true };
}

/** The plan's own objective: its `## Outcome` section, else the `# heading`, else the slug. */
function planObjective(plan: StoredPlan): string {
	const read = readPlanDocument(plan.content);
	if (read.ok && read.document.promise.outcome !== "") return sanitizeLine(read.document.promise.outcome);
	const heading = /^ {0,3}#\s+(.+)$/m.exec(plan.content)?.[1];
	const title = heading === undefined ? "" : sanitizeLine(heading).trim();
	return title || planTitle(basename(plan.path));
}

/** The signature's block: the verdict every approval draws. */
export function approveText(
	details: ApproveDetails,
	expanded: boolean,
	theme: Theme,
): { lines: WidthLine[]; body?: string } {
	return verdictText(details, expanded, theme);
}

export function callApprove(args: ApprovePlanArgs, theme: Theme, last: unknown): ToolCallText {
	const path = args.plan_path?.trim() ?? "";
	const name = path === "" ? "" : ` ${basename(path)}`;
	return callLine(theme, last, PLAN_TOOL, `approve${name}`);
}
