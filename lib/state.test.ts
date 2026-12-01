/**
 * The published goal: the value a branch carries for the session.
 *
 * The goal is replayed from untrusted branch entries, so the cases here are about
 * which write counts (a rejected call does not), what a malformed entry does
 * (nothing, rather than wiping a valid value), and the sanitizing a reader applies
 * before passing text onward. The todo list's half of this file lives with its own
 * modules in `lib/todo/`.
 */

import { describe, expect, test } from "bun:test";
import { GOAL_ENTRY_TYPE, isPursuedGoal, lastGoal, MAX_GOAL_OBJECTIVE } from "./goal-state.ts";
import { GOAL_TOOL, TODO_TOOL } from "./tool-names.ts";
import { toolResultEntry } from "../test/helpers/entries.ts";

// --- The published goal -----------------------------------------------------

/** A `goal` tool result entry on the branch, optionally a rejected one. */
function goalResult(goal: unknown, error?: string): unknown {
	return toolResultEntry(GOAL_TOOL, error === undefined ? { goal } : { goal, error });
}

/** A `/goal` command custom entry. */
function commandEntry(goal: unknown): unknown {
	return { type: "custom", customType: GOAL_ENTRY_TYPE, data: { goal } };
}

describe("lastGoal", () => {
	test("reads the goal a tool call wrote", () => {
		expect(lastGoal([goalResult({ objective: "ship it", status: "active" })])).toEqual({
			objective: "ship it",
			status: "active",
		});
	});

	test("reads the goal a command wrote", () => {
		expect(lastGoal([commandEntry({ objective: "ship it", status: "achieved" })])).toEqual({
			objective: "ship it",
			status: "achieved",
		});
	});

	test("keeps the last write, whether tool or command", () => {
		const branch = [
			goalResult({ objective: "first", status: "active" }),
			commandEntry({ objective: "second", status: "achieved" }),
			goalResult({ objective: "third", status: "active" }),
		];
		expect(lastGoal(branch)?.objective).toBe("third");
	});

	test("skips a rejected call, which carries the unchanged goal", () => {
		const branch = [
			goalResult({ objective: "kept", status: "active" }),
			goalResult({ objective: "kept", status: "active" }, "objective is too long"),
		];
		expect(lastGoal(branch)?.objective).toBe("kept");
		// A lone rejected result is not a write at all.
		expect(lastGoal([goalResult({ objective: "kept", status: "active" }, "rejected")])).toBeNull();
	});

	test("honours an explicit clear", () => {
		expect(lastGoal([goalResult({ objective: "old", status: "active" }), commandEntry(null)])).toBeNull();
	});

	test("ignores a malformed entry instead of wiping a good goal", () => {
		const branch = [
			goalResult({ objective: "good", status: "active" }),
			goalResult({ objective: 42, status: "active" }),
			goalResult({ objective: "bad status", status: "doing" }),
			goalResult(null, "no goal"),
			{ type: "message", message: { role: "toolResult", toolName: GOAL_TOOL, details: "not a record" } },
			{ type: "custom", customType: GOAL_ENTRY_TYPE, data: {} },
			{ type: "message", message: { role: "user", content: "hi" } },
		];
		expect(lastGoal(branch)?.objective).toBe("good");
	});

	test("ignores a result from another tool", () => {
		const branch = [
			goalResult({ objective: "mine", status: "active" }),
			toolResultEntry(TODO_TOOL, { goal: { objective: "theirs", status: "active" } }),
		];
		expect(lastGoal(branch)?.objective).toBe("mine");
	});

	test("returns a fresh goal rather than an alias of the stored value", () => {
		const stored = { objective: "original", status: "active" };
		const goal = lastGoal([goalResult(stored)]);
		expect(goal).not.toBeNull();
		goal!.objective = "mutated";
		expect(stored.objective).toBe("original");
	});

	test("ignores any malformed command payload", () => {
		const kept = goalResult({ objective: "kept", status: "active" });
		const malformed = ["nope", 42, true, [], null, undefined, {}, { goal: undefined }];
		for (const data of malformed) {
			const entry = { type: "custom", customType: GOAL_ENTRY_TYPE, data };
			expect(lastGoal([kept, entry])?.objective, JSON.stringify(data)).toBe("kept");
		}
	});

	test("ignores a blank or over-long objective", () => {
		expect(lastGoal([goalResult({ objective: "  ", status: "active" })])).toBeNull();
		expect(lastGoal([goalResult({ objective: "x".repeat(MAX_GOAL_OBJECTIVE + 1), status: "active" })])).toBeNull();
	});

	test("sanitizes the objective to one terminal-safe line", () => {
		const branch = [goalResult({ objective: "ship\u0001it\u001b[31m\nnow", status: "active" })];
		expect(lastGoal(branch)?.objective).toBe("ship it [31m now");
	});

	test("reports no goal for an empty branch", () => {
		expect(lastGoal([])).toBeNull();
	});
});

describe("isPursuedGoal", () => {
	test("pursues a goal being planned or executed", () => {
		expect(isPursuedGoal({ objective: "x", status: "planning" })).toBe(true);
		expect(isPursuedGoal({ objective: "x", status: "active" })).toBe(true);
	});

	test("does not pursue an achieved goal or no goal", () => {
		expect(isPursuedGoal({ objective: "x", status: "achieved" })).toBe(false);
		expect(isPursuedGoal(null)).toBe(false);
	});
});
