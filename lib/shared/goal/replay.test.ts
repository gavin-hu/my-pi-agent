/**
 * The branch fold: which writes count, what a clear does, and the one legacy shape the
 * entry encoding kept alive so an older branch still replays.
 */

import { describe, expect, test } from "bun:test";
import { toolResultEntry } from "../../../test/helpers/entries.ts";
import { GOAL_TOOL } from "../../kernel/host/tool-names.ts";
import { GOAL_ENTRY_TYPE, entryOf } from "./record.ts";
import { lastGoal } from "./replay.ts";

/** A `goal` command or extension write. */
function entryOfGoal(goal: unknown): unknown {
	return { type: "custom", customType: GOAL_ENTRY_TYPE, data: { goal } };
}

/** A `goal` tool result, the shape a build before the entry encoding wrote. */
function legacy(goal: unknown, error?: string): unknown {
	return toolResultEntry(GOAL_TOOL, error === undefined ? { goal } : { goal, error });
}

describe("lastGoal: the entry a current build appends", () => {
	test("reads the goal a write appended", () => {
		expect(lastGoal([entryOfGoal({ objective: "ship it", status: "active" })])).toEqual({
			objective: "ship it",
			status: "active",
		});
	});

	test("keeps the last write on the branch", () => {
		const branch = [
			entryOfGoal({ objective: "first", status: "active" }),
			entryOfGoal({ objective: "second", status: "achieved" }),
		];
		expect(lastGoal(branch)?.objective).toBe("second");
	});

	test("honours an explicit clear", () => {
		expect(lastGoal([entryOfGoal({ objective: "old", status: "active" }), entryOfGoal(null)])).toBeNull();
	});

	test("skips a payload it cannot read instead of clearing a good goal", () => {
		const branch = [
			entryOfGoal({ objective: "good", status: "active" }),
			entryOfGoal({ objective: 42, status: "active" }),
			entryOfGoal({ objective: "bad phase", status: "doing" }),
			{ type: "custom", customType: GOAL_ENTRY_TYPE, data: {} },
			{ type: "custom", customType: GOAL_ENTRY_TYPE, data: "nope" },
		];
		expect(lastGoal(branch)?.objective).toBe("good");
	});

	test("ignores another extension's entry", () => {
		const branch = [
			entryOfGoal({ objective: "mine", status: "active" }),
			{ type: "custom", customType: "todo", data: { goal: { objective: "theirs", status: "active" } } },
		];
		expect(lastGoal(branch)?.objective).toBe("mine");
	});

	test("answers null for a branch with no goal", () => {
		expect(lastGoal([])).toBeNull();
		expect(lastGoal([{ type: "label", targetId: "x" }, null])).toBeNull();
	});
});

describe("lastGoal: the legacy arm", () => {
	test("reads a goal a pre-entry build left in the tool result", () => {
		expect(lastGoal([legacy({ objective: "ship it", status: "active" })])).toEqual({
			objective: "ship it",
			status: "active",
		});
	});

	test("skips a rejected call, which carries the unchanged goal", () => {
		const branch = [
			legacy({ objective: "kept", status: "active" }),
			legacy({ objective: "kept", status: "active" }, "objective is too long"),
		];
		expect(lastGoal(branch)?.objective).toBe("kept");
		expect(lastGoal([legacy({ objective: "kept", status: "active" }, "rejected")])).toBeNull();
	});

	test("folds both shapes in branch order, so either build's last write wins", () => {
		const entryThenLegacy = [
			entryOfGoal({ objective: "entry", status: "active" }),
			legacy({ objective: "legacy", status: "active" }),
		];
		expect(lastGoal(entryThenLegacy)?.objective).toBe("legacy");

		const legacyThenEntry = [
			legacy({ objective: "legacy", status: "active" }),
			entryOfGoal({ objective: "entry", status: "active" }),
		];
		expect(lastGoal(legacyThenEntry)?.objective).toBe("entry");
	});

	test("does not alias the stored value", () => {
		const stored = { objective: "original", status: "active" };
		const goal = lastGoal([entryOfGoal(stored)]);
		expect(goal).not.toBeNull();
		goal!.objective = "mutated";
		expect(stored.objective).toBe("original");
	});
});

describe("entryOf", () => {
	test("is the envelope the fold reads", () => {
		const goal = { objective: "ship it", status: "active" } as const;
		expect(lastGoal([entryOfGoal(entryOf(goal).goal)])).toEqual(goal);
	});

	test("carries a clear as null", () => {
		expect(entryOf(null)).toEqual({ goal: null });
	});
});
