/**
 * The `present` action of the `plan` tool: the ask.
 *
 * It reads the saved plan back and shows it — the review screen in the TUI, a dialog or the browser
 * page elsewhere. Four answers leave the session as they found it or end the mode: refine, keep,
 * interrupt, exit. The fifth, approve, is the person's answer that the sign is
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
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { visibleWidth } from "@earendil-works/pi-tui";
import { failedResult, textResult } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import { cells } from "@gavin-hu/pi-bytefly/lib/surface/tui/fit.ts";
import { expandHint, GLYPHS, SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { briefNotes } from "../doc/notes.ts";
import { checkbox } from "@gavin-hu/pi-bytefly/lib/surface/tui/rows.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { callLine, type ToolCallText, type WidthLine } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { sanitizePlanText, taskMarker } from "../doc/digest.ts";
import { extractPlanSteps, judgedClaimTexts, MAX_STEPS, planStepSummary, setStepStatuses } from "../doc/projections.ts";
import { overCap, setsGoal } from "../format.ts";
import { PLAN_TOOL, type PlanRuntime } from "../runtime.ts";
import type { PlanDetails, PresentDetails } from "../types.ts";
import type { PlanWebReview } from "../web.ts";
import { planRefusal } from "./refusal.ts";
import { completedSteps, seededCount } from "./todo-seed.ts";

/** The fields `action: "present"` reads. */
export interface PresentPlanArgs {
	file?: string;
}

/** One of the two verbs' results: one block, drawn for whichever verb answered. */
export type VerdictDetails = PresentDetails;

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
	const planPath = args.file?.trim() ?? "";

	if (planPath === "") {
		return planRefusal("present", "`present` needs file: the file `plan` action `write` returned.");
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
			`The plan file ${file.relativePath} is empty, so there is nothing to present. Write it with \`plan\` action \`write\` (pass file to reuse that file), or leave plan mode with \`plan\` action \`exit\`.`,
		);
	}

	const total = planStepSummary(file.content).total;
	if (total > MAX_STEPS) {
		// A hand-edited or older plan file can still be over the cap; refuse it here too, so the
		// review never seeds a list it cannot hold in full. The refusal carries the file it read.
		return failedResult(
			`Error: ${overCap(total)} It was not presented; call \`plan\` action \`write\` with file to group the steps, then \`present\` again.`,
			{
				action: "present",
				refusal: { reason: "over-cap", message: overCap(total) },
				plan: file.content,
				planPath: file.path,
				relativePath: file.relativePath,
			} satisfies PresentDetails,
		);
	}

	if (!ctx.hasUI) {
		return failedResult(
			`Error: No interactive UI is available to review the plan. It is saved at ${file.relativePath}. No approval can be recorded from this session: ask the user what they want, then leave plan mode with \`plan\` action \`exit\` — the file stays — or present it from a session with a UI.`,
			{
				action: "present",
				refusal: {
					reason: "no-ui",
					message: `No interactive UI is available to review the plan. It is saved at ${file.relativePath}.`,
				},
				plan: file.content,
				planPath: file.path,
				relativePath: file.relativePath,
			} satisfies PresentDetails,
		);
	}

	// What became of the notes the last review carried is `write`'s, not this verb's: a display of the
	// plan the store holds states nothing about it, and the revision that answered a note is the write
	// that produced it. This verb shows what is there.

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
	const judged = judgedClaimTexts(file.content).length;
	const { reviewPlan } = await import("../review-lazy.ts");
	const decision = await reviewPlan({
		ctx,
		web,
		plans: runtime.plans,
		baselines: runtime,
		plan: file,
		approval: { steps: seeded, judged, setsGoal: setsGoal(pi) },
		surfaceFor: (path) => runtime.reviewSurfaceFor(path),
		rememberSurface: (path, surface) => runtime.rememberReviewSurface(path, surface),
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
					text: `${feedback}\nStay in plan mode, revise the plan (\`plan\` action \`write\`, reusing file), then call \`plan\` action \`present\` again.`,
				},
			],
			details: {
				action: "present",
				answer: "refined",
				plan: decision.plan.content,
				planPath: decision.plan.path,
				relativePath: decision.plan.relativePath,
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
				answer: "kept",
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
				answer: "interrupted",
				plan: decision.plan.content,
				planPath: decision.plan.path,
				relativePath: decision.plan.relativePath,
			} satisfies PresentDetails,
		};
	}
	if (decision.action === "exit") {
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
				answer: "cancelled",
				plan: decision.plan.content,
				planPath: decision.plan.path,
				relativePath: decision.plan.relativePath,
			} satisfies PresentDetails,
		};
	}

	// The person approved, and that answer *is* the fact this verb signs: there is no second call,
	// because a signature that needed one would describe an answer already given, and a plan could
	// move between the two. The words shown are the words stamped.
	// The sign is loaded here rather than at registration: a signed review is the one path that
	// seeds a todo list and sets a goal, and the module a session that only plans never pays for.
	const { signApproved } = await import("./sign.ts");
	const signed = await signApproved(pi, runtime, ctx, decision.plan);
	const browserNote = decision.notes.length
		? `\n\nThe user approved the plan with these notes:\n${briefNotes(decision.notes)}`
		: "";
	return textResult(`${signed.summary}${browserNote}`, {
		action: "present",
		answer: "approved",
		signed: true,
		plan: signed.plan.content,
		planPath: signed.plan.path,
		relativePath: signed.plan.relativePath,
		notes: decision.notes.length > 0 ? decision.notes : undefined,
		...(decision.published === undefined ? {} : { published: decision.published }),
	} satisfies PresentDetails);
}

/** The verdict block's heading, one per state a call can report. */
export function headingOf(details: VerdictDetails, theme: Theme): string {
	if (details.signed === true) return paint(theme, "ok", `${GLYPHS.check} Plan approved`);
	if (details.refusal?.reason === "no-ui") return paint(theme, "warn", "No UI to present the plan");
	if (details.answer === "interrupted") return paint(theme, "warn", "Plan review interrupted");
	if (details.answer === "cancelled") return paint(theme, "warn", "Plan mode off — plan not approved");
	if (details.refusal?.reason === "over-cap") return paint(theme, "warn", "Plan over the step cap");
	if (details.answer === "refined") return paint(theme, "accent", "Refining the plan");
	return paint(theme, "warn", "Plan not approved");
}

/**
 * The verdict block built at the drawn width: its caption, facts, and expanded plan body.
 *
 * The heading row keeps the expand hint and drops whole summary cells through `cells`; the path is
 * one token and takes the middle clip; prose lines — a refinement, the published notice, and the
 * plan body — wrap, while the heading row clips.
 */
export function verdictText(details: VerdictDetails, expanded: boolean, theme: Theme, width: number): WidthLine[] {
	// The steps are counted for the signature's block, which is the one state that reports a plan the
	// person is about to run: an ask that was refused or refined has no list to count.
	const counts = details.signed === true ? countsOf(details.plan) : undefined;
	const parts: string[] = [headingOf(details, theme)];
	if (counts !== undefined) {
		parts.push(paint(theme, "meta", `${counts.total} steps${SEPARATORS.item}${counts.done}/${counts.total} done`));
	}
	const planText = sanitizePlanText(details.plan);
	const hint = planText !== "" && !expanded ? `${paint(theme, "faint", SEPARATORS.item)}${expandHint(theme)}` : "";
	const room = Math.max(1, width - visibleWidth(hint));
	const heading = cells(parts, room, {
		align: "drop",
		separator: paint(theme, "meta", SEPARATORS.item),
		overflow: paint(theme, "faint", "…"),
	});
	const lines: WidthLine[] = [{ text: `${heading}${hint}` }];
	// There is no "call approve next" row any more: the answer the person gave here *is* the
	// signature, so a hint naming a second verb would be an instruction to do what already happened.
	if (details.action === "present" && details.published !== undefined) {
		lines.push({
			text: paint(theme, "meta", `rev ${details.published.rev} published to ${sanitizeLine(details.published.url)}`),
			fold: "wrap",
		});
	}
	if (details.action === "present" && details.answer === "refined" && details.refinement) {
		// A multi-line direction is drawn one row per line, each wrapping at the width.
		for (const [index, line] of sanitizePlanText(details.refinement).split("\n").entries()) {
			lines.push({
				text: paint(theme, "meta", `${index === 0 ? `${GLYPHS.delegation} ` : "  "}${line}`),
				fold: "wrap",
			});
		}
	}
	const shown = details.relativePath ?? details.planPath;
	if (shown) lines.push({ text: paint(theme, "meta", sanitizeLine(shown)), clip: "middle" });
	if (!planText || !expanded) return lines;
	return [...lines, ...planBodyLines(theme, planText)];
}

/** The count line an approved plan's verdict carries. */
function countsOf(plan: string): { total: number; done: number } {
	const steps = extractPlanSteps(plan);
	return { total: steps.length, done: steps.filter((step) => step.status === "completed").length };
}

/** The verdict block as one string, for the callers that read text rather than a block. */
export function textOf(details: VerdictDetails, expanded: boolean, theme: Theme): string {
	return verdictText(details, expanded, theme, 200)
		.map((line) => line.text)
		.join("\n");
}

/**
 * The plan body as the verdict shows it: the plan's own text, with its task items drawn through the
 * review screen's `◼`/`◻` boxes.
 *
 * Line by line because the box carries its own role: one `paint` over the whole body would end at
 * the box's reset and leave the rest of that line plain. Each line is prose, so it wraps at width.
 */
function planBodyLines(theme: Theme, body: string): WidthLine[] {
	return body.split("\n").map((line): WidthLine => {
		const marker = taskMarker(line);
		if (marker === null) return { text: paint(theme, "toolOutput", line), fold: "wrap" };
		const pre = paint(theme, "toolOutput", marker.pre);
		const post = paint(theme, "toolOutput", marker.post);
		return { text: `${pre}${checkbox(theme, marker.checked)}${post}`, fold: "wrap" };
	});
}

export function callPresent(args: PresentPlanArgs, theme: Theme, last: unknown, complete = true): ToolCallText {
	const path = args.file?.trim() ?? "";
	const subject = path === "" ? "present" : `present ${complete ? basename(path) : path}`;
	return callLine(theme, last, PLAN_TOOL, subject);
}
