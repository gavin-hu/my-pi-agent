/**
 * The `write` action of the `plan` tool.
 *
 * The cap refusal happens before the file is written, so approval never lists a
 * step it cannot track; the store owns naming, containment, and atomicity.
 */

import type { AgentToolResult, ExtensionAPI, ExtensionToolContext, Theme } from "@earendil-works/pi-coding-agent";
import { sanitizeLine } from "../../../lib/core/text.ts";
import { textResult } from "../../../lib/host/tool-result.ts";
import { GLYPHS } from "../../../lib/tui/glyphs.ts";
import { paint } from "../../../lib/tui/tokens.ts";
import { callLine, type ToolCallText } from "../../../lib/tui/tool.ts";
import { overCap, stepElisionNote, stepsSourceNote } from "../format.ts";
import { PLAN_TOOL, type PlanRuntime } from "../runtime.ts";
import { MAX_STEPS, planStepSummary } from "../steps.ts";
import type { PlanDetails, WritePlanDetails } from "../types.ts";
import { planRefusal } from "./refusal.ts";

/** The fields `action: "write"` reads. */
export interface WritePlanArgs {
	title?: string;
	content?: string;
	plan_path?: string;
}

/**
 * The plan as the store keeps it: the block the caller wrote, or one derived from the
 * headings a caller still writes.
 *
 * Dual-write, and temporary: while `write` takes a whole markdown document, a plan
 * with no block gets one derived from its own `Goal`, `Verification` and `Rejected`
 * bullets, so every file on disk has a promise the readers can move onto. Both imports
 * are deferred because this path is what the refactor deletes; once `write` takes the
 * promise fields, nothing loads `derive.ts` and `record.ts` is reached from the reader.
 */
async function withBlock(content: string): Promise<string> {
	const { parseRecord, RECORD_VERSION } = await import("../record.ts");
	if (parseRecord(content).ok) return content;
	const { derivePromises } = await import("../derive.ts");
	const { renderRecord } = await import("../record-write.ts");
	return renderRecord(
		{ plan: RECORD_VERSION, ...derivePromises(content), revision: 1, deviations: [], comments: [] },
		content,
	);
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
	const title = args.title?.trim() ?? "";
	if (title === "") {
		return planRefusal("write", "`write` needs a title: a short name for the plan, used as the file-name slug.");
	}
	const content = args.content ?? "";
	if (content.trim() === "") {
		return planRefusal("write", "`write` needs content: the complete plan as markdown in the documented outline.");
	}
	const summary = planStepSummary(content);
	if (summary.total > MAX_STEPS) {
		// Refuse before writing: a note after the fact arrives once the file exists and
		// the review has listed every step, so the overflow is already lost.
		return planRefusal(
			"write",
			`${overCap(summary.total)}${stepsSourceNote(summary.hasStepsSection, summary.total)} Nothing was written; group the steps (one outcome each, sub-bullets for detail) and call \`plan\` action \`write\` again.`,
		);
	}
	try {
		const file = await runtime.plans.write(ctx.cwd, { title, content: await withBlock(content), planPath: args.plan_path });
		runtime.setLastPlan(ctx, file.path);
		// A store an older version kept in the checkout was moved in by this
		// write; say so once, where the user is looking.
		const moved = runtime.plans.takeNotice();
		if (moved) ctx.ui.notify(moved, "info");
		// The store's bound is kept here, not in `plans.ts`: a saved plan must not fail because a
		// sweep did, so the pass is best-effort, bounded, and silent about itself.
		await (await import("../prune.ts")).sweepQuietly(pi, ctx.cwd).catch(() => undefined);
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
				: " This plan was approved before: its todo items are the ones that approval seeded, and approving it again replaces the steps that changed (an item you started or finished is left alone and named).";
		return textResult(
			`Wrote the plan to ${file.relativePath}${kept}. Call \`plan\` action \`exit\` with plan_path: ${file.path}${stepElisionNote(summary.elided)}${stepsSourceNote(summary.hasStepsSection, summary.total)}${reseed}`,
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
