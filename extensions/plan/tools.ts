/**
 * Model-facing registration for the `plan` tool.
 *
 * One tool with five actions, like `board` and `memory`: `enter` asks the user to
 * plan before touching code, `write` saves the plan artifact in the plans
 * directory and returns its path, `present` reads that file back and shows it for
 * review, `approve` signs the plan the person approved, and `cancel` leaves planning
 * without approving, so a phone user is never trapped in read-only mode.
 *
 * `present` shows the plan through `review.ts` (a scrollable review screen in the
 * TUI, a select dialog elsewhere) and writes nothing; the person's approving answer is
 * recorded on the branch, and `approve` is the only verb that signs it — stamping the
 * ledger, seeding the `todo` tool through `ctx.executeTool` and setting the goal. The
 * file is the source of truth: the model executes from it.
 *
 * Each action lives in `tools/`: its execute handler and the block it draws stay
 * together, and the approval-time helpers they share live next to them. This
 * module only composes them, in the order the description names them.
 *
 * Without an interactive UI the actions that need one (`enter` under `plan.enter: "manual"`,
 * `present`) fail with an actionable message instead of deciding for the user.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { StringEnum } from "../../lib/kernel/host/tool-schema.ts";
import { paint } from "../../lib/surface/tui/tokens.ts";
import {
	callLine,
	detailsOrLine,
	messageText,
	reuseLines,
	reuseText,
	toolDetails,
} from "../../lib/surface/tui/tool.ts";
import { contractSentence, REQUIRED_SECTIONS } from "./doc/contract.ts";
import { MAX_STEPS } from "./doc/projections.ts";
import { PLAN_ACTIONS, PLAN_FIELDS, PLAN_TOOL, type PlanAction, type PlanRuntime } from "./runtime.ts";
import { callCancel, executeCancel, textCancel } from "./tools/cancel.ts";
import { callEnter, executeEnter, textEnter } from "./tools/enter.ts";
import { callApprove, callPresent, executePresent, verdictText } from "./tools/present.ts";
import { planRefusal } from "./tools/refusal.ts";
import { callWrite, executeWrite, textWrite } from "./tools/write.ts";
import type { PlanDetails } from "./types.ts";
import { createLazyPlanWebReview, NO_SERVER_DEPS } from "./web/web-lazy.ts";

import type { PlanWebReview } from "./web.ts";

export const PlanParams = Type.Object({
	action: StringEnum(PLAN_ACTIONS, {
		description:
			"`enter` asks to plan, `write` saves the plan file, `present` shows it for review, `approve` signs it, `cancel` leaves without approving.",
	}),
	title: Type.Optional(
		Type.String({
			description: '`write`: required. Short title for the plan, used as the file-name slug, e.g. "Add rate limiting".',
		}),
	),
	content: Type.Optional(
		Type.String({
			// The `plan_path` field's own description already says that naming it refines that file,
			// so this field states the body it takes and nothing about the write it feeds.
			description: `\`write\`: the plan's body — ${REQUIRED_SECTIONS.map((title) => `\`## ${title}\``).join(", ")}.`,
		}),
	),
	outcome: Type.Optional(
		Type.String({
			description: "`write`: refused — the promise is the sections. Write `## Outcome`.",
		}),
	),
	checks: Type.Optional(
		Type.Array(
			Type.Object({
				claim: Type.String({ description: "How a person would know it is done, in their words." }),
				run: Type.Optional(
					Type.String({ description: "The command that shows it, when one can. Omitted: judged at the close." }),
				),
			}),
			{
				minItems: 1,
				maxItems: 20,
				description: "`write`: refused — write `## Verification` instead.",
			},
		),
	),
	not_doing: Type.Optional(
		Type.Array(Type.String(), {
			minItems: 1,
			maxItems: 20,
			description: "`write`: refused — the promise is the sections. Write `## Not doing`.",
		}),
	),
	alternatives: Type.Optional(
		Type.Array(
			Type.Object({
				chose: Type.String({ description: "The approach taken." }),
				over: Type.Optional(Type.String({ description: "The one it was chosen over, when there was one." })),
				because: Type.String({ description: "Why — the sentence a reviewer would ask for." }),
			}),
			{
				minItems: 1,
				maxItems: 10,
				description: "`write`: refused — write the sections. `## Context` holds what else was on the table.",
			},
		),
	),
	plan_path: Type.Optional(
		Type.String({
			description:
				"The plan file, as `write` returned it. `write`: refine that file instead of creating a new one. `present` and `approve`: required.",
		}),
	),
});

export const DESCRIPTION =
	"Plan mode and the plan file it is built around, in one tool. `enter` enters read-only plan mode, asking the user first " +
	"unless `plan.enter` is `auto`; " +
	"`write` saves the plan you designed; `present` shows it for review; `approve` writes the signature the person gave; " +
	"`cancel` leaves plan mode without approving. One fact per line; a fence where a claim belongs is not read.\n\n" +
	`${contractSentence()} A plan with more than ${MAX_STEPS} top-level steps is refused, so approval never drops steps it cannot track.`;

/** The verb a call names, or undefined for a transcript recorded before the fold. */
function planActionOf(raw: unknown): PlanAction | undefined {
	return typeof raw === "string" ? PLAN_ACTIONS.find((action) => action === raw) : undefined;
}

export function registerTools(
	pi: ExtensionAPI,
	runtime: PlanRuntime,
	web: PlanWebReview = createLazyPlanWebReview(runtime.plans, NO_SERVER_DEPS),
): void {
	pi.registerTool<typeof PlanParams, PlanDetails>({
		name: PLAN_TOOL,
		label: "Plan",
		description: DESCRIPTION,
		promptSnippet: "Enter read-only plan mode, save the plan, present it for approval, or leave it.",
		promptGuidelines: [
			"Call plan with action enter for non-trivial work, once its worktree and card exist; skip small changes.",
			"While plan mode is active, write the full plan with action write, show it with action present, and sign the answer the person gave with action approve.",
			"When refining with plan_path, keep every section heading as it was: the review marks changed sections by heading, " +
				"so a rename reads as an edit.",
			"After a plan is approved, its steps are in the todo list: mark each one completed there as you finish it.",
			"Call action cancel when the user asks to leave without approving a plan.",
		],
		parameters: PlanParams,
		executionMode: "sequential",
		// One annotation set for five verbs, so it takes the strictest of them: `write`
		// overwrites a plan file with plan_path. The actions that only change the mode
		// are exempted by the guard in `index.ts`, which is the only place that can
		// still tell them apart.
		annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },

		async execute(_toolCallId, params, signal, _onUpdate, ctx) {
			// The host's enum refuses an action it does not know, but a codemod caller does not go through
			// it, and this switch has no `default`: without this the call answered nothing at all.
			const action = PLAN_ACTIONS.find((candidate) => candidate === params.action);
			if (action === undefined) {
				return planRefusal("unknown", `unknown action "${String(params.action)}"; use ${PLAN_ACTIONS.join(", ")}.`);
			}
			// Before any executor and after the verb is known: a field this verb never reads would
			// otherwise be dropped in silence. Loaded here so registration pays nothing for a sentence
			// only a refused call needs.
			const { strayField } = await import("../../lib/kernel/host/stray-fields.ts");
			const stray = strayField(action, params, PLAN_FIELDS);
			if (stray !== undefined) return planRefusal(action, stray);
			switch (action) {
				case "enter":
					return await executeEnter(runtime, ctx);
				case "write":
					return await executeWrite(pi, runtime, params, ctx);
				case "present":
					return await executePresent(pi, runtime, web, params, ctx, signal);
				case "approve": {
					// The sign is loaded here rather than at registration: the render hooks are what Pi
					// reads before any call, and they live with the ask's, so this module is the only one
					// a start would pay for a verb it has not been asked yet.
					const { executeApprove } = await import("./tools/approve.ts");
					return await executeApprove(pi, runtime, params, ctx);
				}
				case "cancel":
					return await executeCancel(runtime, ctx);
			}
		},

		renderCall(args, theme, context) {
			const last = context?.lastComponent;
			switch (planActionOf(args.action)) {
				case "enter":
					return callEnter(theme, last);
				case "write":
					return callWrite(args, theme, last);
				case "present":
					return callPresent(args, theme, last);
				case "approve":
					return callApprove(args, theme, last);
				case "cancel":
					return callCancel(theme, last);
				case undefined:
					return callLine(theme, last, PLAN_TOOL, "");
			}
		},

		renderResult(result, options, theme, context) {
			const text = reuseText(context?.lastComponent);
			const details = toolDetails<PlanDetails>(result.details);
			const outcome = detailsOrLine(theme, result, options.expanded, details);
			if ("line" in outcome) {
				text.setText(outcome.line);
				return text;
			}
			const found = outcome.details;
			// No `action` means a refusal (which reports only its verb and reason), or a
			// result recorded before the tool was folded; its own text is what is left.
			if (!("action" in found)) {
				text.setText(paint(theme, "toolOutput", messageText(result)));
				return text;
			}
			switch (found.action) {
				case "enter":
					text.setText(textEnter(found, theme));
					break;
				case "write":
					// The saved path is an identity: one token whose tail names the file, so the line
					// takes the middle clip at the width instead of breaking mid-segment.
					return reuseLines(context?.lastComponent, [{ text: textWrite(found, theme), clip: "middle" }]);
				case "present":
				case "approve": {
					const block = verdictText(found, options.expanded, theme);
					return reuseLines(
						context?.lastComponent,
						block.lines,
						block.body === undefined ? undefined : new Text(block.body),
					);
				}
				case "cancel":
					text.setText(textCancel(found, theme));
					break;
			}
			return text;
		},
	});
}
