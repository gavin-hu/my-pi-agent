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

	test("ignores an incoming marker and keeps the stored one", () => {
		const stored = { path: "/plans/a.md", step: 1 };
		const explicit = { path: "/plans/b.md", step: 3 };
		expect(
			preservePlanSteps(
				[
					{ content: "One", status: "pending", planStep: explicit },
					{ content: "Mine", status: "pending", planStep: explicit },
				],
				[{ content: "One", status: "pending", planStep: stored }],
			),
		).toEqual([
			{ content: "One", status: "pending", planStep: stored },
			{ content: "Mine", status: "pending" },
		]);
	});

	test("clears markers with an empty list", () => {
		expect(preservePlanSteps([], [{ content: "One", status: "pending", planStep: { path: "p", step: 1 } }])).toEqual(
			[],
		);
	});
});
