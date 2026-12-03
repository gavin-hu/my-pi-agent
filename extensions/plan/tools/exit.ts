/**
 * The `exit` action of the `plan` tool.
 *
 * It presents the saved plan for approval, then seeds the approved steps into
 * the todo list and finalizes the session goal: a `planning` goal becomes the
 * plan's own `## Goal`, and a session with no goal is given the same. The
 * review loop and the browser lifecycle belong to `review.ts`; the nested writes
 * belong to `todo-seed.ts` and the goal tool.
 */

import { basename } from "node:path";
import {
	type AgentToolResult,
	type ExtensionAPI,
	type ExtensionToolContext,
	type Theme,
	withFileMutationQueue,
} from "@earendil-works/pi-coding-agent";
import { sanitizeLine } from "../../../lib/core/text.ts";
import { mayPromote } from "../../../lib/goal/record.ts";
import { GOAL_TOOL } from "../../../lib/host/tool-names.ts";
import { failedResult, textResult } from "../../../lib/host/tool-result.ts";
import { GLYPHS } from "../../../lib/tui/glyphs.ts";
import { checkbox } from "../../../lib/tui/rows.ts";
import { expandHint, SEPARATORS } from "../../../lib/tui/glyphs.ts";
import { paint } from "../../../lib/tui/tokens.ts";
import { callLine, type ToolCallText, type WidthLine } from "../../../lib/tui/tool.ts";
import { feedbackSummary } from "../feedback.ts";
import { mergeSummary, overCap, TICK_CALL } from "../format.ts";
import { sanitizePlanText, taskMarker } from "../plan-text.ts";
import { planTitle, type StoredPlan } from "../plans.ts";
import { PLAN_TOOL, type PlanRuntime } from "../runtime.ts";
import { extractPlanSteps, MAX_STEPS, planStepSummary } from "../steps.ts";
import { readPlanDocument, type PlanDocument } from "../document.ts";
import type { PlanRecord } from "../record.ts";
import type { ExitPlanModeDetails, PlanDetails } from "../types.ts";
import type { PlanWebReview } from "../web.ts";
import { firstTextLine } from "./nested.ts";
import { planRefusal } from "./refusal.ts";
import { seededCount, seedTodos } from "./todo-seed.ts";

/** The fields `action: "exit"` reads. */
export interface ExitPlanModeArgs {
	plan_path?: string;
}

/** How the goal ended up: no action when it was already final. */
interface GoalOutcome {
	objective: string;
	/** `recorded` for a session with no goal, `promoted` for one that was planning. */
	action?: "recorded" | "promoted";
	error?: string;
}

/**
 * What approving would do to the session goal, asked both before the review — so
 * the screen can say it — and after it, so the act reads one rule.
 *
 * Approving the plan *is* the decision, so neither a `planning` goal nor a session
 * with none is asked again. A final goal (`active` or `achieved`) is the user's
 * own: approving ordinary work never rewrites it. A missing `goal` tool leaves
 * nothing to report and nothing to act on.
 *
 * The branch fold is loaded here rather than at registration: an approval is one of two
 * things in this extension that reads the goal, and the plan entry does not pay a module for
 * a verb most sessions never run.
 */
async function goalAction(pi: ExtensionAPI, ctx: ExtensionToolContext): Promise<GoalOutcome["action"]> {
	if (!pi.getAllTools().some((tool) => tool.name === GOAL_TOOL)) return undefined;
	const { lastGoal } = await import("../../../lib/goal/replay.ts");
	const current = lastGoal(ctx.sessionManager.getBranch());
	if (!mayPromote(current)) return undefined;
	return current === null ? "recorded" : "promoted";
}

/**
 * Finalise the session goal from the approved plan, when {@link goalAction} says
 * there is one to set. Recording runs through the goal tool — validation and the
 * widget stay goal's, and no model turn is spent.
 */
async function finalizeGoal(pi: ExtensionAPI, ctx: ExtensionToolContext, plan: StoredPlan): Promise<GoalOutcome> {
	const objective = planObjective(plan);
	const action = await goalAction(pi, ctx);
	if (action === undefined) return { objective };
	const outcome = await ctx.executeTool(GOAL_TOOL, { objective, status: "active" });
	return outcome.isError ? { objective, action, error: firstTextLine(outcome) } : { objective, action };
}

/** The plan's own objective: its `## Goal` section, else the `# heading`, else the slug. */
function planObjective(plan: StoredPlan): string {
	const read = readPlanDocument(plan.content);
	if (read.ok && read.document.promise.outcome !== "") return sanitizeLine(read.document.promise.outcome);
	const heading = /^ {0,3}#\s+(.+)$/m.exec(plan.content)?.[1];
	const title = heading === undefined ? "" : sanitizeLine(heading).trim();
	return title || planTitle(basename(plan.path));
}

/**
 * Write one record update into the plan file, through the queue every other writer uses.
 *
 * The store's read-modify-write helpers live behind `PlanStore`, which is what a surface holds;
 * these two verbs are the tool's, so the write comes from here and takes the same per-plan
 * queue (`withFileMutationQueue`) that a browser save does.
 */
async function writeRecord(
	file: StoredPlan,
	update: (record: PlanRecord) => PlanRecord,
	close?: { unproven: readonly number[]; at: string },
): Promise<void> {
	const { readPlanFile } = await import("../plan-file.ts");
	const read = readPlanFile(file.content);
	if (!read.ok) throw new Error(`${file.relativePath} is not a plan this build can close: ${read.error.message}`);
	let text: string;
	if (read.file.schema === 2) {
		// A schema-2 close records the answer: one fact in the ledger, rather than a checkbox and a
		// `closed` block that can disagree about the same check.
		const { renderLedger } = await import("../ledger.ts");
		if (close === undefined) throw new Error(`${file.relativePath} is a schema-2 plan; a close needs its answer`);
		text = `${read.file.body}\n\n${renderLedger({ ...read.file.ledger, closed: { at: close.at, unproven: [...close.unproven] } })}`;
	} else {
		const { renderRecord } = await import("../record-write.ts");
		text = renderRecord(update(read.file.record), read.file.body);
	}
	await withFileMutationQueue(file.path, async () => {
		const { writeAtomic } = await import("../plan-files.ts");
		writeAtomic(file.path, text);
	});
}

/**
 * The close of an approved plan: what was promised, and what the person says was proven.
 *
 * Nothing here runs a command — the plan tool has no shell — so the checks are shown with the
 * commands that would prove them and the person answers. A missed check is written as a
 * deviation with no step, and closing again replaces those notes rather than adding to them.
 */
async function closeApproved(
	ctx: ExtensionToolContext,
	file: StoredPlan,
	document: PlanDocument,
): Promise<AgentToolResult<PlanDetails>> {
	// Deferred: a close is the one action that needs the close grammar, and registration does not.
	const { closeWith } = await import("../close.ts");
	const checks = document.promise.checks;
	const total = checks.length;
	const all = await ctx.ui.confirm(
		`Close ${file.relativePath}: all ${total === 1 ? "1 check" : `${total} checks`} proven?`,
		checks
			.flatMap((check) => (check.run === undefined ? [`- ${check.claim}`] : [`- ${check.claim}`, `    $ ${check.run}`]))
			.join("\n"),
	);
	const unproven: string[] = [];
	if (!all) {
		// One question per check still unanswered, and a way to stop: a person who misses one
		// names it, and the loop ends when they say they are done.
		const done = "Done — close with what I answered";
		const remaining = [...checks.map((check) => check.claim), done];
		for (;;) {
			const pick = await ctx.ui.select("Which check was not proven?", remaining);
			// An answer that names no check still open — a dismissal, or a value the surface
			// never offered — ends the questions: the close records what was answered, and a
			// loop that accepted such an answer would ask forever.
			if (pick === undefined || pick === done || !remaining.includes(pick)) break;
			unproven.push(pick);
			remaining.splice(remaining.indexOf(pick), 1);
		}
	}

	const numbered = unproven.map((claim) => checks.findIndex((check) => check.claim === claim) + 1);
	const note = await writeRecord(file, (record) => closeWith(record, unproven), {
		unproven: numbered,
		at: new Date().toISOString(),
	})
		.then(() => undefined)
		.catch((error: unknown) => (error instanceof Error ? error.message : String(error)));
	const listing = checks
		.map((check) => `${unproven.includes(check.claim) ? "?" : GLYPHS.check} ${check.claim}`)
		.join("\n");
	const summary =
		unproven.length === 0
			? total === 1
				? "The check is marked proven."
				: `All ${total} checks are marked proven.`
			: `${unproven.length} of ${total} left unproven, recorded under the last band.`;
	return textResult(
		`Closed ${file.relativePath}. ${summary}${note === undefined ? "" : ` The plan could not be updated (${note}); the answer stands in this session.`}\n\n${listing}`,
		{
			action: "exit",
			approved: true,
			cancelled: false,
			closed: true,
			unproven,
			plan: file.content,
			planPath: file.path,
			relativePath: file.relativePath,
		} satisfies ExitPlanModeDetails,
	);
}

export async function executeExit(
	pi: ExtensionAPI,
	runtime: PlanRuntime,
	web: PlanWebReview,
	args: ExitPlanModeArgs,
	ctx: ExtensionToolContext,
	signal: AbortSignal | undefined,
): Promise<AgentToolResult<PlanDetails>> {
	const planPath = args.plan_path?.trim() ?? "";

	if (planPath === "") {
		return planRefusal("exit", "`exit` needs plan_path: the file `plan` action `write` returned.");
	}

	const file = await runtime.plans.read(ctx.cwd, planPath);
	if (!file && !runtime.isEnabled()) {
		return planRefusal("exit", "Not in plan mode; there is no plan to approve.");
	}
	if (!file) {
		return planRefusal(
			"exit",
			`No plan file at "${planPath}". Save the plan with \`plan\` action \`write\` first, then pass the returned path.`,
		);
	}

	// An approved plan is presented again at the end: that is the close, and it runs whether
	// or not plan mode is on, because the approval is what ended the mode.
	const held = readPlanDocument(file.content);
	if (held.ok && held.document.approved !== undefined) return closeApproved(ctx, file, held.document);

	if (!runtime.isEnabled()) {
		return planRefusal("exit", "Not in plan mode; there is no plan to approve.");
	}

	if (file.content.trim() === "") {
		// Nothing to approve, and approving it would finalize a goal named after the
		// file's slug. Refused here rather than on the review screen, so no surface —
		// screen, dialog, or browser page — ever offers `a` for it.
		return planRefusal(
			"exit",
			`The plan file ${file.relativePath} is empty, so there is nothing to approve. Write it with \`plan\` action \`write\` (pass plan_path to reuse that file), or leave plan mode with \`plan\` action \`cancel\`.`,
		);
	}

	const summary = planStepSummary(file.content);
	const total = summary.total;
	if (total > MAX_STEPS) {
		// A hand-edited or older plan file can still be over the cap; refuse it here
		// too, so approval never seeds a list it cannot hold in full. The refusal
		// carries the file it read, so the block still shows what was not presented.
		return failedResult(
			`Error: ${overCap(total)} It was not presented for approval; call \`plan\` action \`write\` with plan_path to group the steps, then \`exit\` again.`,
			{
				action: "exit",
				approved: false,
				plan: file.content,
				planPath: file.path,
				relativePath: file.relativePath,
			} satisfies ExitPlanModeDetails,
		);
	}

	if (!ctx.hasUI) {
		return failedResult(
			`Error: No interactive UI is available to approve the plan. It is saved at ${file.relativePath}; present it and ask the user to approve it in their reply.`,
			{
				action: "exit",
				approved: false,
				plan: file.content,
				planPath: file.path,
				relativePath: file.relativePath,
				unavailable: true,
			} satisfies ExitPlanModeDetails,
		);
	}

	// What an approval would add, asked before anyone answers: the screen names the steps it
	// seeds, not the plan's step count, so a re-approval whose items are already there drops
	// the clause instead of promising a merge it will not make.
	const seeded = await seededCount(pi, ctx, file.content, file.path, runtime.seeded(file.path));
	// One decision, however the session is attached; `review.ts` owns the loop,
	// the baseline, and closing the browser review when the turn is aborted.
	const { reviewPlan } = await import("../review-lazy.ts");
	const decision = await reviewPlan({
		ctx,
		web,
		plans: runtime.plans,
		baselines: runtime,
		plan: file,
		approval: { steps: seeded, setsGoal: (await goalAction(pi, ctx)) !== undefined },
		signal,
	});

	if (decision.action === "refine") {
		// A browser save already wrote its comments into the file; either way the
		// model revises the same plan and presents it again.
		const feedback = decision.fromBrowser
			? `The user reviewed the plan in the browser and left feedback:\n${decision.refinement}`
			: `The user asked to refine the plan: ${decision.refinement}`;
		return {
			content: [
				{
					type: "text",
					text: `${feedback}\nStay in plan mode, revise the plan (\`plan\` action \`write\`, reusing plan_path), then call \`plan\` action \`exit\` again.`,
				},
			],
			details: {
				action: "exit",
				approved: false,
				plan: decision.plan.content,
				planPath: decision.plan.path,
				relativePath: decision.plan.relativePath,
				refined: true,
				refinement: decision.refinement,
				annotations: decision.comments.length > 0 ? decision.comments : undefined,
			} satisfies ExitPlanModeDetails,
		};
	}
	if (decision.action === "keep") {
		return {
			content: [
				{ type: "text", text: "Plan not approved. Stay in plan mode, ask what to change, and revise the plan." },
			],
			details: {
				action: "exit",
				approved: false,
				plan: decision.plan.content,
				planPath: decision.plan.path,
				relativePath: decision.plan.relativePath,
			} satisfies ExitPlanModeDetails,
		};
	}
	if (decision.action === "interrupt") {
		// The reader asked for the turn to stop, not for a decision about the plan,
		// so plan mode is left as it was and nothing is written down but this block.
		// Aborting is what ends the turn; the result is the record it leaves.
		ctx.abort();
		return {
			content: [
				{
					type: "text",
					text: "The review was interrupted. Plan mode is still on, write access is still off, and the plan was not approved; nothing was recorded. Wait for the user's next message.",
				},
			],
			details: {
				action: "exit",
				approved: false,
				interrupted: true,
				plan: decision.plan.content,
				planPath: decision.plan.path,
				relativePath: decision.plan.relativePath,
			} satisfies ExitPlanModeDetails,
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
				action: "exit",
				approved: false,
				cancelled: true,
				plan: decision.plan.content,
				planPath: decision.plan.path,
				relativePath: decision.plan.relativePath,
			} satisfies ExitPlanModeDetails,
		};
	}

	// The file records what the person approved, so "this is not the plan I approved" is a
	// comparison: a refinement that changes a promise field clears the stamp, and one that
	// moves only the steps keeps it. Best-effort, after an approval that already happened.
	const stamped = await runtime.plans
		.setApproval(ctx.cwd, decision.plan.path, new Date().toISOString())
		.then(() => undefined)
		.catch((error: unknown) => (error instanceof Error ? error.message : String(error)));
	runtime.disable(ctx);
	// A plan refined and approved again seeds over the list its first approval made:
	// the items those approvals appended are the ones this one may replace.
	const previous = runtime.seeded(decision.plan.path);
	const { steps, merged, error } = await seedTodos(pi, ctx, decision.plan.content, decision.plan.path, previous);
	// The record is the items this plan owns, not the plan's steps: a step the list
	// already held is the reader's item and is never claimed, and the verification line is
	// recorded because it is seeded like a step is.
	if (error === undefined && merged !== undefined) runtime.markSeeded(decision.plan.path, merged.seeded);
	const goal = await finalizeGoal(pi, ctx, decision.plan);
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
		goal.action === undefined
			? ""
			: goal.error !== undefined
				? ` Could not ${goal.action === "recorded" ? "record" : "update"} the session goal: ${goal.error}. Use the goal tool to set it.`
				: goal.action === "recorded"
					? ` Recorded the session goal: ${goal.objective}.`
					: ` Set the session goal from the plan: ${goal.objective}.`;
	const browserNote = decision.comments.length
		? `\n\nThe user approved from the browser review with these comments:\n${feedbackSummary(decision.comments)}`
		: "";
	return {
		content: [
			{
				type: "text",
				text: `Plan approved. Plan mode is off and write access is restored. The plan file ${decision.plan.relativePath} is the source of truth; follow its steps.${stamped === undefined ? "" : ` Note: the approval could not be written into the plan (${stamped}); it stands in this session.`}${browserNote}${tail}${goalNote}${listing}`,
			},
		],
		details: {
			action: "exit",
			approved: true,
			plan: decision.plan.content,
			planPath: decision.plan.path,
			relativePath: decision.plan.relativePath,
			annotations: decision.comments.length > 0 ? decision.comments : undefined,
		} satisfies ExitPlanModeDetails,
	};
}

export function callExit(args: ExitPlanModeArgs, theme: Theme, last: unknown): ToolCallText {
	const path = args.plan_path?.trim() ?? "";
	return callLine(theme, last, PLAN_TOOL, path === "" ? "exit" : `exit ${basename(path)}`);
}

/** The exit block's parts: the lines whose identity is a path, and the plan body under them. */
export interface ExitText {
	lines: WidthLine[];
	body?: string;
}

/**
 * The exit result, split into the lines that take the width and the body that wraps under them.
 *
 * The plan's path is one token, and the result used to hand it to Pi's `Text` as a string, which
 * can only wrap — so at 40 columns the path broke mid-segment. The path is its own line and takes
 * the middle clip; the plan text below it keeps wrapping, which is what a body should do.
 */
export function exitText(details: ExitPlanModeDetails, expanded: boolean, theme: Theme): ExitText {
	const heading = details.unavailable
		? paint(theme, "warn", "No UI to approve the plan")
		: details.interrupted
			? paint(theme, "warn", "Plan review interrupted")
			: details.cancelled
				? paint(theme, "warn", "Plan mode off — plan not approved")
				: details.approved
					? paint(theme, "ok", `${GLYPHS.check} Plan approved`)
					: details.refined
						? paint(theme, "accent", "Refining the plan")
						: paint(theme, "warn", "Plan not approved");
	const planText = sanitizePlanText(details.plan);
	// An approved plan's work is its steps, and the review screen has just drawn the text: the
	// block states the count the session is now working through, and the plan itself stays one
	// expand away — so the heading carries the affordance rather than a thirteenth row.
	const counts = details.approved ? stepCounts(planText) : undefined;
	const summary =
		counts === undefined
			? ""
			: paint(
					theme,
					"meta",
					`${SEPARATORS.item}${counts.total} steps${SEPARATORS.item}${counts.done}/${counts.total} done`,
				);
	const hint = planText !== "" && !expanded ? `${paint(theme, "faint", SEPARATORS.item)}${expandHint(theme)}` : "";
	const lines: WidthLine[] = [{ text: `${heading}${summary}${hint}` }];
	if (details.refined && details.refinement) {
		lines.push({ text: paint(theme, "meta", `${GLYPHS.delegation} ${sanitizePlanText(details.refinement)}`) });
	}
	const shown = details.relativePath ?? details.planPath;
	if (shown) lines.push({ text: paint(theme, "meta", shown), clip: "middle" });
	if (!planText || !expanded) return { lines };
	return { lines, body: planBody(theme, planText) };
}

/** The steps an approved plan names, and how many the review already marked done. */
function stepCounts(plan: string): { total: number; done: number } {
	const steps = extractPlanSteps(plan);
	return { total: steps.length, done: steps.filter((step) => step.status === "completed").length };
}

/** The exit result as one string, for the callers that read text rather than a block. */
export function textExit(details: ExitPlanModeDetails, expanded: boolean, theme: Theme): string {
	const { lines, body } = exitText(details, expanded, theme);
	return [...lines.map((line) => line.text), ...(body === undefined ? [] : ["", body])].join("\n");
}

/**
 * The plan body as this block shows it: the plan's own text, with its task items
 * drawn through the review screen's `◼`/`◻` boxes.
 *
 * Line by line because the box carries its own role: one `paint` over the whole body
 * would end at the box's reset and leave the rest of that line plain.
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
