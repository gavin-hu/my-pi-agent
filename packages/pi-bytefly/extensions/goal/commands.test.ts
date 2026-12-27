/**
 * `/goal`'s grammar and completions: a reserved word only counts when it stands
 * alone, so an objective that starts with `done`, `clear` or `help` still runs.
 */

import { describe, expect, test } from "bun:test";
import { completeGoalArg, parseGoalCommand } from "./commands.ts";

describe("parseGoalCommand", () => {
	test("shows the goal or help when no argument is given", () => {
		expect(parseGoalCommand("")).toEqual({ kind: "show" });
		expect(parseGoalCommand("   ")).toEqual({ kind: "show" });
	});

	test("matches each reserved word case-insensitively", () => {
		expect(parseGoalCommand("done")).toEqual({ kind: "done" });
		expect(parseGoalCommand("DONE")).toEqual({ kind: "done" });
		expect(parseGoalCommand("  clear  ")).toEqual({ kind: "clear" });
		expect(parseGoalCommand("Help")).toEqual({ kind: "usage" });
	});

	test("keeps a reserved word followed by words as an objective", () => {
		expect(parseGoalCommand("done the cache")).toEqual({ kind: "prompt", text: "done the cache" });
		expect(parseGoalCommand("clear the cache")).toEqual({ kind: "prompt", text: "clear the cache" });
		expect(parseGoalCommand("help me refactor")).toEqual({ kind: "prompt", text: "help me refactor" });
		expect(parseGoalCommand("done\tthe cache")).toEqual({ kind: "prompt", text: "done\tthe cache" });
	});

	test("keeps an objective that mentions a reserved word later", () => {
		expect(parseGoalCommand("ship the parser")).toEqual({ kind: "prompt", text: "ship the parser" });
		expect(parseGoalCommand("  fix done state  ")).toEqual({ kind: "prompt", text: "fix done state" });
	});
});

describe("completeGoalArg", () => {
	test("offers every verb for an empty prefix", () => {
		expect(completeGoalArg("")).toEqual([
			{ value: "done", label: "done" },
			{ value: "clear", label: "clear" },
			{ value: "help", label: "help" },
		]);
	});

	test("matches the lowercased prefix the parser uses", () => {
		expect(completeGoalArg("d")).toEqual([{ value: "done", label: "done" }]);
		expect(completeGoalArg("D")).toEqual([{ value: "done", label: "done" }]);
		expect(completeGoalArg("cl")).toEqual([{ value: "clear", label: "clear" }]);
		expect(completeGoalArg("H")).toEqual([{ value: "help", label: "help" }]);
	});

	test("yields nothing for a non-verb prefix or once a space began the objective", () => {
		expect(completeGoalArg("x")).toBeNull();
		expect(completeGoalArg("done ")).toBeNull();
		expect(completeGoalArg("done the cache")).toBeNull();
	});
});
