/**
 * Model-facing tool registration for the question tool.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { JsonValue } from "@earendil-works/pi-ai";
import { failedResult } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import { askHuman, dialogLanguage } from "@gavin-hu/pi-bytefly/lib/host/interaction.ts";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { withRailsSuppressed } from "@gavin-hu/pi-bytefly/lib/host/rails.ts";
import {
	detailsOrLine,
	reuseCallText,
	reuseLines,
	streamingCallText,
	toolCallTitle,
	toolDetails,
	type WidthLine,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { expandHint, GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { QUESTION_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { UNAVAILABLE_TEXT, formatAnswerText, optionSummary, questionHeaders, unavailableResult } from "./answers.ts";
import { askViaDialogs, type QuestionUI } from "./dialogs.ts";
import { QuestionParams, QuestionResult, normalizeQuestions, type QuestionArgs } from "./schema.ts";
import type { AskResult } from "./types.ts";

/** One row per line of a multi-line string, split before the width kit clips it. */
function textRows(text: string, fold: "clip" | "wrap"): WidthLine[] {
	if (text === "") return [];
	return text.split("\n").map((line) => ({ text: line, fold }));
}

export const TOOL_NAME = QUESTION_TOOL;

/** JSON-safe mirror of the answer for `structuredContent`. */
function questionStructured(result: AskResult): Record<string, JsonValue> {
	const content: Record<string, JsonValue> = {
		questions: result.questions.map((question): Record<string, JsonValue> => {
			const options: JsonValue[] = question.options.map((option): Record<string, JsonValue> => {
				const row: Record<string, JsonValue> = { label: option.label };
				if (option.description !== undefined) row.description = option.description;
				return row;
			});
			return {
				id: question.id,
				header: question.header,
				question: question.question,
				options,
				allowOther: question.allowOther,
				multiSelect: question.multiSelect,
			};
		}),
		answers: result.answers.map((answer): Record<string, JsonValue> => {
			const row: Record<string, JsonValue> = {
				id: answer.id,
				header: answer.header,
				question: answer.question,
				values: [...answer.values],
				labels: [...answer.labels],
				wasCustom: answer.wasCustom,
			};
			if (answer.indices !== undefined) row.indices = [...answer.indices];
			return row;
		}),
		cancelled: result.cancelled,
	};
	if (result.unavailable !== undefined) content.unavailable = result.unavailable;
	if (result.error !== undefined) content.error = result.error;
	return content;
}

function dialogUI(ctx: ExtensionContext): QuestionUI {
	const ui = ctx.ui;
	return {
		select: (title, options, opts) => ui.select(title, options, opts),
		input: (title, placeholder, opts) => ui.input(title, placeholder, opts),
		editor: (title, prefill) => ui.editor(title, prefill),
		language: () => dialogLanguage(ctx),
	};
}

export function registerTools(pi: ExtensionAPI): void {
	pi.registerTool({
		name: TOOL_NAME,
		label: "Ask user",
		description:
			"Ask the user one or more questions and wait for their answer. A run with no person reachable — " +
			"`print`, `json` — answers that instead of asking, so the call still says what happened.",
		promptSnippet: "Ask the user a structured question and wait for the answer.",
		promptGuidelines: [
			"Use question when the answer is a choice or a missing requirement you cannot infer from the code or conversation, instead of guessing or asking in prose.",
			"Ask the minimum number of questions; batch independent questions in one call, and make each option concrete and distinct.",
			"Do not add an Other choice: the dialog adds free-form entry automatically when options are given.",
		],
		parameters: QuestionParams,
		outputSchema: QuestionResult,
		exposure: "model-only",
		annotations: { readOnlyHint: true, openWorldHint: false },
		executionMode: "sequential",

		async execute(_toolCallId, params, signal, _onUpdate, ctx) {
			let questions: ReturnType<typeof normalizeQuestions>;
			try {
				questions = normalizeQuestions((params as QuestionArgs)?.questions);
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				const failed: AskResult = { questions: [], answers: [], cancelled: false, error: message };
				return failedResult(`Error: ${message}`, failed, questionStructured(failed));
			}

			let result: AskResult;
			if (!ctx.hasUI) {
				result = unavailableResult(questions);
			} else {
				// A remote-answered turn falls back to dialogs; only a local TUI turn uses
				// the full-screen questionnaire.
				result = await askHuman(ctx, {
					custom: async () => {
						// The questionnaire is the TUI's: a remote or headless answer below loads
						// neither it nor the rails wrapper.
						const { askViaTui } = await import("./view/question-screen.ts");
						return withRailsSuppressed(pi, () => askViaTui(ctx, questions, signal));
					},
					dialogs: () => askViaDialogs(dialogUI(ctx), questions, signal),
				});
			}

			const structuredContent = questionStructured(result);
			if (result.unavailable === true) structuredContent.error = UNAVAILABLE_TEXT;
			return {
				content: [{ type: "text", text: formatAnswerText(result) }],
				details: result,
				structuredContent,
				isError: result.unavailable === true,
			};
		},

		renderCall(args, theme, context) {
			// The args stream in: `questions` can be absent, and an option can arrive
			// before its label. Read a partial call as a smaller summary and never
			// throw — a throwing renderer makes Pi fall back to its own call line.
			const raw = (args as Partial<QuestionArgs> | undefined)?.questions;
			const questions = Array.isArray(raw) ? raw : [];
			const count = questions.length;
			const noun = count === 1 ? "question" : "questions";
			const headers = questionHeaders(questions);
			let text = toolCallTitle(theme, `${TOOL_NAME} `) + paint(theme, "meta", `${count} ${noun}`);
			if (headers.length > 0) text += paint(theme, "faint", ` (${headers.join(", ")})`);

			// The option list is not part of the call line: the dialog draws it while the question
			// is open, and the answer rows name the labels it offered, so printing it here would
			// put the same labels in one block twice. The expand key draws it from the result,
			// where every option is known even for a call that is still streaming.
			const component = reuseCallText(context?.lastComponent);
			component.setText(streamingCallText(theme, text, context?.argsComplete));
			return component;
		},

		renderResult(result, options, theme, context) {
			const outcome = detailsOrLine(theme, result, options.expanded, toolDetails<AskResult>(result.details));
			if ("line" in outcome) return reuseLines(context?.lastComponent, textRows(outcome.line, "clip"));
			const details = outcome.details;
			if (details.unavailable) {
				return reuseLines(context?.lastComponent, [{ text: paint(theme, "bad", UNAVAILABLE_TEXT), fold: "wrap" }]);
			}
			if (details.answers.length === 0) {
				return reuseLines(context?.lastComponent, [{ text: paint(theme, "warn", "Cancelled") }]);
			}

			const lines: WidthLine[] = details.answers.map((answer) => {
				const header = paint(theme, "accent", sanitizeLine(answer.header));
				if (answer.wasCustom) {
					const values = answer.values.map((value) => sanitizeLine(value)).join("; ");
					return {
						text: `${paint(theme, "ok", `${GLYPHS.check} `)}${header}: ${paint(theme, "meta", "(wrote) ")}${values}`,
						fold: "wrap",
					};
				}
				const numbered = answer.labels.map((label) => sanitizeLine(label)).join(", ");
				// The label, not its position: the list an index pointed into is behind the expand
				// hint now, so a number here would name nothing a reader can see.
				return {
					text: `${paint(theme, "ok", `${GLYPHS.check} `)}${header}: ${numbered}`,
					fold: "wrap",
				};
			});
			if (details.cancelled) lines.push({ text: paint(theme, "warn", "(cancelled)") });
			// Expanded is what makes the hint honest: the options the dialog drew are the rows
			// behind it. The body carries no blank row of its own — the frame owns the spacing.
			const optionRows = optionSummary(details.questions);
			const body = options.expanded
				? [...optionRows.map((line) => ({ text: paint(theme, "meta", line), fold: "wrap" as const })), ...lines]
				: lines;
			if (!options.expanded && optionRows.length > 0) {
				const last = body.length - 1;
				const tail = body[last];
				if (tail !== undefined) body[last] = { ...tail, text: `${tail.text} ${expandHint(theme)}` };
			}
			return reuseLines(context?.lastComponent, body);
		},
	});
}
