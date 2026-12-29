/**
 * The sign: what an approval does, once the person has given one.
 *
 * This was a verb of its own — `approve`, called after `present` recorded the answer — and a
 * signature that needed a second call to describe a first one is a seam, not a guard. The answer is
 * given in the review, so the review signs: `present`'s approve branch calls this, and there is no
 * window between "the person said yes" and "the ledger says so" in which the plan can move.
 *
 * What it does is what an approval has always done — stamp the ledger, end plan mode, seed the todo
 * list, set the session goal — and nothing else: closing the plan is the card's landing, not this
 * function's business.
 */

import { basename } from "node:path";
import type { ExtensionAPI, ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { GOAL_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { mergeSummary, setsGoal, TICK_CALL } from "../format.ts";
import { judgedClaimTexts, readPlanDocument } from "../doc/projections.ts";
import { planTitle, type StoredPlan } from "../plans.ts";
import type { PlanRuntime } from "../runtime.ts";
import { firstTextLine } from "./nested.ts";
import { seedTodos } from "./todo-seed.ts";

/** What a signature left behind: the stamped file, and the sentence a caller prints about it. */
export interface Signed {
	/** The plan as the signature left it, read back from its file. */
	plan: StoredPlan;
	/** The steps the approval recorded, in the list's own words, and the sentence about them. */
	summary: string;
}

/**
 * Stamp the approval, end the mode, seed the list and set the goal — one call, because the person
 * answered once.
 *
 * The order matters: the stamp is what the store's other readers see, the mode goes off before the
 * todo tool is reached (a seeding turn is not a planning turn), and the goal is set last because its
 * value is the plan's own words, read from the stamped file.
 */
export async function signApproved(
	pi: ExtensionAPI,
	runtime: PlanRuntime,
	ctx: ExtensionToolContext,
	file: StoredPlan,
): Promise<Signed> {
	const stamped = await runtime.ledger.setApproval(ctx.cwd, file.path, new Date().toISOString());
	runtime.disable(ctx);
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
	const judged = judgedClaimTexts(stamped.content);
	const judgedListing =
		judged.length > 0
			? `\n\nThese checks are yours to judge when the work is done:\n${judged
					.map((claim, index) => `${index + 1}. ${claim}`)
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
	return {
		plan: stamped,
		summary: `Plan approved. Plan mode is off and write access is restored. The plan file ${stamped.relativePath} is the source of truth; follow its steps.${tail}${goalNote}${listing}${judgedListing}`,
	};
}

/** How the goal ended up: nothing to do when the goal tool is not registered. */
interface GoalOutcome {
	objective: string;
	/** True once the goal tool accepted the write. */
	set?: boolean;
	error?: string;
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

/** The plan's own objective: its `## Goal` section, else the `# heading`, else the slug. */
function planObjective(plan: StoredPlan): string {
	const read = readPlanDocument(plan.content);
	if (read.ok && read.document.promise.outcome !== "") return sanitizeLine(read.document.promise.outcome);
	const heading = /^ {0,3}#\s+(.+)$/m.exec(plan.content)?.[1];
	const title = heading === undefined ? "" : sanitizeLine(heading).trim();
	return title || planTitle(basename(plan.path));
}
