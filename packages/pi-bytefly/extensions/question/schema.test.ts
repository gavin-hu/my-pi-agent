/**
 * The question tool's input bounds and header normalization.
 *
 * Everything the model sends is bounded at the schema and again in `normalizeQuestions`, because a
 * programmatic caller reaches the normalizer without the host's schema check. The header is clipped
 * by visible columns, not code points, so a wide-character label fits the tab bar beside an ASCII one.
 */

import { describe, expect, test } from "bun:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import {
	HEADER_MAX_WIDTH,
	MAX_DESCRIPTION_CHARS,
	MAX_LABEL_CHARS,
	MAX_QUESTION_CHARS,
	QuestionParams,
	normalizeQuestions,
} from "./schema.ts";

interface SchemaNode {
	properties?: Record<string, SchemaNode>;
	items?: SchemaNode;
	maxLength?: unknown;
}

/** The properties of the `questions` item schema, as the host publishes them. */
const root = QuestionParams as unknown as SchemaNode;
const questionSchema = root.properties?.questions?.items?.properties ?? {};
const optionSchema = questionSchema.options?.items?.properties ?? {};

describe("published question bounds", () => {
	test("publishes a cap for every free-text input the model sends", () => {
		expect(questionSchema.question.maxLength).toBe(MAX_QUESTION_CHARS);
		expect(optionSchema.label.maxLength).toBe(MAX_LABEL_CHARS);
		expect(optionSchema.description.maxLength).toBe(MAX_DESCRIPTION_CHARS);
	});

	test("publishes the header bound beside the tab width", () => {
		expect(questionSchema.header.maxLength).toBe(HEADER_MAX_WIDTH);
	});
});

describe("normalizeQuestions bounds", () => {
	test("refuses an over-long question and names both the length and the limit", () => {
		const long = "q".repeat(MAX_QUESTION_CHARS + 1);
		expect(() => normalizeQuestions([{ question: long }])).toThrow(
			/question text is \d+ characters; the limit is 1000/,
		);
	});

	test("refuses an over-long option label and description", () => {
		expect(() =>
			normalizeQuestions([
				{ question: "Which?", options: [{ label: "l".repeat(MAX_LABEL_CHARS + 1) }, { label: "B" }] },
			]),
		).toThrow(/option label is \d+ characters; the limit is 80/);
		expect(() =>
			normalizeQuestions([
				{
					question: "Which?",
					options: [{ label: "A", description: "d".repeat(MAX_DESCRIPTION_CHARS + 1) }, { label: "B" }],
				},
			]),
		).toThrow(/option description is \d+ characters; the limit is 200/);
	});

	test("sanitizes text to one safe line before measuring it", () => {
		const questions = normalizeQuestions([
			{
				question: "Which\n\tink?",
				header: "  Co\u001b[31mlor  ",
				options: [{ label: "Blue\nink", description: "  One line  " }, { label: "Green" }],
			},
		]);
		expect(questions[0]?.question).toBe("Which ink?");
		expect(questions[0]?.header).toBe("Co [31mlor");
		expect(questions[0]?.options).toEqual([{ label: "Blue ink", description: "One line" }, { label: "Green" }]);
	});
});

describe("header width", () => {
	test("keeps a short ASCII header whole", () => {
		const questions = normalizeQuestions([{ question: "q", header: "Auth flow" }]);
		expect(questions[0]?.header).toBe("Auth flow");
	});

	test("clips a wide-character header by visible columns rather than code points", () => {
		const questions = normalizeQuestions([{ question: "q", header: "日本語日本語日本語日本語" }]);
		const header = questions[0]?.header ?? "";
		expect(visibleWidth(header)).toBeLessThanOrEqual(HEADER_MAX_WIDTH);
		expect(Array.from(header).length).toBeLessThan(12);
	});

	test("clips an over-wide ASCII header to the tab width", () => {
		const questions = normalizeQuestions([{ question: "q", header: "abcdefghijklmnop" }]);
		expect(questions[0]?.header).toBe("abcdefghijkl");
	});

	test("falls back to the positional label when the header sanitizes to empty", () => {
		const questions = normalizeQuestions([{ question: "q", header: "  \u0000\u0007  " }]);
		expect(questions[0]?.header).toBe("Q1");
	});
});
