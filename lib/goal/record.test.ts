/**
 * The goal record's own rules: what a stored value reads as, which phase a write may take,
 * and what a draft becomes when the plan it waited for is gone.
 */

import { describe, expect, test } from "bun:test";
import {
	type Goal,
	GOAL_STATUSES,
	isGoal,
	isPursued,
	MAX_OBJECTIVE,
	mayPromote,
	readGoal,
	resolveGoal,
	settle,
} from "./record.ts";

const ACTIVE: Goal = { objective: "ship it", status: "active" };
const DRAFT: Goal = { objective: "ship it", status: "planning" };
const DONE: Goal = { objective: "ship it", status: "achieved" };

describe("readGoal", () => {
	test("reads every declared phase", () => {
		for (const status of GOAL_STATUSES) {
			expect(readGoal({ objective: "ship it", status })?.status).toBe(status);
		}
	});

	test("honours an explicit clear", () => {
		expect(readGoal(null)).toBeNull();
	});

	test("answers undefined for anything it cannot read", () => {
		const unreadable = [undefined, "nope", 42, true, [], {}, { objective: 42, status: "active" }, { status: "active" }];
		for (const value of unreadable) expect(readGoal(value), JSON.stringify(value)).toBeUndefined();
	});

	test("answers undefined for a phase it does not know", () => {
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
	test("pursues a draft or a final goal", () => {
		expect(isPursued(DRAFT)).toBe(true);
		expect(isPursued(ACTIVE)).toBe(true);
	});

	test("does not pursue an achieved goal or no goal", () => {
		expect(isPursued(DONE)).toBe(false);
		expect(isPursued(null)).toBe(false);
	});
});

describe("resolveGoal", () => {
	test("records the objective as active when the caller sends no phase", () => {
		expect(resolveGoal({ objective: "ship it" }, "model")).toEqual({ goal: ACTIVE });
	});

	test("lets the workflow open a draft and refuses it to the model", () => {
		expect(resolveGoal({ objective: "ship it", status: "planning" }, "workflow")).toEqual({ goal: DRAFT });
		expect(resolveGoal({ objective: "ship it", status: "planning" }, "model")).toEqual({
			refusal: "model-cannot-draft",
		});
	});

	test("reads a blank objective as a clear", () => {
		expect(resolveGoal({ objective: "" }, "model")).toEqual({ goal: null });
	});

	test("refuses to complete a goal with no objective", () => {
		expect(resolveGoal({ objective: "", status: "achieved" }, "model")).toEqual({ refusal: "blank-achieve" });
	});

	test("records completion with the objective it completes", () => {
		expect(resolveGoal({ objective: "ship it", status: "achieved" }, "model")).toEqual({ goal: DONE });
	});
});

describe("mayPromote", () => {
	test("an approval sets a goal a session does not have", () => {
		expect(mayPromote(null)).toBe(true);
	});

	test("an approval promotes the draft it was designed against", () => {
		expect(mayPromote(DRAFT)).toBe(true);
	});

	test("an approval never rewrites a goal the user finalised", () => {
		expect(mayPromote(ACTIVE)).toBe(false);
		expect(mayPromote(DONE)).toBe(false);
	});
});

describe("settle", () => {
	test("promotes a draft once plan mode has ended", () => {
		expect(settle(DRAFT, false)).toEqual(ACTIVE);
	});

	test("leaves the draft while plan mode is on", () => {
		expect(settle(DRAFT, true)).toBeNull();
	});

	test("has nothing to settle for a final, achieved, or absent goal", () => {
		expect(settle(ACTIVE, false)).toBeNull();
		expect(settle(DONE, false)).toBeNull();
		expect(settle(null, false)).toBeNull();
	});
});
