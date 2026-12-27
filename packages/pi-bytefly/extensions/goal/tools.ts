/**
 * Model-facing registration for the `goal` tool.
 *
 * The tool is a whole-goal replacement: the model sends the complete objective,
 * and the previous goal is discarded. An empty objective clears. Validation
 * failures come back as an error result carrying the unchanged goal, so the
 * model can retry without corrupting state.
 */

import type { JsonValue } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { GOAL_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { failedResult, textResult } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import {
	callLine,
	detailsOrLine,
	reuseLines,
	toolDetails,
	type WidthLine,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { formatCallText, formatGoalText } from "./format.ts";
import type { GoalRuntime } from "./runtime.ts";
import { GoalParams, GoalResult, normalizeGoal, type GoalArgs } from "./schema.ts";
import { recordGoal } from "./record.ts";
import { openTodoCount } from "./open-todos.ts";
import { GoalHeader } from "./tui.ts";
import type { Goal, GoalAction, GoalDetails } from "./types.ts";

/** One row per line of a multi-line string, split before the width kit clips it. */
function textRows(text: string): WidthLine[] {
	if (text === "") return [];
	return text.split("\n").map((line) => ({ text: line }));
}

export const TOOL_NAME = GOAL_TOOL;

/** Best-effort action of a rejected call, for the error result's details. */
function attemptedAction(args: Partial<GoalArgs>): GoalAction {
	if (args.status === "done") return "done";
	if (typeof args.objective !== "string" || args.objective.trim() === "") return "clear";
	return "set";
}

/**
 * JSON-safe mirror of the goal for `structuredContent`.
 *
 * `JsonValue` forbids `undefined`, so `goal: null` is an explicit clear and
 * `error` is added only on failure, matching the `details` shape.
 */
function toStructuredContent(details: GoalDetails): Record<string, JsonValue> {
	const content: Record<string, JsonValue> = {
		goal: details.goal === null ? null : { objective: details.goal.objective, status: details.goal.status },
		action: details.action,
	};
	if (details.error !== undefined) content.error = details.error;
	return content;
}

/**
 * Build the tool result for one call. A rejected call (`error` set) carries the
 * unchanged goal so the model can retry, and is marked `isError`.
 */
function goalResult(details: GoalDetails, options: { error?: string; openTodos?: number } = {}) {
	const { error, openTodos = 0 } = options;
	const text = error === undefined ? formatGoalText(details.goal, openTodos) : `Error: ${error}`;
	const structuredContent = toStructuredContent(details);
	return error === undefined
		? textResult(text, details, structuredContent)
		: failedResult(text, details, structuredContent);
}

export function registerTools(pi: ExtensionAPI, runtime: GoalRuntime): void {
	pi.registerTool({
		name: TOOL_NAME,
		label: "Goal",
		description:
			"Record and track the high-level objective for the current session. It is shown above the editor and " +
			"restated before each turn.",
		promptSnippet: "Record the session's high-level objective.",
		promptGuidelines: [
			"Use goal when starting a substantial task, so the objective stays on the user's screen and in front of you.",
			'When the objective is finished, call goal again with the same objective and status "done".',
		],
		parameters: GoalParams,
		outputSchema: GoalResult,
		annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
		executionMode: "sequential",

		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			const args = (params ?? {}) as GoalArgs;
			const previous = runtime.getGoal();
			try {
				const goal: Goal | null = normalizeGoal(args);
				if (goal === null) {
					recordGoal(pi, runtime, null, ctx);
					return goalResult({ goal: null, action: "clear" });
				}
				if (
					goal.status === "done" &&
					previous?.status === "active" &&
					goal.objective !== previous.objective
				) {
					throw new Error(
						"to mark the current goal done, resend its objective unchanged; to change the objective, set the new one first.",
					);
				}
				recordGoal(pi, runtime, goal, ctx);
				const action = goal.status === "done" ? "done" : "set";
				const openTodos = action === "done" && ctx ? await openTodoCount(ctx.sessionManager.getBranch()) : 0;
				return goalResult({ goal, action }, { openTodos });
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				return goalResult({ goal: previous, action: attemptedAction(args), error: message }, { error: message });
			}
		},

		renderCall(args, theme, context) {
			const streaming = context.argsComplete === false;
			const subject =
				streaming && (args.objective === undefined || args.objective.trim() === "")
					? ""
					: formatCallText(args.objective, args.status);
			return callLine(theme, context.lastComponent, TOOL_NAME, subject, "end", context.argsComplete);
		},

		renderResult(result, options, theme, context) {
			const outcome = detailsOrLine(theme, result, options.expanded, toolDetails<GoalDetails>(result.details));
			if ("line" in outcome) return reuseLines(context.lastComponent, textRows(outcome.line));
			const details = outcome.details;
			if (!details.goal) {
				// A neutral marker, deliberately not the done check.
				return reuseLines(context.lastComponent, [
					{ text: paint(theme, "faint", `${GLYPHS.stopped} `) + paint(theme, "meta", "Cleared the goal") },
				]);
			}
			// An active goal is the widget's fact: it sits above the editor, and the call line names
			// the objective. A finished goal draws the whole rail line here, objective included,
			// because the widget has removed it and scrollback is then the only record.
			if (details.goal.status === "active") return reuseLines(context.lastComponent, []);
			const view =
				context.lastComponent instanceof GoalHeader ? context.lastComponent : new GoalHeader(details.goal, theme);
			view.update(details.goal, theme);
			return view;
		},
	});
}
