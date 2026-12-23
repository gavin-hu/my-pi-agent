/**
 * What approving a plan says it will do, before either surface asks the question.
 *
 * Both the terminal's footer question and the browser's confirmation dialog read this one
 * sentence, so the judged checks a person is about to accept are named once and worded once.
 */

import { describe, expect, test } from "bun:test";
import { approvalFacts } from "./approval.ts";

describe("approvalFacts", () => {
	test("names the judged checks the person will accept", () => {
		expect(approvalFacts({ steps: 2, judged: 1, setsGoal: true })).toBe(
			"plan mode off · 2 steps to todo · 1 judged check · goal set",
		);
	});

	test("leaves the judged clause out when every check has a command", () => {
		expect(approvalFacts({ steps: 1, judged: 0, setsGoal: false })).toBe("plan mode off · 1 step to todo");
	});

	test("carries the notes beside the judged clause", () => {
		expect(approvalFacts({ steps: 0, judged: 2, setsGoal: false }, 1)).toBe(
			"plan mode off · 2 judged checks · 1 note carried",
		);
	});
});
