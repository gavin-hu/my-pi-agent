/**
 * Parameter schema and validation for the question tool.
 *
 * Everything here is pure: no host APIs, no terminal, no model calls. The
 * limits are enforced before a UI driver runs so an invalid call fails fast
 * with a message the model can act on.
 */

import { Type, type Static } from "typebox";
import { stripTerminalSequences, truncateToWidth } from "@earendil-works/pi-tui";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { Question, RawOption, RawQuestion } from "./types.ts";

export const MAX_QUESTIONS = 4;
const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 4;
/** Maximum visible width of a tab header. */
export const HEADER_MAX_WIDTH = 12;
/** Maximum length of a question's text. */
export const MAX_QUESTION_CHARS = 1000;
/** Maximum length of an option's label. */
export const MAX_LABEL_CHARS = 80;
/** Maximum length of an option's description. */
export const MAX_DESCRIPTION_CHARS = 200;

const OptionSchema = Type.Object({
	label: Type.String({
		maxLength: MAX_LABEL_CHARS,
		description: "Text shown to the user and returned as the answer; unique within its question, ignoring case",
	}),
	description: Type.Optional(
		Type.String({
			maxLength: MAX_DESCRIPTION_CHARS,
			description: "Optional second line explaining the option",
		}),
	),
});

const QuestionSchema = Type.Object({
	question: Type.String({
		maxLength: MAX_QUESTION_CHARS,
		description: "The question to ask the user",
	}),
	header: Type.Optional(
		Type.String({
			// The bound is `normalizeHeader`'s own clip, published: the host refuses a longer label
			// before the call runs, where the clip only shortened it. It counts UTF-16 units, so a
			// header of astral characters is refused here and still clipped on the programmatic path.
			maxLength: HEADER_MAX_WIDTH,
			description: 'Short label for the tab bar, e.g. "Auth"; headers must be unique, ignoring case.',
		}),
	),
	options: Type.Optional(
		Type.Array(OptionSchema, {
			minItems: MIN_OPTIONS,
			maxItems: MAX_OPTIONS,
			description: `Up to ${MAX_OPTIONS} choices. Omit to ask for free-form text.`,
		}),
	),
	multiSelect: Type.Optional(Type.Boolean({ description: "Allow selecting several options at once (default false)" })),
});

export const QuestionParams = Type.Object({
	questions: Type.Array(QuestionSchema, {
		minItems: 1,
		maxItems: MAX_QUESTIONS,
		description: "One to four questions to ask in one pass",
	}),
});

export type QuestionArgs = Static<typeof QuestionParams>;

const QuestionResultOption = Type.Object({
	label: Type.String(),
	description: Type.Optional(Type.String()),
});

const QuestionResultItem = Type.Object({
	id: Type.String(),
	header: Type.String(),
	question: Type.String(),
	options: Type.Array(QuestionResultOption),
	allowOther: Type.Boolean(),
	multiSelect: Type.Boolean(),
});

const AnswerResult = Type.Object({
	id: Type.String(),
	header: Type.String(),
	question: Type.String(),
	values: Type.Array(Type.String()),
	labels: Type.Array(Type.String()),
	wasCustom: Type.Boolean(),
	indices: Type.Optional(Type.Array(Type.Integer())),
});

/** Structured result returned as `structuredContent`, mirroring `details`. */
export const QuestionResult = Type.Object({
	questions: Type.Array(QuestionResultItem),
	answers: Type.Array(AnswerResult),
	cancelled: Type.Boolean(),
	unavailable: Type.Optional(Type.Boolean()),
	error: Type.Optional(Type.String()),
});

/** Clip a header to `HEADER_MAX_WIDTH` visible columns and one safe line. */
function normalizeHeader(raw: unknown, index: number): string {
	const trimmed = typeof raw === "string" ? sanitizeLine(raw) : "";
	if (!trimmed) return `Q${index + 1}`;
	return stripTerminalSequences(truncateToWidth(trimmed, HEADER_MAX_WIDTH, "")) || `Q${index + 1}`;
}

function normalizeOptions(raw: unknown, index: number): RawOption[] {
	if (raw === undefined || raw === null) return [];
	if (!Array.isArray(raw)) throw new Error(`Question ${index + 1}: options must be an array.`);
	if (raw.length === 0) return [];
	if (raw.length < MIN_OPTIONS) {
		throw new Error(
			`Question ${index + 1}: provide at least ${MIN_OPTIONS} options, or no options at all for free-form text.`,
		);
	}
	if (raw.length > MAX_OPTIONS) {
		throw new Error(`Question ${index + 1}: at most ${MAX_OPTIONS} options are allowed.`);
	}

	const options: RawOption[] = [];
	const seen = new Set<string>();
	for (const entry of raw) {
		const option = (entry ?? {}) as Partial<RawOption>;
		const label = typeof option.label === "string" ? sanitizeLine(option.label) : "";
		if (!label) throw new Error(`Question ${index + 1}: every option needs a label.`);
		if (label.length > MAX_LABEL_CHARS) {
			throw new Error(
				`Question ${index + 1}: option label is ${label.length} characters; the limit is ${MAX_LABEL_CHARS} — trim ${label.length - MAX_LABEL_CHARS}.`,
			);
		}
		const key = label.toLowerCase();
		if (seen.has(key)) throw new Error(`Question ${index + 1}: duplicate option "${label}".`);
		seen.add(key);
		const descriptionText = typeof option.description === "string" ? sanitizeLine(option.description) : "";
		if (descriptionText.length > MAX_DESCRIPTION_CHARS) {
			throw new Error(
				`Question ${index + 1}: option description is ${descriptionText.length} characters; the limit is ${MAX_DESCRIPTION_CHARS} — trim ${descriptionText.length - MAX_DESCRIPTION_CHARS}.`,
			);
		}
		const description = descriptionText || undefined;
		options.push(description ? { label, description } : { label });
	}
	return options;
}

/**
 * Validate and normalize the model's questions.
 *
 * Throws an `Error` with a model-readable message; the tool turns that into a
 * failed result so the model can retry with a corrected call.
 */
export function normalizeQuestions(raw: unknown): Question[] {
	const list = Array.isArray(raw) ? (raw as unknown[]) : [];
	if (list.length === 0) throw new Error("At least one question is required.");
	if (list.length > MAX_QUESTIONS) throw new Error(`At most ${MAX_QUESTIONS} questions are allowed per call.`);

	const questions: Question[] = [];
	const seenHeaders = new Set<string>();

	for (let i = 0; i < list.length; i++) {
		const item = (list[i] ?? {}) as Partial<RawQuestion>;
		const text = typeof item.question === "string" ? sanitizeLine(item.question) : "";
		if (!text) throw new Error(`Question ${i + 1} is missing its question text.`);
		if (text.length > MAX_QUESTION_CHARS) {
			throw new Error(
				`Question ${i + 1}: question text is ${text.length} characters; the limit is ${MAX_QUESTION_CHARS} — trim ${text.length - MAX_QUESTION_CHARS}.`,
			);
		}

		const options = normalizeOptions(item.options, i);
		const header = normalizeHeader(item.header, i);
		const key = header.toLowerCase();
		if (seenHeaders.has(key)) throw new Error(`Duplicate header "${header}"; headers must be unique.`);
		seenHeaders.add(key);

		questions.push({
			id: `q${i + 1}`,
			header,
			question: text,
			options,
			allowOther: options.length > 0,
			multiSelect: item.multiSelect === true,
		});
	}
	return questions;
}
