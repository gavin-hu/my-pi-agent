/**
 * The `enter` action of the `plan` tool.
 *
 * It asks the person first unless `plan.enter` says `auto`, then turns the runtime's
 * enabled flag on; the tool gating and persistence belong to `runtime.ts`.
 */

import type { AgentToolResult, ExtensionAPI, ExtensionToolContext, Theme } from "@earendil-works/pi-coding-agent";
import { isRemoteTurn } from "@gavin-hu/pi-bytefly/lib/host/interaction.ts";
import { planConsent, planEnterOptions, READ_ONLY_SUMMARY } from "@gavin-hu/pi-bytefly/lib/host/mode-entry.ts";
import { failedResult, type ToolFailure } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { callLine, type ToolCallText } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { planSkeleton, skeletonNotes } from "@gavin-hu/pi-bytefly/lib/record/plans/sections.ts";
import { PLAN_APPROVAL_SENTENCE, PLAN_WRITE_INPUTS } from "../doc/verbs.ts";
import { PLAN_TOOL, type PlanRuntime } from "../runtime.ts";
import type { EnterPlanModeDetails } from "../types.ts";

/**
 * What entering answers: the order to work in, then the document to fill.
 *
 * The skeleton is the point of the answer — a writer who is told to save a plan gets the plan's
 * shape rather than a sentence describing it, and the shape is the table's, not a copy.
 */
export function enteredText(): string {
	return [
		`You are now in plan mode. Explore read-only, then ${PLAN_APPROVAL_SENTENCE}; \`write\` takes a short \`${PLAN_WRITE_INPUTS.title}\` and the markdown \`${PLAN_WRITE_INPUTS.body}\`, and \`present\` takes the returned file.`,
		`While planning, ${READ_ONLY_SUMMARY}.`,
		"The plan's sections, in the order a reviewer settles them — each line is the shape its body takes, to replace:",
		planSkeleton(),
		skeletonNotes(),
	].join("\n\n");
}

export async function executeEnter(
	pi: Pick<ExtensionAPI, "exec">,
	runtime: PlanRuntime,
	ctx: ExtensionToolContext,
): Promise<ToolFailure<EnterPlanModeDetails> | AgentToolResult<EnterPlanModeDetails>> {
	if (runtime.isEnabled()) {
		return {
			content: [{ type: "text", text: "Already in plan mode." }],
			details: { action: "enter", entered: true, already: true } satisfies EnterPlanModeDetails,
		};
	}
	// The person's standing answer, read per call so a `bytefly.json` edit lands at the next
	// `enter` rather than needing a reload, and loaded here so registration pays nothing for a
	// module only this branch reads. Ahead of the UI guard on purpose: `auto` is the one value
	// that lets a session with no interactive UI — a headless run, a subagent — plan.
	const { loadPlanConfig } = await runtime.deferred.planConfig.get();
	if (loadPlanConfig(ctx.cwd).enter === "auto") return enterNow(pi, runtime, ctx);
	// The session's own grant, which a `/resume` or a `/tree` hop after it replays: the person
	// already answered this question for this session, so it is not put again.
	if (runtime.enterAllowed()) return enterNow(pi, runtime, ctx);
	if (!ctx.hasUI) {
		return failedResult(
			"No interactive UI is available to confirm entering plan mode. Ask the user whether they want a plan.",
			{ action: "enter", entered: false, unavailable: true } satisfies EnterPlanModeDetails,
		);
	}

	const options = planEnterOptions(ctx);
	const [once, session] = options;
	const answer = await ctx.ui.select(planConsent(ctx), options);
	// Fail closed: only the two known affirmative labels enter plan mode. A dismissal,
	// the explicit No, and any free-form "Other" answer all stay in normal mode. Only
	// the session label is a grant.
	if (answer !== once && answer !== session) {
		return {
			content: [{ type: "text", text: "Stayed in normal mode. Proceed, or ask the user how to continue." }],
			details: { action: "enter", entered: false } satisfies EnterPlanModeDetails,
		};
	}
	if (answer === session) runtime.rememberEnter();
	return enterNow(pi, runtime, ctx);
}

/**
 * Turn the mode on, once something has settled that it should be: `plan.enter` said `auto`, or
 * the person answered yes.
 */
async function enterNow(
	pi: Pick<ExtensionAPI, "exec">,
	runtime: PlanRuntime,
	ctx: ExtensionToolContext,
): Promise<AgentToolResult<EnterPlanModeDetails>> {
	// One door, one rule: a consent that was given is the mode turning on. Nothing here can refuse
	// it — the board's own gate refuses a model `enter` long before this runs, and `enable` answers
	// nothing to branch on.
	runtime.enable(ctx);
	if (isRemoteTurn(ctx)) {
		// The peer UI has no footer chip; say the mode and its exit in the chat.
		ctx.ui.notify("Plan mode on — write access is off. Say “exit plan mode” to leave without approving.", "info");
	}
	// An unborn or detached tree is named as the mode opens, before the plan is written against a
	// tree that cannot make a worktree commit or carry a review branch.
	const { repoStateNoteFor } = await import("@gavin-hu/pi-bytefly/lib/record/workflow/tree.ts");
	const stateNote = await repoStateNoteFor(pi, ctx.cwd);
	const text = stateNote === undefined ? enteredText() : `${enteredText()}\n\n${stateNote}`;
	return {
		content: [{ type: "text", text }],
		details: { action: "enter", entered: true } satisfies EnterPlanModeDetails,
	};
}

export function callEnter(theme: Theme, last: unknown): ToolCallText {
	return callLine(theme, last, PLAN_TOOL, "enter");
}

export function textEnter(details: EnterPlanModeDetails, theme: Theme): string {
	if (details.unavailable) return paint(theme, "warn", "No UI to confirm plan mode");
	if (details.already) return paint(theme, "meta", "Already in plan mode");
	// Entering states nothing here: the session status line already says plan mode is on, and
	// a second copy under the call line is the one row a block does not spend (#742).
	if (details.entered) return "";
	return paint(theme, "meta", "Stayed in normal mode");
}
