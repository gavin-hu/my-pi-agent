/**
 * The goal record's own rules: what a stored value reads as, what a write becomes, and how
 * the two states an older build wrote are mapped onto the ones this build keeps.
 */

import { describe, expect, test } from "bun:test";
import { type Goal, GOAL_STATUSES, isGoal, isPursued, MAX_OBJECTIVE, readGoal, resolveGoal } from "./record.ts";

const ACTIVE: Goal = { objective: "ship it", status: "active" };
const DONE: Goal = { objective: "ship it", status: "done" };

describe("readGoal", () => {
	test("reads every declared state", () => {
		for (const status of GOAL_STATUSES) {
			expect(readGoal({ objective: "ship it", status })?.status).toBe(status);
		}
	});

	test("maps the states an older build wrote", () => {
		// `planning` was a draft being designed, and `achieved` was the finished state.
		expect(readGoal({ objective: "ship it", status: "planning" })?.status).toBe("active");
		expect(readGoal({ objective: "ship it", status: "achieved" })?.status).toBe("done");
	});

	test("honours an explicit clear", () => {
		expect(readGoal(null)).toBeNull();
	});

	test("answers undefined for anything it cannot read", () => {
		const unreadable = [undefined, "nope", 42, true, [], {}, { objective: 42, status: "active" }, { status: "active" }];
		for (const value of unreadable) expect(readGoal(value), JSON.stringify(value)).toBeUndefined();
	});

	test("answers undefined for a state it does not know", () => {
		expect(readGoal({ objective: "ship it", status: "doing" })).toBeUndefined();
		expect(readGoal({ objective: "ship it" })).toBeUndefined();
	});

	test("ignores a blank or over-long objective", () => {
		expect(readGoal({ objective: "  ", status: "active" })).toBeUndefined();
		expect(readGoal({ objective: "x".repeat(MAX_OBJECTIVE + 1), status: "active" })).toBeUndefined();
	});

	test("sanitizes the objective to one terminal-safe line", () => {
		expect(readGoal({ objective: "ship\u0001it\u001b[31m\nnow", status: "active" })?.objective).toBe(
			"ship it [31m now",
		);
	});
});

describe("isGoal", () => {
	test("accepts a readable goal", () => {
		expect(isGoal(ACTIVE)).toBe(true);
	});

	test("refuses a clear and anything unreadable", () => {
		expect(isGoal(null)).toBe(false);
		expect(isGoal(undefined)).toBe(false);
		expect(isGoal({ objective: "x", status: "doing" })).toBe(false);
	});
});

describe("isPursued", () => {
	test("pursues an active goal", () => {
		expect(isPursued(ACTIVE)).toBe(true);
	});

	test("does not pursue a finished goal or no goal", () => {
		expect(isPursued(DONE)).toBe(false);
		expect(isPursued(null)).toBe(false);
	});
});

describe("resolveGoal", () => {
	test("records the objective as active when the caller sends no state", () => {
		expect(resolveGoal({ objective: "ship it" })).toEqual({ goal: ACTIVE });
	});

	test("reads a blank objective as a clear", () => {
		expect(resolveGoal({ objective: "" })).toEqual({ goal: null });
	});

	test("refuses to finish a goal with no objective", () => {
		expect(resolveGoal({ objective: "", status: "done" })).toEqual({ refusal: "blank-done" });
	});

	test("records completion with the objective it completes", () => {
		expect(resolveGoal({ objective: "ship it", status: "done" })).toEqual({ goal: DONE });
	});

	test("sanitizes the objective and refuses one past the cap", () => {
		expect(resolveGoal({ objective: "ship\u0000 it\nnow" })).toEqual({
			goal: { objective: "ship it now", status: "active" },
		});
		expect(resolveGoal({ objective: "x".repeat(MAX_OBJECTIVE + 1) })).toEqual({ refusal: "over-limit" });
	});
});
