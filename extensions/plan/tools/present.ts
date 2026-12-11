/**
 * The `present` action of the `plan` tool: the ask.
 *
 * It reads the saved plan back and shows it — the review screen in the TUI, a dialog or the browser
 * page elsewhere. Four answers leave the session as they found it or end the mode: refine, keep,
 * interrupt, cancel. The fifth, approve, is the person's answer that the sign is
 * owed, and this action only *records* that answer — `approve` is the verb that stamps it.
 *
 * Two facts, two verbs. An approval used to be one call that asked, stamped, seeded and set the
 * goal, and a second call on the same file ran a per-check close instead — a done-gate of its own.
 * The close belongs to the card now: a landing publishes `CARD_LANDED`, and the plan stamps its own
 * ledger from it (`lib/host/events.ts`). What is left here is the ask, and the sign it owes.
 *
 * The one thing the ask writes is what became of the notes the last review carried: `outcomes` names
 * each note the revision answered, and it lands in the ledger before any surface shows the plan — so
 * a page opened later states `applied in rev 3` from the record, not from having watched it arrive.
 * The block both verbs draw lives here rather than in two files: the sign shows the same document
 * and the same path, and one drawing is one answer to what a verdict looks like.
 */

import { basename } from "node:path";
import type { AgentToolResult, ExtensionAPI, ExtensionToolContext, Theme } from "@earendil-works/pi-coding-agent";
import { GOAL_TOOL } from "../../../lib/host/tool-names.ts";
import { failedResult, textResult } from "../../../lib/host/tool-result.ts";
import { expandHint, GLYPHS, SEPARATORS } from "../../../lib/surface/tui/glyphs.ts";
import { briefNotes } from "../doc/notes.ts";
import { checkbox } from "../../../lib/surface/tui/rows.ts";
import { paint } from "../../../lib/surface/tui/tokens.ts";
import { callLine, type ToolCallText, type WidthLine } from "../../../lib/surface/tui/tool.ts";
import { sanitizePlanText, taskMarker } from "../doc/digest.ts";
import { extractPlanSteps, MAX_STEPS, planStepSummary, setStepStatuses } from "../doc/projections.ts";
import { overCap } from "../format.ts";
import { PLAN_TOOL, type PlanRuntime } from "../runtime.ts";
import type { ApproveDetails, PlanDetails, PresentDetails } from "../types.ts";
import type { NoteOutcomeClaim } from "../plan-note.ts";
import { messageOf } from "../../../lib/base/errors.ts";
import type { PlanWebReview } from "../web.ts";
import type { ApprovePlanArgs } from "./approve.ts";
import { planRefusal } from "./refusal.ts";
import { completedSteps, seededCount } from "./todo-seed.ts";

/** The fields `action: "present"` reads. */
export interface PresentPlanArgs {
	plan_path?: string;
	/**
	 * What became of the notes the last review carried, by the instant each was made at.
	 *
	 * The revision answered every note that asked it something, and this is where the agent says so: an
	 * outcome is a property of the note, so it is written into the ledger before the plan is shown, and
	 * a page opened later states `applied in rev 3` without having watched the revision arrive.
	 */
	outcomes?: readonly NoteOutcomeClaim[];
}

/** One of the two verbs' results: one block, drawn for whichever verb answered. */
export type VerdictDetails = PresentDetails | ApproveDetails;

/**
 * Show the saved plan and take the person's answer.
 *
 * Every refusal here is the ask's own: a plan that cannot be read cannot be shown, one over the
 * step cap cannot be seeded whole, and no interactive UI means there is nobody to ask. An approval
 * already written into the file is not a refusal — a refinement clears the stamp, and a plan that
 * carries one may still be presented again, which is what a second review of a file is.
 */
export async function executePresent(
	pi: ExtensionAPI,
	runtime: PlanRuntime,
	web: PlanWebReview,
	args: PresentPlanArgs,
	ctx: ExtensionToolContext,
	signal: AbortSignal | undefined,
): Promise<AgentToolResult<PlanDetails>> {
	const planPath = args.plan_path?.trim() ?? "";

	if (planPath === "") {
		return planRefusal("present", "`present` needs plan_path: the file `plan` action `write` returned.");
	}

	let file = await runtime.plans.read(ctx.cwd, planPath);
	if (!file && !runtime.isEnabled()) {
		return planRefusal("present", "Not in plan mode; there is no plan to present.");
	}
	if (!file) {
		return planRefusal(
			"present",
			`No plan file at "${planPath}". Save the plan with \`plan\` action \`write\` first, then pass the returned path.`,
		);
	}
	if (!runtime.isEnabled()) {
		return planRefusal("present", "Not in plan mode; there is no plan to present.");
	}
	if (file.content.trim() === "") {
		// Nothing to show, and approving it would finalize a goal named after the file's slug.
		// Refused here rather than on the review screen, so no surface ever offers `a` for it.
		return planRefusal(
			"present",
			`The plan file ${file.relativePath} is empty, so there is nothing to present. Write it with \`plan\` action \`write\` (pass plan_path to reuse that file), or leave plan mode with \`plan\` action \`cancel\`.`,
		);
	}

	const total = planStepSummary(file.content).total;
	if (total > MAX_STEPS) {
		// A hand-edited or older plan file can still be over the cap; refuse it here too, so the
		// review never seeds a list it cannot hold in full. The refusal carries the file it read.
		return failedResult(
			`Error: ${overCap(total)} It was not presented; call \`plan\` action \`write\` with plan_path to group the steps, then \`present\` again.`,
			{
				action: "present",
				approved: false,
				plan: file.content,
				planPath: file.path,
				relativePath: file.relativePath,
			} satisfies PresentDetails,
		);
	}

	if (!ctx.hasUI) {
		return failedResult(
			`Error: No interactive UI is available to review the plan. It is saved at ${file.relativePath}. No approval can be recorded from this session: ask the user what they want, then leave plan mode with \`plan\` action \`cancel\` — the file stays — or present it from a session with a UI.`,
			{
				action: "present",
				approved: false,
				plan: file.content,
				planPath: file.path,
				relativePath: file.relativePath,
				unavailable: true,
			} satisfies PresentDetails,
		);
	}

	// What became of the notes the last review carried, written before anything is shown: the page this
	// ask opens, or publishes into, then states it from the ledger rather than from memory of a revision
	// arriving. A store with no door for it is a double, and is told so instead of being reported as a
	// write that never happened.
	if (args.outcomes !== undefined && args.outcomes.length > 0) {
		try {
			// No list: the outcomes answer the plan's own notes, and the store writes the ledger's half.
			file = await runtime.plans.saveFeedback(ctx.cwd, file.path, [], { claims: args.outcomes });
		} catch (error) {
			// A claim that names no note, or two, is the caller's to fix and leaves the plan untouched.
			return planRefusal("present", messageOf(error));
		}
	}

	// What an approval would add, asked before anyone answers: the screen names the steps it seeds,
	// not the plan's step count, so a plan whose items are already there drops the clause instead of
	// promising a merge it will not make.
	const seeded = await seededCount(pi, ctx, file.content, file.path, runtime.seeded(file.path));
	// The review draws the plan's steps with the todo rows' progress over them; the decision still
	// returns the file, so the baseline and the seed never read this copy.
	const done = await completedSteps(ctx, file.path);
	const display =
		done.length === 0
			? undefined
			: setStepStatuses(
					file.content,
					done.map((step) => ({ step, status: "completed" as const })),
				);
	const { reviewPlan } = await import("../review-lazy.ts");
	const decision = await reviewPlan({
		ctx,
		web,
		plans: runtime.plans,
		baselines: runtime,
		plan: file,
		approval: { steps: seeded, setsGoal: setsGoal(pi) },
		...(display === undefined ? {} : { display }),
		signal,
	});

	if (decision.action === "refine") {
		// Two shapes, one channel: a round carrying a direction is an instruction to rewrite, and a round
		// of notes alone is a list to answer. The model is told which it was handed, so a notes-only round
		// still reads as an ask instead of a bug report with no instruction in it.
		const feedback = decision.direction
			? `The user asked to refine the plan:\n${decision.refinement}`
			: `The user left notes on the plan and asks for the revision they describe:\n${decision.refinement}`;
		return {
			content: [
				{
					type: "text",
					text: `${feedback}\nStay in plan mode, revise the plan (\`plan\` action \`write\`, reusing plan_path), then call \`plan\` action \`present\` again.`,
				},
			],
			details: {
				action: "present",
				approved: false,
				plan: decision.plan.content,
				planPath: decision.plan.path,
				relativePath: decision.plan.relativePath,
				refined: true,
				refinement: decision.refinement,
				notes: decision.notes.length > 0 ? decision.notes : undefined,
				...(decision.published === undefined ? {} : { published: decision.published }),
			} satisfies PresentDetails,
		};
	}
	if (decision.action === "keep") {
		return {
			content: [
				{ type: "text", text: "Plan not approved. Stay in plan mode, ask what to change, and revise the plan." },
			],
			details: {
				action: "present",
				approved: false,
				plan: decision.plan.content,
				planPath: decision.plan.path,
				relativePath: decision.plan.relativePath,
			} satisfies PresentDetails,
		};
	}
	if (decision.action === "interrupt") {
		// The reader asked for the turn to stop, not for a decision about the plan, so plan mode is
		// left as it was and nothing is written down but this block. Aborting ends the turn.
		ctx.abort();
		return {
			content: [
				{
					type: "text",
					text: "The review was interrupted. Plan mode is still on, write access is still off, and the plan was not approved; nothing was recorded. Wait for the user's next message.",
				},
			],
			details: {
				action: "present",
				approved: false,
				plan: decision.plan.content,
				planPath: decision.plan.path,
				relativePath: decision.plan.relativePath,
				interrupted: true,
			} satisfies PresentDetails,
		};
	}
	if (decision.action === "cancel") {
		runtime.disable(ctx);
		const shown = decision.plan.relativePath;
		return {
			content: [
				{
					type: "text",
					text:
						"Plan mode is off and write access is restored. The plan was not approved and no steps were recorded. " +
						`The plan file ${shown} remains if the user wants to review it later.`,
				},
			],
			details: {
				action: "present",
				approved: false,
				plan: decision.plan.content,
				planPath: decision.plan.path,
				relativePath: decision.plan.relativePath,
				cancelled: true,
			} satisfies PresentDetails,
		};
	}

	// The person approved, and that answer *is* the fact this verb records: the words they read, by
	// section digest, on this branch. `approve` refuses without it, so a session that never showed
	// the plan cannot sign one — and a plan edited after the answer no longer matches it.
	runtime.markPresented(decision.plan.path, decision.plan.content);
	const browserNote = decision.notes.length
		? `\n\nThe user approved the plan on the review page with these notes:\n${briefNotes(decision.notes)}`
		: "";
	return textResult(
		`The user approved the plan ${decision.plan.relativePath}. Nothing is written yet: that approval is a fact this session recorded, and \`approve\` is the verb that signs the file, ends plan mode, records the steps and sets the goal. Call \`plan\` action \`approve\` with the same plan_path. If the plan changes first, present it again — a signature covers only the words it was shown.${browserNote}`,
		{
			action: "present",
			approved: true,
			signOwed: true,
			plan: decision.plan.content,
			planPath: decision.plan.path,
			relativePath: decision.plan.relativePath,
			notes: decision.notes.length > 0 ? decision.notes : undefined,
			...(decision.published === undefined ? {} : { published: decision.published }),
		} satisfies PresentDetails,
	);
}

/** Whether an approval sets the session goal at all: the goal extension is loaded; the sign owns the write. */
export function setsGoal(pi: ExtensionAPI): boolean {
	return pi.getAllTools().some((tool) => tool.name === GOAL_TOOL);
}

/** The verdict block's heading, one per state a call can report. */
export function headingOf(details: VerdictDetails, theme: Theme): string {
	if (details.action === "approve") return paint(theme, "ok", `${GLYPHS.check} Plan approved`);
	if (details.unavailable) return paint(theme, "warn", "No UI to present the plan");
	if (details.interrupted) return paint(theme, "warn", "Plan review interrupted");
	if (details.cancelled) return paint(theme, "warn", "Plan mode off — plan not approved");
	if (details.approved) return paint(theme, "ok", `${GLYPHS.check} Approved — the sign is owed`);
	if (details.refined) return paint(theme, "accent", "Refining the plan");
	return paint(theme, "warn", "Plan not approved");
}

/** The verdict as the lines that take the width, and the body that wraps under them. */
export interface VerdictText {
	lines: WidthLine[];
	body?: string;
}

/**
 * The verdict block, split into the lines that take the width and the body that wraps under them.
 *
 * The plan's path is one token and takes the middle clip; the plan text below it keeps wrapping,
 * which is what a body should do.
 */
export function verdictText(details: VerdictDetails, expanded: boolean, theme: Theme): VerdictText {
	const counts = details.action === "approve" ? countsOf(details.plan) : undefined;
	const summary =
		counts === undefined
			? ""
			: paint(
					theme,
					"meta",
					`${SEPARATORS.item}${counts.total} steps${SEPARATORS.item}${counts.done}/${counts.total} done`,
				);
	const planText = sanitizePlanText(details.plan);
	const hint = planText !== "" && !expanded ? `${paint(theme, "faint", SEPARATORS.item)}${expandHint(theme)}` : "";
	const lines: WidthLine[] = [{ text: `${headingOf(details, theme)}${summary}${hint}` }];
	if (details.action === "present" && details.approved) {
		const name = basename(details.relativePath ?? details.planPath ?? "");
		lines.push({ text: paint(theme, "meta", `${GLYPHS.delegation} plan approve ${name}`) });
	}
	if (details.action === "present" && details.published !== undefined) {
		lines.push({
			text: paint(theme, "meta", `rev ${details.published.rev} published to ${details.published.url}`),
		});
	}
	if (details.action === "present" && details.refined && details.refinement) {
		lines.push({ text: paint(theme, "meta", `${GLYPHS.delegation} ${sanitizePlanText(details.refinement)}`) });
	}
	const shown = details.relativePath ?? details.planPath;
	if (shown) lines.push({ text: paint(theme, "meta", shown), clip: "middle" });
	if (!planText || !expanded) return { lines };
	return { lines, body: planBody(theme, planText) };
}

/** The count line an approved plan's verdict carries. */
function countsOf(plan: string): { total: number; done: number } {
	const steps = extractPlanSteps(plan);
	return { total: steps.length, done: steps.filter((step) => step.status === "completed").length };
}

/** The verdict block as one string, for the callers that read text rather than a block. */
export function textOf(details: VerdictDetails, expanded: boolean, theme: Theme): string {
	const { lines, body } = verdictText(details, expanded, theme);
	return [...lines.map((line) => line.text), ...(body === undefined ? [] : ["", body])].join("\n");
}

/**
 * The plan body as the verdict shows it: the plan's own text, with its task items drawn through the
 * review screen's `◼`/`◻` boxes.
 *
 * Line by line because the box carries its own role: one `paint` over the whole body would end at
 * the box's reset and leave the rest of that line plain.
 */
function planBody(theme: Theme, body: string): string {
	return body
		.split("\n")
		.map((line) => {
			const marker = taskMarker(line);
			if (marker === null) return paint(theme, "toolOutput", line);
			const pre = paint(theme, "toolOutput", marker.pre);
			const post = paint(theme, "toolOutput", marker.post);
			return `${pre}${checkbox(theme, marker.checked)}${post}`;
		})
		.join("\n");
}

export function callPresent(args: PresentPlanArgs, theme: Theme, last: unknown): ToolCallText {
	const path = args.plan_path?.trim() ?? "";
	return callLine(theme, last, PLAN_TOOL, path === "" ? "present" : `present ${basename(path)}`);
}

/**
 * The sign's call line, drawn here with the ask's: both verbs answer about the same file, and one
 * module's drawing is what keeps a verb registered without loading the work it does.
 */
export function callApprove(args: ApprovePlanArgs, theme: Theme, last: unknown): ToolCallText {
	const path = args.plan_path?.trim() ?? "";
	const name = path === "" ? "" : ` ${basename(path)}`;
	return callLine(theme, last, PLAN_TOOL, `approve${name}`);
}
