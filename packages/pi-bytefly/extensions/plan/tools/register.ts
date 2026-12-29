/**
 * Model-facing registration for the `plan` tool.
 *
 * One tool with five actions, like `board` and `memory`: `enter` asks the user to
 * plan before touching code, `write` saves the plan artifact in the plans
 * directory and returns its path, `present` reads that file back and shows it for
 * review, and `present` signs the plan the person approved — there is no second verb for it — and `exit` leaves planning
 * without approving, so a phone user is never trapped in read-only mode.
 *
 * `present` shows the plan through `review.ts` (a scrollable review screen in the
 * TUI, a select dialog elsewhere) and records the person's answer: what became of the notes the
 * last review carried is `write`'s to record, and `present` itself signs an approval — stamping
 * the ledger, seeding the `todo` tool through `ctx.executeTool` and setting the goal. The file is
 * the source of truth: the model executes from it.
 *
 * Each action lives in `tools/`: its execute handler and the block it draws stay
 * together, and the approval-time helpers they share live next to them. This
 * module only composes them, in the order the description names them — through
 * `loadPlanActions`, which resolves the four behind a guard, so a module missing
 * from a build is one verb's refusal by sentence rather than a tool that will not
 * register at all.
 *
 * Without an interactive UI the actions that need one (`enter` under `plan.enter: "manual"`,
 * `present`) fail with an actionable message instead of deciding for the user.
 */

import type { AgentToolResult, ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { ToolFailure } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import type { Policy } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { Type } from "typebox";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import {
	callLine,
	detailsOrLine,
	messageText,
	reuseBuilding,
	reuseLines,
	reuseText,
	streamingCallText,
	toolDetails,
	type ToolCallText,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { contractSentence, promiseFieldRefusal } from "../doc/contract.ts";
import { PLAN_WRITE_INPUTS } from "../doc/verbs.ts";
import { NOTE_OUTCOMES } from "../doc/notes.ts";
import { MAX_STEPS } from "../doc/projections.ts";
import { PLAN_ACTIONS, PLAN_FIELDS, PLAN_TOOL, type PlanAction, type PlanRuntime } from "../runtime.ts";
import { createPlanPolicy, hiddenToolError } from "../policy.ts";
import { PlanToolResult, toPlanStructured } from "../result.ts";
import { planRefusal } from "./refusal.ts";
import type { PlanDetails } from "../types.ts";
import { createLazyPlanWebReview, NO_SERVER_DEPS } from "../web/web-lazy.ts";

import type { PlanWebReview } from "../web/server.ts";

export const PlanParams = Type.Object({
	action: StringEnum(PLAN_ACTIONS, {
		// Everything a verb requires is said here, once: a field's own description says what it is,
		// and `PLAN_FIELDS` is the data a stray field's refusal reads its owner from.
		description: `\`enter\` asks to plan, \`write\` saves it (needs \`${PLAN_WRITE_INPUTS.body}\`; \`${PLAN_WRITE_INPUTS.title}\` optional if the body opens with \`# …\`, or \`file\` to refine), \`present\` shows it (needs \`file\`) and signs the plan's approval, \`exit\` leaves without approving.`,
	}),
	title: Type.Optional(
		Type.String({
			description: '`write`: a short title for the plan, used as the file-name slug, e.g. "Add rate limiting".',
		}),
	),
	body: Type.Optional(
		Type.String({
			// The sections themselves are the skeleton's: `enter` (and `write` before the mode) answers them,
			// so the field names the order they arrive in and nothing else — the list was this table read
			// a second time, in a place a writer reads before the skeleton exists.
			description: "`write`: the plan's body, section by section in the order `enter`'s skeleton lays out.",
		}),
	),
	file: Type.Optional(
		Type.String({
			description: "The plan file, as `write` returned it: `write` refines it, and `present` needs it.",
		}),
	),
	answers: Type.Optional(
		Type.Array(
			Type.Object({
				at: Type.String({
					description: "The note's printed instant, exactly as the review printed it.",
				}),
				state: StringEnum(NOTE_OUTCOMES, {
					description: '"applied" or "declined" for a refine, "answered" for an ask, "open" for no answer yet.',
				}),
				reason: Type.Optional(
					Type.String({ description: "The sentence about the outcome: why declined, or the answer given." }),
				),
			}),
			{ description: "`write`: what became of each note the review carried, by its printed instant." },
		),
	),
});

export const DESCRIPTION =
	// Four verbs, and the `action` field's own description names each: this surface states what the
	// file is and the one authoring rule a reader cannot infer — the promise is the document — and
	// stops there, because the grammar is the skeleton's and the shape rows'.
	"Plan mode and the plan file it is built around, in one tool. One fact per line; a fence where a " +
	"claim belongs is not read.\n\n" +
	`${contractSentence()} Past ${MAX_STEPS} top-level steps a plan is refused, so approval drops no untracked step.`;

/** The verb a call names, or undefined for a transcript recorded before the fold. */
function planActionOf(raw: unknown): PlanAction | undefined {
	return typeof raw === "string" ? PLAN_ACTIONS.find((action) => action === raw) : undefined;
}

/** Attach the JSON mirror every plan result declares in its output schema. */
function withStructured<Details extends PlanDetails>(
	result: AgentToolResult<Details> | ToolFailure<Details>,
): AgentToolResult<Details> | ToolFailure<Details> {
	const structuredContent = toPlanStructured(result.details);
	if (result.isError === true && structuredContent.error === undefined) {
		const reason = messageText(result).replace(/^error:\s*/i, "");
		if (reason !== "") structuredContent.error = reason;
	}
	return { ...result, structuredContent };
}

type EnterModule = typeof import("./enter.ts");
type WriteModule = typeof import("./write.ts");
type PresentModule = typeof import("./present.ts");
type ExitModule = typeof import("./exit.ts");

/** One action module as the guarded load hands it back: the module, or why it is not here. */
export type Loaded<Module> = { ok: true; module: Module } | { ok: false; why: string };

/** The four modules the tool composes, by the verb that reaches each. */
export type PlanActions = {
	enter: Loaded<EnterModule>;
	write: Loaded<WriteModule>;
	present: Loaded<PresentModule>;
	exit: Loaded<ExitModule>;
};

/** How an action's module is reached; production uses the literal imports below. */
export type PlanActionLoader = (action: PlanAction) => Promise<unknown>;

/** One thunk per verb, so each spec catches its own rejection and the other three still land. */
const ACTION_MODULES = {
	enter: () => import("./enter.ts"),
	write: () => import("./write.ts"),
	present: () => import("./present.ts"),
	exit: () => import("./exit.ts"),
} as const;

/** Load one action's module, turning a rejection into the reason its refusal names. */
async function loadAction<Module>(load: PlanActionLoader, action: PlanAction): Promise<Loaded<Module>> {
	try {
		return { ok: true, module: (await load(action)) as Module };
	} catch (error) {
		return { ok: false, why: error instanceof Error ? error.message : String(error) };
	}
}

/**
 * Resolve the four action modules, each behind a guard.
 *
 * The modules still load at evaluation — this is a guard, not a deferral — but a rejection is
 * caught into the map instead of thrown out of the registration: a build missing
 * `tools/present.ts` answers `present` with a sentence and leaves the other three verbs working.
 * `load` is a parameter so a case can inject that rejection, which is the shape `review-lazy.ts`
 * already uses and the one `mock.module` is banned for.
 */
export async function loadPlanActions(
	load: PlanActionLoader = (action) => ACTION_MODULES[action](),
): Promise<PlanActions> {
	const [enter, write, present, exit] = await Promise.all([
		loadAction<EnterModule>(load, "enter"),
		loadAction<WriteModule>(load, "write"),
		loadAction<PresentModule>(load, "present"),
		loadAction<ExitModule>(load, "exit"),
	]);
	return { enter, write, present, exit };
}

/** The map registration composes by default: resolved once, when the extension is evaluated. */
const ACTIONS = await loadPlanActions();

/** One verb whose module is missing: the module, the reason and the retry, in one sentence. */
function unavailable(action: PlanAction, why: string) {
	return planRefusal(action, `${action} is unavailable in this session: ${why}. Restart Pi.`);
}

export interface PlanToolsOptions {
	web?: PlanWebReview;
	actions?: PlanActions;
	policy?: Pick<Policy, "allows" | "verdict">;
}

export function registerTools(pi: ExtensionAPI, runtime: PlanRuntime, options: PlanToolsOptions = {}): void {
	const web =
		options.web ??
		createLazyPlanWebReview({ read: runtime.plans.read, saveFeedback: runtime.ledger.saveFeedback }, NO_SERVER_DEPS);
	const actions = options.actions ?? ACTIONS;
	const policy = options.policy ?? createPlanPolicy(pi);
	pi.registerTool<typeof PlanParams, PlanDetails>({
		name: PLAN_TOOL,
		label: "Plan",
		description: DESCRIPTION,
		promptSnippet: "Enter read-only plan mode, save the plan, present it for approval, or leave it.",
		promptGuidelines: [
			"Call plan with action enter for non-trivial work; skip small changes.",
			"There is one plan mode: `## Goal`, `## Context`, `## Verification` and `## Steps` are required, while `## Alternatives`, `## Rules`, `## Contracts` and `## Risks` are optional and omitted when the task does not touch them — keep a simple task to one line per required section.",
			"While planning, write the plan with action write, then show it with action present: the person's approval is the sign.",
			"When refining with file, keep every section heading as it was: the review marks changed sections by heading.",
			"For a UI change, sketch the before/after layout and states in `## Context`: a `— surface: <name> · <width> · <state>` line directly above one ```wireframe or ```text fence, and name the surface in its `## Verification` claims.",
			"After a plan is approved, its steps are in the todo list: mark each one completed there as you finish it.",
			"Finish by running the plan's `## Verification` commands and telling the user which `— judged` claims are still unticked.",
			"Call action exit when the user asks to leave without approving a plan.",
		],
		parameters: PlanParams,
		outputSchema: PlanToolResult,
		executionMode: "sequential",
		directCallError(toolName, loadout) {
			return hiddenToolError(toolName, loadout, { enabled: runtime.isEnabled(), policy });
		},
		// One annotation set for four verbs, so it takes the strictest of them: `write` overwrites a plan
		// file and `present` signs one. `enter` and `exit` only change the mode, but annotations belong
		// to the registered tool rather than to one action, so clients conservatively read the whole
		// tool as destructive; the call-time guard in `index.ts` admits the plan tool's own actions by
		// identity, not by annotation.
		annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },

		async execute(_toolCallId, params, signal, _onUpdate, ctx) {
			// The host's enum refuses an action it does not know, but a codemod caller does not go through
			// it, and this switch has no `default`: without this the call answered nothing at all.
			const action = PLAN_ACTIONS.find((candidate) => candidate === params.action);
			if (action === undefined) {
				return withStructured(
					planRefusal("unknown", `unknown action "${String(params.action)}"; use ${PLAN_ACTIONS.join(", ")}.`),
				);
			}
			// Before any executor and after the verb is known: a field this verb never reads would
			// otherwise be dropped in silence. Loaded here so registration pays nothing for a sentence
			// only a refused call needs.
			const { strayField } = await import("@gavin-hu/pi-bytefly/lib/host/stray-fields.ts");
			const stray = strayField(action, params, PLAN_FIELDS);
			// A schema-1 promise field is a stray now, and the sentence naming the section that holds it
			// is the retry — the plan does hold the promise, just not in a field.
			if (stray !== undefined) {
				return withStructured(planRefusal(action, promiseFieldRefusal(Object.keys(params)) ?? stray));
			}
			// Each verb reads its own module out of the map: one that did not load is a refusal that
			// names it, and the other three are untouched.
			let result: AgentToolResult<PlanDetails> | ToolFailure<PlanDetails>;
			switch (action) {
				case "enter": {
					const module = actions.enter;
					result = module.ok ? await module.module.executeEnter(pi, runtime, ctx) : unavailable(action, module.why);
					break;
				}
				case "write": {
					const module = actions.write;
					result = module.ok
						? await module.module.executeWrite(pi, runtime, params, ctx)
						: unavailable(action, module.why);
					break;
				}
				case "present": {
					const module = actions.present;
					result = module.ok
						? await module.module.executePresent(pi, runtime, web, params, ctx, signal)
						: unavailable(action, module.why);
					break;
				}
				case "exit": {
					const module = actions.exit;
					result = module.ok ? await module.module.executeExit(runtime, ctx) : unavailable(action, module.why);
					break;
				}
			}
			return withStructured(result);
		},

		renderCall(args, theme, context) {
			const last = context?.lastComponent;
			const complete = context?.argsComplete ?? true;
			// A verb whose module did not load draws what a call this tool cannot name draws: one
			// plain line, which is also the pre-fold answer at the bottom of this switch.
			const plain = callLine(theme, last, PLAN_TOOL, "", "end", complete);
			const drawn = (component: ToolCallText): ToolCallText => {
				if (!complete) component.setText(streamingCallText(theme, component.text, complete));
				return component;
			};
			switch (planActionOf(args.action)) {
				case "enter": {
					const module = actions.enter;
					return module.ok ? drawn(module.module.callEnter(theme, last)) : plain;
				}
				case "write": {
					const module = actions.write;
					return module.ok ? drawn(module.module.callWrite(args, theme, last)) : plain;
				}
				case "present": {
					const module = actions.present;
					return module.ok ? drawn(module.module.callPresent(args, theme, last, complete)) : plain;
				}
				case "exit": {
					const module = actions.exit;
					return module.ok ? drawn(module.module.callExit(theme, last)) : plain;
				}
				case undefined:
					return plain;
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
			// A result only exists for a verb that ran, so a module that could not load was refused
			// above; this is what the same words draw if one is ever missing anyway.
			const unloaded = () => text.setText(paint(theme, "toolOutput", messageText(result)));
			switch (found.action) {
				case "enter": {
					const module = actions.enter;
					if (!module.ok) {
						unloaded();
						break;
					}
					text.setText(module.module.textEnter(found, theme));
					break;
				}
				case "write": {
					const module = actions.write;
					if (!module.ok) {
						unloaded();
						return text;
					}
					// The saved path is an identity: one token whose tail names the file, so the line
					// takes the middle clip at the width instead of breaking mid-segment.
					return reuseLines(context?.lastComponent, [{ text: module.module.textWrite(found, theme), clip: "middle" }]);
				}
				case "present": {
					const module = actions.present;
					if (!module.ok) {
						unloaded();
						return text;
					}
					// The verdict and its expanded body are built at the width the block is drawn at,
					// so a narrow heading drops whole summary cells and prose wraps.
					return reuseBuilding(context?.lastComponent, (width) =>
						module.module.verdictText(found, options.expanded, theme, width),
					);
				}
				case "exit": {
					const module = actions.exit;
					if (!module.ok) {
						unloaded();
						break;
					}
					text.setText(module.module.textExit(found, theme));
					break;
				}
			}
			return text;
		},
	});
}
