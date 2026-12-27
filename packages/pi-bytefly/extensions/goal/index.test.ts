/**
 * The goal's per-turn restatement: the marker, the objective, the completion
 * protocol, and the one todo line that keeps the what and the how together.
 */

import { describe, expect, test } from "bun:test";
import { formatGoalTodoLine } from "./format.ts";
import { buildGoalContext, GOAL_CONTEXT_MARKER } from "./index.ts";

const GOAL = { objective: "ship the parser", status: "active" as const };

describe("buildGoalContext", () => {
	test("states the objective, the marker and how to finish it", () => {
		const text = buildGoalContext(GOAL);
		expect(text).toContain(GOAL_CONTEXT_MARKER);
		expect(text).toContain("ship the parser");
		expect(text).toContain('with the same objective and status "done"');
		expect(text).not.toContain("Todo list:");
	});

	test("adds the todo summary when the branch has a list", () => {
		const text = buildGoalContext(GOAL, { done: 1, total: 3, open: 2, current: "Doing second" });
		expect(text).toContain("Todo list: 1/3 completed; current: Doing second.");
	});
});

describe("formatGoalTodoLine", () => {
	test("names the current item when one is open", () => {
		expect(formatGoalTodoLine({ done: 1, total: 3, open: 2, current: "Doing second" })).toBe(
			"Todo list: 1/3 completed; current: Doing second.",
		);
	});

	test("falls back to the open count when no item is current", () => {
		expect(formatGoalTodoLine({ done: 1, total: 3, open: 2 })).toBe("Todo list: 1/3 completed; 2 open.");
	});

	test("reports completion once nothing is open", () => {
		expect(formatGoalTodoLine({ done: 3, total: 3, open: 0 })).toBe("Todo list: 3/3 completed.");
	});

	test("sanitizes an item label to one safe line", () => {
		expect(formatGoalTodoLine({ done: 0, total: 1, open: 1, current: "Running\ntests\u001b[31m" })).toBe(
			"Todo list: 0/1 completed; current: Running tests [31m.",
		);
	});
});
