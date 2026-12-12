/**
 * The `write` action of the `plan` tool.
 *
 * The cap refusal happens before the file is written, so approval never lists a
 * step it cannot track; the store owns naming, containment, and atomicity.
 */

import type { AgentToolResult, ExtensionAPI, ExtensionToolContext, Theme } from "@earendil-works/pi-coding-agent";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { textResult } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { callLine, type ToolCallText } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { MAX_STEPS, planStepSummary } from "../doc/projections.ts";
import { overCap, stepElisionNote } from "../format.ts";
import { PLAN_TOOL, type PlanRuntime } from "../runtime.ts";
import type { PlanDetails, WritePlanDetails } from "../types.ts";
import type { NoteOutcomeClaim } from "../plan-note.ts";
import { executeEnter } from "./enter.ts";
import { planRefusal } from "./refusal.ts";

/** The fields `action: "write"` reads. */
export interface WritePlanArgs {
	title?: string;
	body?: string;
	file?: string;
	/**
	 * What became of the notes the last review carried, by the instant each was made at.
	 *
	 * The revision answered every note that asked it something, and this is where the agent says so:
	 * an outcome is a property of the note, so it is written into the ledger by the write that
	 * produced the text, and a page opened later states `applied in rev 3` without having watched the
	 * revision arrive. It is not `present`'s: a verb that only shows the plan states nothing about it.
	 */
	answers?: readonly NoteOutcomeClaim[];
}

export async function executeWrite(
	pi: ExtensionAPI,
	runtime: PlanRuntime,
	args: WritePlanArgs,
	ctx: ExtensionToolContext,
): Promise<AgentToolResult<PlanDetails>> {
	if (!runtime.isEnabled()) {
		// A verb that needs the mode is a door into it: asking to save a plan before asking to plan
		// earns the same question `enter` asks and the same document it hands back — and nothing is
		// written, so consent still comes before the first write rather than after it.
		const answer = await executeEnter(runtime, ctx);
		const advice =
			answer.details.entered === true
				? " Nothing was written: the skeleton above is the plan to fill — call `plan` action `write` again with your title and body."
				: " Nothing was written: ask the user how to continue.";
		return {
			...answer,
			content: answer.content.map((part) =>
				part.type === "text" ? { type: "text" as const, text: `${part.text}${advice}` } : part,
			),
		};
	}
	// The one record for the two modules this action reaches — the composer of the file and the
	// sweep that keeps the store's bound after a save — so neither is deferred from here.
	const { deferred } = runtime;
	const title = args.title?.trim() ?? "";
	if (title === "") {
		return planRefusal("write", "`write` needs a title: a short name for the plan, used as the file-name slug.");
	}
	const body = args.body ?? "";
	// A refinement may pass no body and keep the one on disk; a first write has nothing to copy it
	// from. `plan-compose.ts` owns the rest of the rules and is reached lazily, because registration
	// does not need it.
	const previous = args.file === undefined ? undefined : (await runtime.plans.read(ctx.cwd, args.file))?.content;
	try {
		const { composeSchemaTwo } = await deferred.planCompose.get();
		const composed = composeSchemaTwo({ content: body, previous, title: args.title });
		if (!composed.ok) return planRefusal("write", composed.message);
		const summary = planStepSummary(composed.body);
		if (summary.total > MAX_STEPS) {
			// Refuse before writing: a note after the fact arrives once the file exists and
			// the review has listed every step, so the overflow is already lost.
			return planRefusal(
				"write",
				`${overCap(summary.total)} Nothing was written; group the steps (one outcome each, sub-bullets for detail) and call \`plan\` action \`write\` again.`,
			);
		}
		const file = await runtime.plans.write(ctx.cwd, { title, content: composed.text, planPath: args.file });
		runtime.setLastPlan(ctx, file.path);
		// The notes the last review carried are answered by the revision that answered them, so the
		// ledger's half is written here rather than by `present`: a claim naming no note is named
		// back with the instants the plan holds, and the plan itself is already saved and sound.
		let answered = "";
		if (args.answers !== undefined && args.answers.length > 0) {
			try {
				await runtime.plans.saveFeedback(ctx.cwd, file.path, [], { claims: args.answers });
				answered = ` Answered ${args.answers.length} note${args.answers.length === 1 ? "" : "s"}.`;
			} catch (error) {
				answered = ` The plan was saved, but the notes were not answered: ${messageOf(error)}`;
			}
		}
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
			`Wrote the plan to ${file.relativePath}${kept}. Call \`plan\` action \`present\` with file: ${file.path}${answered}${stepElisionNote(summary.elided)}${reseed}`,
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
