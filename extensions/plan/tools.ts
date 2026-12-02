/**
 * Model-facing registration for the `plan` tool.
 *
 * One tool with five actions, like `board` and `memory`: `enter` asks the user to
 * plan before touching code, `write` saves the plan artifact in the plans
 * directory and returns its path, `exit` reads that file back and presents it for
 * approval, `steps` keeps an approved plan current, and `cancel` leaves planning
 * without approving, so a phone user is never trapped in read-only mode.
 *
 * `exit` presents the plan through `review.ts` (a scrollable review screen in the
 * TUI, a select dialog elsewhere) and, on approval, seeds the `todo` tool with the
 * plan's steps through `ctx.executeTool`, so the todo widget and validation run
 * normally. After approval the model ticks each step off in place with `steps`, and
 * the todo item approval seeded from that step is ticked with it. The file is the
 * source of truth: the model executes from it.
 *
 * Each action lives in `tools/`: its execute handler and the block it draws stay
 * together, and the approval-time helpers they share live next to them. This
 * module only composes them, in the order the description names them.
 *
 * Without an interactive UI the two actions that need one (`enter`, `exit`) fail
 * with an actionable message instead of deciding for the user.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { StringEnum } from "../../lib/host/tool-schema.ts";
import { Text } from "@earendil-works/pi-tui";
import { reuseText, toolDetails } from "../../lib/tui/tool.ts";
import { paint } from "../../lib/tui/tokens.ts";
import { detailsOrLine, messageText, callLine, reuseLines } from "../../lib/tui/tool.ts";
import { MAX_STEPS } from "./steps.ts";
import { planRefusal } from "./tools/refusal.ts";
import { PLAN_ACTIONS, PLAN_FIELDS, PLAN_TOOL, type PlanAction, type PlanRuntime } from "./runtime.ts";
import { callCancel, executeCancel, textCancel } from "./tools/cancel.ts";
import { callEnter, executeEnter, textEnter } from "./tools/enter.ts";
import { callExit, executeExit, exitText } from "./tools/exit.ts";
import {
	callSteps,
	executeSteps,
	type SetPlanStepsArgs as StepUpdateArgs,
	StepUpdateParams,
	textSteps,
} from "./tools/steps.ts";
import { callWrite, executeWrite, textWrite } from "./tools/write.ts";
import type { PlanDetails } from "./types.ts";
import { createLazyPlanWebReview, NO_SERVER_DEPS } from "./web-lazy.ts";
import type { PlanWebReview } from "./web.ts";

export const PlanParams = Type.Object({
	action: StringEnum(PLAN_ACTIONS, {
		description:
			"`enter` asks to plan, `write` saves the plan file, `exit` presents it for approval, `steps` ticks its steps, `cancel` leaves without approving.",
	}),
	title: Type.Optional(
		Type.String({
			description: '`write`: required. Short title for the plan, used as the file-name slug, e.g. "Add rate limiting".',
		}),
	),
	content: Type.Optional(
		Type.String({
			description:
				"`write`: the plan's body — `## Steps` with one outcome per item and notes nested, then `## Context`. " +
				"With plan_path it replaces the body and keeps the promise.",
		}),
	),
	outcome: Type.Optional(
		Type.String({
			description:
				"`write`: one sentence saying what the change delivers, and what it deliberately does not. " +
				"Approval records it as the session goal.",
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
				description: "`write`: what must be true when the change is done. Each runs, or is judged once at the close.",
			},
		),
	),
	not_doing: Type.Optional(
		Type.Array(Type.String(), {
			minItems: 1,
			maxItems: 20,
			description: "`write`: what this deliberately leaves out.",
		}),
	),
	alternatives: Type.Optional(
		Type.Array(
			Type.Object({
				chose: Type.String({ description: "The approach taken." }),
				over: Type.Optional(Type.String({ description: "The one it was chosen over, when there was one." })),
				because: Type.String({ description: "Why — the sentence a reviewer would ask for." }),
			}),
			{ minItems: 1, maxItems: 10, description: "`write`: what else was on the table, and why it was not taken." },
		),
	),
	plan_path: Type.Optional(
		Type.String({
			description:
				"The plan file, as `write` returned it. `write`: refine that file instead of creating a new one. " +
				"`exit` and `steps`: required.",
		}),
	),
	updates: Type.Optional(
		Type.Array(StepUpdateParams, {
			minItems: 1,
			maxItems: MAX_STEPS,
			description:
				"`steps`: required. The steps to set; each entry sets one step's checkbox, and the last entry wins for a duplicate step.",
		}),
	),
});

const DESCRIPTION =
	"Plan mode and the plan file it is built around, in one tool. `enter` asks the user to enter read-only plan mode; " +
	"`write` saves the plan you designed; `exit` presents the saved plan for approval; `steps` ticks its steps off in " +
	"place; `cancel` leaves plan mode without approving. Each action refuses outside its mode, and every field but " +
	"`action` says which action reads it.\n\n" +
	"`write` saves a plan as one record: a promise block over a markdown body. The promise is four fields — `outcome`, " +
	"`checks`, `not_doing`, `alternatives` — and approval covers exactly those, so the steps stay editable afterwards. " +
	"The body is `## Steps` (one outcome per top-level item, its detail in a nested note) and `## Context` (the prose a " +
	"person judges; no machine reads it). A plan with no `## Steps` heading has no steps to approve, and a plan with " +
	`more than ${MAX_STEPS} top-level steps is refused, so approval never drops steps it cannot track.\n\n` +
	"`steps` sets the checkboxes of the given top-level steps of an approved plan in one write, and their todo items " +
	"with them. Each step number matches the order the plan was approved in; a step can be marked completed or reopened. " +
	"Only the checkboxes change; the step text is left as written. Nothing changes when any step is out of range or an " +
	"entry's expected text no longer matches the file.\n\n" +
	"`exit` reads the plan back and presents it with approve, keep, refine, and exit choices; on approval plan mode ends, " +
	"write access returns, and the plan's steps go into the todo list. The plan file stays the source of truth. " +
	"`cancel` is the escape hatch that needs no plan file: write access returns and nothing is recorded.";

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
		promptSnippet: "Enter read-only plan mode, save the plan, present it for approval, tick its steps, or leave it.",
		promptGuidelines: [
			"Call plan with action enter before a non-trivial implementation task; skip it for small, obvious changes.",
			"While plan mode is active, write the full plan with action write, then call action exit with the returned plan_path.",
			"When refining with plan_path, keep every section heading as it was: the review marks changed sections by heading, " +
				"so a rename reads as an edit.",
			"After a plan is approved, call action steps as you complete steps, passing each step's text as expected so a " +
				"reordered plan is refused instead of mis-ticked.",
			"Call action cancel when the user asks to leave or abandon planning without approving a plan.",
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
			const { strayField } = await import("../../lib/host/stray-fields.ts");
			const stray = strayField(action, params, PLAN_FIELDS);
			if (stray !== undefined) return planRefusal(action, stray);
			switch (action) {
				case "enter":
					return await executeEnter(runtime, ctx);
				case "write":
					return await executeWrite(pi, runtime, params, ctx);
				case "exit":
					return await executeExit(pi, runtime, web, params, ctx, signal);
				case "steps":
					// The schema's `updates` and the action's own type are the same object written twice;
					// the host's `TUnsafe` enum widens one of them to `unknown` for TS alone.
					return await executeSteps(runtime, params as StepUpdateArgs, ctx);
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
				case "exit":
					return callExit(args, theme, last);
				case "steps":
					return callSteps(args, theme, last);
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
				case "exit": {
					const block = exitText(found, options.expanded, theme);
					return reuseLines(
						context?.lastComponent,
						block.lines,
						block.body === undefined ? undefined : new Text(block.body),
					);
				}
				case "steps":
					text.setText(textSteps(found, theme));
					break;
				case "cancel":
					text.setText(textCancel(found, theme));
					break;
			}
			return text;
		},
	});
}
