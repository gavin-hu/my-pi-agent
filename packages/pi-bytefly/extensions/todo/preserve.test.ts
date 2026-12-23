import { describe, expect, test } from "bun:test";
import { preservePlanSteps } from "./preserve.ts";

describe("preservePlanSteps", () => {
	test("carries the marker onto a row that resends the same text without it", () => {
		const marker = { path: "/plans/a.md", step: 2 };
		const previous = [{ content: "Add the cache", status: "pending" as const, planStep: marker }];
		expect(preservePlanSteps([{ content: "Add the cache", status: "in_progress" }], previous)).toEqual([
			{ content: "Add the cache", status: "in_progress", planStep: marker },
		]);
	});

	test("keeps an explicit marker and ignores rows that did not come from a plan", () => {
		const marker = { path: "/plans/a.md", step: 1 };
		const explicit = { path: "/plans/b.md", step: 3 };
		expect(
			preservePlanSteps(
				[
					{ content: "One", status: "pending", planStep: explicit },
					{ content: "Mine", status: "pending" },
				],
				[{ content: "One", status: "pending", planStep: marker }],
			),
		).toEqual([
			{ content: "One", status: "pending", planStep: explicit },
			{ content: "Mine", status: "pending" },
		]);
	});

	test("clears markers with an empty list", () => {
		expect(preservePlanSteps([], [{ content: "One", status: "pending", planStep: { path: "p", step: 1 } }])).toEqual(
			[],
		);
	});
});
