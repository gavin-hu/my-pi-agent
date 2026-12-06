/**
 * The `write` action of the `plan` tool.
 *
 * The cap refusal happens before the file is written, so approval never lists a
 * step it cannot track; the store owns naming, containment, and atomicity.
 */

import type { AgentToolResult, ExtensionAPI, ExtensionToolContext, Theme } from "@earendil-works/pi-coding-agent";
import { sanitizeLine } from "../../../lib/kernel/core/text.ts";
import { textResult } from "../../../lib/kernel/host/tool-result.ts";
import { GLYPHS } from "../../../lib/surface/tui/glyphs.ts";
import { paint } from "../../../lib/surface/tui/tokens.ts";
import { callLine, type ToolCallText } from "../../../lib/surface/tui/tool.ts";
import { MAX_STEPS, planStepSummary } from "../doc/projections.ts";
import { overCap, stepElisionNote } from "../format.ts";
import { PLAN_TOOL, type PlanRuntime } from "../runtime.ts";
import type { PlanDetails, WritePlanDetails } from "../types.ts";
import { planRefusal } from "./refusal.ts";

/** The fields `action: "write"` reads. */
export interface WritePlanArgs {
	title?: string;
	content?: string;
	outcome?: string;
	checks?: Array<{ claim: string; run?: string }>;
	not_doing?: string[];
	alternatives?: Array<{ chose: string; over?: string; because: string }>;
	plan_path?: string;
}

/** The plan as the store keeps it: the file composed from what was passed, or the refusal. */
type Composed = { text: string; body: string } | { refusal: string };

/**
 * The schema-2 file `write` saves: the body the caller passed, plus the ledger that records what it
 * signs and who approved it. `plan-compose.ts` owns the rules — the required sections, the refusal
 * of a promise field, and the upgrade of a stored schema-1 plan — and is reached lazily because
 * registration does not need it.
 */
async function compose(
	deferred: PlanRuntime["deferred"],
	args: WritePlanArgs,
	content: string,
	previous: string | undefined,
): Promise<Composed> {
	const { composeSchemaTwo } = await deferred.planCompose.get();
	const given = [
		args.outcome === undefined ? "" : "outcome",
		args.checks === undefined ? "" : "checks",
		args.not_doing === undefined ? "" : "not_doing",
		args.alternatives === undefined ? "" : "alternatives",
	].filter((name) => name !== "");
	const composed = composeSchemaTwo({ content, previous, given, title: args.title });
	if (!composed.ok) return { refusal: composed.message };
	return { text: composed.text, body: composed.body };
}

export async function executeWrite(
	pi: ExtensionAPI,
	runtime: PlanRuntime,
	args: WritePlanArgs,
	ctx: ExtensionToolContext,
): Promise<AgentToolResult<PlanDetails>> {
	if (!runtime.isEnabled()) {
		return planRefusal("write", "Not in plan mode; call `plan` action `enter` first.");
	}
	// The one record for the two modules this action reaches — the composer of the file and the
	// sweep that keeps the store's bound after a save — so neither is deferred from here.
	const { deferred } = runtime;
	const title = args.title?.trim() ?? "";
	if (title === "") {
		return planRefusal("write", "`write` needs a title: a short name for the plan, used as the file-name slug.");
	}
	const content = args.content ?? "";
	// A refinement may patch one promise field and leave the body as it is; a first write
	// has nothing to copy a body from.
	const previous =
		args.plan_path === undefined ? undefined : (await runtime.plans.read(ctx.cwd, args.plan_path))?.content;
	try {
		const composed = await compose(deferred, args, content, previous);
		if ("refusal" in composed) return planRefusal("write", composed.refusal);
		const summary = planStepSummary(composed.body);
		if (summary.total > MAX_STEPS) {
			// Refuse before writing: a note after the fact arrives once the file exists and
			// the review has listed every step, so the overflow is already lost.
			return planRefusal(
				"write",
				`${overCap(summary.total)} Nothing was written; group the steps (one outcome each, sub-bullets for detail) and call \`plan\` action \`write\` again.`,
			);
		}
		const file = await runtime.plans.write(ctx.cwd, { title, content: composed.text, planPath: args.plan_path });
		runtime.setLastPlan(ctx, file.path);
		// A store an older version kept in the checkout was moved in by this
		// write; say so once, where the user is looking.
		const moved = runtime.plans.takeNotice();
		if (moved) ctx.ui.notify(moved, "info");
		// The store's bound is kept here, not in `plans.ts`: a saved plan must not fail because a
		// sweep did, so the pass is best-effort, bounded, and silent about itself.
		await (await deferred.prune.get()).sweepQuietly(pi, ctx.cwd, { deferred }).catch(() => undefined);
		// A refinement says where the text it replaced went: a reviewer's comment that was
		// carried to a block that moved can be checked against what she actually read.
		const kept =
			file.replaced === undefined ? "" : `, keeping the revision it replaced at ${file.replaced.relativePath}`;
		// A plan that was approved before is now out of step with the todo list, and
		// the list is only re-seeded by approving it again. Say so here, where the
		// refinement is made, instead of letting the two disagree in silence.
		const reseed =
			runtime.seeded(file.path) === undefined
				? ""
				: " This plan was approved before: its todo items are the ones that approval seeded, and approving it again replaces the steps that changed (an item you started or finished is left alone and named), and the plan is presented and signed again — a signature covers only the words it was shown.";
		return textResult(
			`Wrote the plan to ${file.relativePath}${kept}. Call \`plan\` action \`present\` with plan_path: ${file.path}${stepElisionNote(summary.elided)}${reseed}`,
			{
				action: "write",
				path: file.path,
				relativePath: file.relativePath,
				bytes: file.bytes,
			} satisfies WritePlanDetails,
		);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return planRefusal("write", `Could not write the plan: ${message}`);
	}
}

export function callWrite(args: WritePlanArgs, theme: Theme, last: unknown): ToolCallText {
	const title = args.title?.trim() ?? "";
	return callLine(theme, last, PLAN_TOOL, title === "" ? "write" : `write ${sanitizeLine(title)}`);
}

export function textWrite(details: WritePlanDetails, theme: Theme): string {
	return paint(theme, "ok", `${GLYPHS.check} Saved plan `) + paint(theme, "meta", details.relativePath);
}
