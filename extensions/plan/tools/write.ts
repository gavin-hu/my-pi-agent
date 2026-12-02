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
import { overCap, stepElisionNote } from "../format.ts";
import { PLAN_TOOL, type PlanRuntime } from "../runtime.ts";
import type { PlanPromise } from "../record.ts";
import { MAX_STEPS, planStepSummary } from "../steps.ts";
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

/** The plan as the store keeps it: the block and the body, composed from what was passed. */
interface Composed {
	text: string;
	body: string;
}

/** A field's text, trimmed; an empty one reads as not given, so a blank promise is never written. */
function word(value: string | undefined): string | undefined {
	if (value === undefined) return undefined;
	const trimmed = value.trim();
	return trimmed === "" ? undefined : trimmed;
}

/**
 * The record `write` saves: the fields it was given over the plan it is refining, or
 * over the promise derived from the body it was given.
 *
 * The imports are deferred because the block is bookkeeping the registration does not
 * need; `derive.ts` stays the bootstrap for a caller that passes only a body, and leaves
 * with the fallback.
 */
async function compose(
	args: WritePlanArgs,
	content: string,
	previous: string | undefined,
	title: string,
): Promise<Composed> {
	const { parseRecord, RECORD_VERSION, promisesHash } = await import("../record.ts");
	const { renderRecord } = await import("../record-write.ts");

	// Three callers share this: a caller passing the whole file back, a refinement naming the
	// plan it changes, and a first write. The block already on disk is the base either way, so a
	// patch keeps the fields it did not name; the body is the one just passed, or the stored one
	// when a refinement touches only the promise.
	const passed = parseRecord(content);
	const stored = previous === undefined ? undefined : parseRecord(previous);
	const base = passed.ok ? passed.record : stored?.ok === true ? stored.record : undefined;
	const body = passed.ok ? passed.body : content.trim() !== "" ? content : stored?.ok === true ? stored.body : "";

	// A first write with no promise fields is a body and a name: the outcome is the title, and
	// the person adds the checks, the exclusions and the alternatives through `write` again.
	// Nothing is read out of the body's headings — that reading is what this change deletes.
	const heading = /^#\s+(.+)$/m.exec(body)?.[1]?.trim();
	const promise: PlanPromise = base ?? {
		outcome: heading === undefined || heading === "" ? title : heading,
		checks: [],
		not_doing: [],
		alternatives: [],
	};
	// The promise this write leaves behind, which is what the approval is compared to.
	const next = {
		outcome: word(args.outcome) ?? promise.outcome,
		checks: args.checks ?? promise.checks,
		not_doing: args.not_doing ?? promise.not_doing,
		alternatives: args.alternatives ?? promise.alternatives,
	};
	const record = {
		plan: RECORD_VERSION,
		...next,
		revision: base === undefined ? 1 : base.revision + 1,
		// A refinement keeps the approval only while the promise it covers is unchanged: the
		// digest is what says so, so a step-only edit keeps it and a changed promise loses it.
		...(base?.approved === undefined || base.approved.promises !== promisesHash(next)
			? {}
			: { approved: base.approved }),
		deviations: base?.deviations ?? [],
		comments: base?.comments ?? [],
	};
	return { text: renderRecord(record, body), body };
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
	// A refinement may patch one promise field and leave the body as it is; a first write
	// has nothing to copy a body from.
	const previous =
		args.plan_path === undefined ? undefined : (await runtime.plans.read(ctx.cwd, args.plan_path))?.content;
	if (content.trim() === "" && previous === undefined) {
		return planRefusal("write", "`write` needs content: the plan's body — `## Steps` and `## Context`.");
	}
	const summary = planStepSummary(content);
	if (summary.total > MAX_STEPS) {
		// Refuse before writing: a note after the fact arrives once the file exists and
		// the review has listed every step, so the overflow is already lost.
		return planRefusal(
			"write",
			`${overCap(summary.total)} Nothing was written; group the steps (one outcome each, sub-bullets for detail) and call \`plan\` action \`write\` again.`,
		);
	}
	try {
		const composed = await compose(args, content, previous, title);
		const file = await runtime.plans.write(ctx.cwd, { title, content: composed.text, planPath: args.plan_path });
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
			`Wrote the plan to ${file.relativePath}${kept}. Call \`plan\` action \`exit\` with plan_path: ${file.path}${stepElisionNote(summary.elided)}${reseed}`,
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
