/**
 * The list boundary: what a stored or sent value becomes, and what it is refused for.
 *
 * Two jobs in one suite, because they are one contract: the shape a valid list takes
 * (sanitized, deduplicated, one row in progress at most) and the sentence each
 * refusal prints. The sentences are pinned literally — they are what the model reads,
 * so changing one is a decision rather than a refactor.
 */

import { describe, expect, test } from "bun:test";
import { MAX_CONTENT, MAX_TODOS, TODO_STATUSES } from "./item.ts";
import { type ListRefusal, readList, refusalText } from "./read.ts";

/** The refusal for a value that must be refused; fails loudly when it is not. */
function refusalOf(raw: unknown, cap?: number): ListRefusal {
	const read = readList(raw, cap);
	if (read.ok) throw new Error(`expected a refusal, got ${JSON.stringify(read.items)}`);
	return read.refusal;
}

/** The list for a value that must be accepted; fails loudly when it is not. */
function itemsOf(raw: unknown) {
	const read = readList(raw);
	if (!read.ok) throw new Error(`expected a list, got ${read.refusal.reason}`);
	return read.items;
}

describe("readList", () => {
	test("reads a missing list as empty", () => {
		expect(itemsOf(undefined)).toEqual([]);
		expect(itemsOf(null)).toEqual([]);
		expect(itemsOf([])).toEqual([]);
	});

	test("keeps content and status, trimming content", () => {
		expect(itemsOf([{ content: "  Write tests  ", status: "pending" }])).toEqual([
			{ content: "Write tests", status: "pending" },
		]);
	});

	test("collapses whitespace runs so content stays on one line", () => {
		expect(itemsOf([{ content: "first\nsecond\tthird  fourth", status: "pending" }])).toEqual([
			{ content: "first second third fourth", status: "pending" },
		]);
	});

	test("strips control characters that could corrupt the terminal", () => {
		expect(itemsOf([{ content: "safe\u001b[31mRED\u0007", status: "pending" }])[0].content).toBe("safe [31mRED");
	});

	test("keeps a non-blank activeForm and drops a blank one", () => {
		const [withForm, withoutForm] = itemsOf([
			{ content: "Run tests", status: "in_progress", activeForm: "  Running tests  " },
			{ content: "Ship it", status: "pending", activeForm: "   " },
		]);
		expect(withForm.activeForm).toBe("Running tests");
		expect(withoutForm.activeForm).toBeUndefined();
	});

	test("sanitizes activeForm like content, dropping one made only of control characters", () => {
		expect(
			itemsOf([{ content: "Run tests", status: "in_progress", activeForm: "Running\ntests\u001b[0m" }])[0].activeForm,
		).toBe("Running tests [0m");
		expect(
			itemsOf([{ content: "Run tests", status: "pending", activeForm: "\u001b\u0007" }])[0].activeForm,
		).toBeUndefined();
	});

	test("keeps an in_progress item that has no activeForm", () => {
		expect(itemsOf([{ content: "Run tests", status: "in_progress" }])).toEqual([
			{ content: "Run tests", status: "in_progress" },
		]);
	});

	test("accepts every declared status, in any case", () => {
		for (const status of TODO_STATUSES) {
			for (const form of [status, status.toUpperCase()]) {
				expect(itemsOf([{ content: "A", status: form }])[0].status, form).toBe(status);
			}
		}
	});

	test("allows a single in_progress item", () => {
		expect(
			itemsOf([
				{ content: "A", status: "completed" },
				{ content: "B", status: "in_progress", activeForm: "Doing B" },
				{ content: "C", status: "pending" },
			]),
		).toHaveLength(3);
	});

	test("keeps the plan step a row came from", () => {
		expect(itemsOf([{ content: "A", status: "pending", planStep: { path: "p", step: 3 } }])).toEqual([
			{ content: "A", status: "pending", planStep: { path: "p", step: 3 } },
		]);
	});

	test("drops a marker it cannot read and keeps the row", () => {
		// The one field whose absence is already legal: a marker only says which row a plan's
		// tick reaches, so a bad one must not cost the list its readability.
		const bad = [{ path: "p", step: 0 }, { path: "", step: 1 }, { path: "p", step: "1" }, { step: 1 }, "nope"];
		for (const planStep of bad) {
			expect(itemsOf([{ content: "A", status: "pending", planStep }]), JSON.stringify(planStep)).toEqual([
				{ content: "A", status: "pending" },
			]);
		}
	});

	test("takes the cap its caller passes, for the tool that declares a smaller one", () => {
		const raw = [
			{ content: "A", status: "pending" },
			{ content: "B", status: "pending" },
		];
		expect(readList(raw, 2).ok).toBe(true);
		expect(refusalOf(raw, 1)).toEqual({ reason: "too-many", max: 1 });
	});
});

describe("the refusals", () => {
	test("a value that is not a list", () => {
		expect(refusalOf("nope")).toEqual({ reason: "not-a-list" });
		expect(refusalOf([["nested"]])).toEqual({ reason: "empty-content", index: 0 });
	});

	test("more items than the cap names the cap", () => {
		const raw = Array.from({ length: MAX_TODOS + 1 }, (_, i) => ({ content: `item ${i}`, status: "pending" }));
		expect(refusalOf(raw)).toEqual({ reason: "too-many", max: MAX_TODOS });
	});

	test("content that is only whitespace or control characters", () => {
		expect(refusalOf([{ content: "\n\t\u001b\u0007", status: "pending" }])).toEqual({
			reason: "empty-content",
			index: 0,
		});
	});

	test("content past the cap names the length", () => {
		const content = "x".repeat(MAX_CONTENT + 1);
		expect(refusalOf([{ content, status: "pending" }])).toEqual({
			reason: "content-too-long",
			index: 0,
			length: MAX_CONTENT + 1,
			max: MAX_CONTENT,
		});
	});

	test("duplicate content, case-insensitively, naming the repeat", () => {
		expect(
			refusalOf([
				{ content: "Write tests", status: "pending" },
				{ content: "write TESTS", status: "pending" },
			]),
		).toEqual({ reason: "duplicate-content", index: 1, content: "write TESTS" });
	});

	test("a status that is not one of the three", () => {
		expect(refusalOf([{ content: "A", status: "blocked" }])).toEqual({ reason: "unknown-status", index: 0 });
	});

	test("an activeForm past the cap names the length", () => {
		expect(
			refusalOf([{ content: "Run tests", status: "in_progress", activeForm: "x".repeat(MAX_CONTENT + 1) }]),
		).toEqual({ reason: "active-form-too-long", index: 0, length: MAX_CONTENT + 1, max: MAX_CONTENT });
	});

	test("more than one item in progress", () => {
		expect(
			refusalOf([
				{ content: "A", status: "in_progress", activeForm: "Doing A" },
				{ content: "B", status: "in_progress", activeForm: "Doing B" },
			]),
		).toEqual({ reason: "two-in-progress" });
	});

	test("reports the first thing wrong, not an arbitrary one", () => {
		// The second item is wrong twice; its text is reported before its status, and the
		// first item's bad text before either — the order a caller fixes them in.
		expect(
			refusalOf([
				{ content: "A", status: "pending" },
				{ content: "", status: "blocked" },
			]),
		).toEqual({ reason: "empty-content", index: 1 });
		expect(
			refusalOf([
				{ content: "A", status: "pending" },
				{ content: "B", status: "blocked" },
			]),
		).toEqual({ reason: "unknown-status", index: 1 });
	});
});

describe("refusalText", () => {
	test("prints each refusal as the model has read it", () => {
		const sentences: Array<[ListRefusal, string]> = [
			[{ reason: "not-a-list" }, "todos must be an array."],
			[{ reason: "too-many", max: MAX_TODOS }, `At most ${MAX_TODOS} todos are allowed.`],
			[{ reason: "empty-content", index: 0 }, "Todo 1: content is required."],
			[
				{ reason: "content-too-long", index: 0, length: 501, max: 500 },
				"Todo 1: content is 501 characters; the limit is 500 — trim 1.",
			],
			[{ reason: "duplicate-content", index: 1, content: "write TESTS" }, 'Todo 2: duplicate content "write TESTS".'],
			[{ reason: "unknown-status", index: 2 }, "Todo 3: status must be one of pending, in_progress, completed."],
			[
				{ reason: "active-form-too-long", index: 0, length: 600, max: 500 },
				"Todo 1: activeForm is 600 characters; the limit is 500 — trim 100.",
			],
			[{ reason: "two-in-progress" }, "At most one todo may be in_progress; mark the rest pending or completed."],
		];
		for (const [refusal, sentence] of sentences) expect(refusalText(refusal), refusal.reason).toBe(sentence);
	});
});
