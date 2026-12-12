import { describe, expect, test } from "bun:test";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { coloringTheme, fakeTheme as theme } from "../../../../test/helpers/fakes.ts";
import {
	formatCallText,
	formatGoalNotice,
	formatGoalText,
	GOAL_HELP,
	goalHeader,
	goalLine,
	goalObjective,
	goalStatusLabel,
	previewObjective,
} from "./format.ts";
import { MAX_OBJECTIVE, normalizeGoal } from "./schema.ts";
import { GoalHeader, GoalWidget, goalWidgetLines } from "./tui.ts";
import type { Goal } from "./types.ts";
import { overLimit } from "@gavin-hu/pi-bytefly/lib/base/copy.ts";

const active: Goal = { objective: "Ship the parser", status: "active" };
const done: Goal = { objective: "Ship the parser", status: "done" };
const longGoal: Goal = { objective: "rework ".repeat(80).trim(), status: "active" };
const GOAL_STATUS_LABELS: Goal["status"][] = ["active", "done"];

describe("goal schema", () => {
	test("treats a missing or blank objective as a clear", () => {
		expect(normalizeGoal(undefined)).toBeNull();
		expect(normalizeGoal(null)).toBeNull();
		expect(normalizeGoal({})).toBeNull();
		expect(normalizeGoal({ objective: "" })).toBeNull();
		expect(normalizeGoal({ objective: "   \n\t " })).toBeNull();
	});

	test("treats a non-string objective as a clear", () => {
		expect(normalizeGoal({ objective: 42 })).toBeNull();
		expect(normalizeGoal({ objective: ["nope"] })).toBeNull();
	});

	test("rejects a blank objective that tries to mark the goal done", () => {
		expect(() => normalizeGoal({ objective: "", status: "done" })).toThrow("resend the full objective");
		expect(() => normalizeGoal({ objective: "   \n", status: "done" })).toThrow("resend the full objective");
		expect(() => normalizeGoal({ status: "done" })).toThrow("resend the full objective");
	});

	test("still clears a blank objective for an active or default goal", () => {
		expect(normalizeGoal({ objective: "", status: "active" })).toBeNull();
		expect(normalizeGoal({ objective: "" })).toBeNull();
	});

	test("defaults the status to active", () => {
		expect(normalizeGoal({ objective: "Ship the parser" })).toEqual({
			objective: "Ship the parser",
			status: "active",
		});
	});

	test("accepts and normalizes an explicit status", () => {
		expect(normalizeGoal({ objective: "Ship it", status: "done" })).toEqual({
			objective: "Ship it",
			status: "done",
		});
		expect(normalizeGoal({ objective: "Ship it", status: "DONE" })?.status).toBe("done");
		expect(normalizeGoal({ objective: "Ship it", status: "  Active " })?.status).toBe("active");
	});

	test("trims and collapses whitespace so the objective stays on one line", () => {
		expect(normalizeGoal({ objective: "  first\nsecond\tthird   fourth  " })).toEqual({
			objective: "first second third fourth",
			status: "active",
		});
	});

	test("strips control characters that could corrupt the terminal", () => {
		expect(normalizeGoal({ objective: "safe\u001b[31mRED\u0007" })?.objective).toBe("safe [31mRED");
	});

	test("rejects an unknown status, even when the objective is empty", () => {
		// The build before this one had a third state; it is not accepted as a write.
		expect(() => normalizeGoal({ objective: "Ship it", status: "planning" })).toThrow("status must be one of");
		expect(() => normalizeGoal({ objective: "Ship it", status: "achieved" })).toThrow("status must be one of");
		expect(() => normalizeGoal({ objective: "Ship it", status: 42 })).toThrow("status must be one of");
		expect(() => normalizeGoal({ objective: "", status: "blocked" })).toThrow("status must be one of");
		expect(() => normalizeGoal({ status: "blocked" })).toThrow("status must be one of");
	});

	test("accepts an objective at the length limit and rejects one past it", () => {
		expect(normalizeGoal({ objective: "x".repeat(MAX_OBJECTIVE) })?.objective).toHaveLength(MAX_OBJECTIVE);
		expect(() => normalizeGoal({ objective: "x".repeat(MAX_OBJECTIVE + 1) })).toThrow(
			overLimit("objective", MAX_OBJECTIVE + 1, MAX_OBJECTIVE),
		);
	});
});

describe("goal headers and labels", () => {
	test("the status header names the goal and its state", () => {
		expect(goalHeader(active, theme)).toBe("Goal · active");
		expect(goalHeader(done, theme)).toBe("Goal · done");
	});

	test("status labels are the words the surfaces show", () => {
		expect(GOAL_STATUS_LABELS.map(goalStatusLabel)).toEqual(["active", "done"]);
	});

	test("the one-line rail is label-first and names the status", () => {
		expect(goalLine(active, theme)).toBe("Goal · active · Ship the parser");
		expect(goalLine(done, theme)).toBe("Goal · done · Ship the parser");
	});

	test("the objective is dimmed once the goal is done", () => {
		expect(goalObjective(active, coloringTheme)).toBe("[text]Ship the parser");
		expect(goalObjective(done, coloringTheme)).toBe("[dim]Ship the parser");
	});
});

describe("model-facing text", () => {
	test("an active goal restates the objective and how to finish it", () => {
		const text = formatGoalText(active);
		expect(text).toContain("Ship the parser");
		expect(text).toContain("mark it done");
	});

	test("a done goal confirms completion", () => {
		expect(formatGoalText(done)).toBe("Goal done: Ship the parser");
	});

	test("a done goal names the todo items still open", () => {
		expect(formatGoalText(done, 1)).toBe(
			"Goal done: Ship the parser\n1 todo item is still open; close or clear the list if that work is done.",
		);
		expect(formatGoalText(done, 3)).toContain("3 todo items are still open");
		expect(formatGoalText(done, 0)).toBe("Goal done: Ship the parser");
		expect(formatGoalText(null, 3)).toBe("Goal cleared.");
		expect(formatGoalText(active, 3)).not.toContain("todo");
	});

	test("a cleared goal says so", () => {
		expect(formatGoalText(null)).toBe("Goal cleared.");
	});

	test("notices describe both states", () => {
		expect(formatGoalNotice(active)).toBe("Goal (active): Ship the parser");
		expect(formatGoalNotice(done)).toBe("Goal done: Ship the parser");
	});

	test("help names the set form and the three verbs, without terminal escapes", () => {
		expect(GOAL_HELP).toContain("/goal <what you want to accomplish>");
		expect(GOAL_HELP).toContain("/goal done");
		expect(GOAL_HELP).toContain("/goal clear");
		expect(GOAL_HELP).toContain("/goal help");
		expect(GOAL_HELP).toContain("restated before every turn");
		expect(GOAL_HELP).not.toContain("\u001b");
		// The verbs this build does not have are not offered.
		for (const gone of ["/goal raw", "/goal edit", "/goal set"]) {
			expect(GOAL_HELP).not.toContain(gone);
		}
	});
});

describe("transcript call text", () => {
	test("streaming shows a pending label", () => {
		expect(formatCallText(undefined, false)).toBe("→ …");
	});

	test("a complete empty objective is a clear", () => {
		expect(formatCallText(undefined, true)).toBe("→ clear");
		expect(formatCallText("   ", true)).toBe("→ clear");
	});

	test("a set objective is previewed", () => {
		expect(formatCallText("Ship the parser", true)).toBe("→ set: Ship the parser");
	});

	test("a done call reads as done, even with an empty objective", () => {
		expect(formatCallText("Ship the parser", true, "done")).toBe("→ done: Ship the parser");
		expect(formatCallText("", true, "done")).toBe("→ done");
		expect(formatCallText("   ", true, "done")).toBe("→ done");
	});

	test("a long objective is truncated", () => {
		expect(formatCallText("x".repeat(200), true)).toEndWith("…");
	});
});

describe("previewObjective", () => {
	test("keeps short text intact and truncates long text", () => {
		expect(previewObjective("short", 20)).toBe("short");
		expect(previewObjective("x".repeat(30), 10)).toHaveLength(10);
		expect(previewObjective("x".repeat(30), 10)).toEndWith("…");
	});

	test("counts wide characters when truncating", () => {
		const text = previewObjective("a".repeat(8) + "重".repeat(5), 10);
		expect(visibleWidth(text)).toBeLessThanOrEqual(10);
		expect(text).toEndWith("…");
	});
});

describe("goal widget lines", () => {
	test("renders one label-first rail line while the goal is active", () => {
		expect(goalWidgetLines(active, theme, 40)).toEqual(["Goal · active · Ship the parser"]);
	});

	test("a done goal leaves the rail", () => {
		expect(goalWidgetLines(done, theme, 40)).toEqual([]);
	});

	test("clips a long objective to one line", () => {
		const lines = goalWidgetLines(longGoal, theme, 24);
		expect(lines).toHaveLength(1);
		expect(visibleWidth(lines[0])).toBeLessThanOrEqual(24);
		expect(stripTerminalSequences(lines[0])).toEndWith("…");
	});

	test("keeps every line within the requested width", () => {
		for (const width of [1, 2, 3, 5, 12, 40, 120]) {
			for (const goal of [active, done, longGoal]) {
				for (const line of goalWidgetLines(goal, theme, width)) {
					expect(visibleWidth(line)).toBeLessThanOrEqual(width);
				}
			}
		}
	});
});

describe("GoalWidget", () => {
	test("render clamps a non-positive width", () => {
		const widget = new GoalWidget(active, theme);
		expect(widget.render(0)).toEqual(goalWidgetLines(active, theme, 1));
	});

	test("renders nothing once the goal is done", () => {
		expect(new GoalWidget(done, theme).render(40)).toEqual([]);
	});
});

describe("GoalHeader", () => {
	test("the status header sits under a blank separator without repeating the objective", () => {
		const lines = new GoalHeader(active, theme).render(40);
		expect(lines).toEqual(["", "Goal · active"]);
	});

	test("clips the header to the width", () => {
		for (const width of [1, 3, 8, 40]) {
			for (const line of new GoalHeader(active, theme).render(width)) {
				expect(visibleWidth(line)).toBeLessThanOrEqual(width);
			}
		}
	});

	test("updates in place for reuse", () => {
		const view = new GoalHeader(active, theme);
		view.update(done, theme);
		expect(view.render(40)).toEqual(["", "Goal · done"]);
	});

	test("serves a repeat frame, and rebuilds when the goal moves", () => {
		const view = new GoalHeader(active, theme);
		const first = view.render(40);
		expect(view.render(40)).toBe(first);
		view.update(done, theme);
		expect(view.render(40)).not.toBe(first);
		expect(view.render(40)).toEqual(["", "Goal · done"]);
		view.invalidate();
		expect(view.render(40)).not.toBe(first);
	});
});
