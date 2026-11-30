/**
 * The effect table against the tools that exist, and each role against the list it replaced.
 *
 * The walk is the anti-drift device this refactor stands on: `REGISTERED` is every tool the package
 * registers, imported from the module that registers it — including the five whose constants `lib/`
 * cannot reach — so a renamed or newly registered tool fails here until its row exists. The role
 * cases then prove the other half: a table that classifies a call and a role that admits exactly
 * what its extension admitted before the table existed, name by name.
 */

import { describe, expect, test } from "bun:test";
import {
	classOfTool,
	createRolePolicy,
	EFFECTS,
	effectOf,
	isClassified,
	ROLES,
	WORKSPACE_READERS,
} from "../lib/policy.ts";
import { LEAD_ALLOWED_TOOLS } from "../extensions/board/runtime.ts";
import { PLAN_ALLOWED_TOOLS } from "../extensions/plan/policy.ts";
import {
	BASH_TOOL,
	BOARD_TOOL,
	EDIT_TOOL,
	GIT_TOOL,
	PLAN_TOOL,
	READ_DOC_TOOL,
	SESSION_TOOL,
	SUBAGENT_TOOL,
	TEAM_TOOL,
	WRITE_TOOL,
} from "../lib/tool-names.ts";
import { REGISTERED } from "./helpers/registry.ts";

/** The built-in tools this package's modes judge, which no extension registers. */
const BUILTINS = ["read", "grep", "find", "ls", WRITE_TOOL, EDIT_TOOL, BASH_TOOL, "powershell"];

/** The names a policy admits, as a sorted list a case can compare. */
function admitted(policy: ReturnType<typeof createRolePolicy>, names: readonly string[]): string[] {
	return names.filter((name) => policy.admits(name)).sort();
}

/** Every name the table is expected to know: the package's tools and the built-ins. */
const KNOWN = [...REGISTERED.map((entry) => entry.name), ...BUILTINS];

describe("the effect table", () => {
	test("has a row for every tool the package registers and every built-in", () => {
		const missing = KNOWN.filter((name) => !isClassified(name));
		expect(missing, "classify it in lib/policy.ts, or the seat refuses it by name").toEqual([]);
	});

	test("names no tool that does not exist, so a rename cannot leave a row behind", () => {
		const stale = Object.keys(EFFECTS).filter((name) => !KNOWN.includes(name));
		expect(stale, "the tool this row named is gone; rename the row with it").toEqual([]);
	});

	test("gives every tool exactly one class, and the board's actions refine it", () => {
		for (const name of KNOWN) {
			const kind = classOfTool(name);
			expect(kind, name).toBeDefined();
		}
		// The board is one tool over sixteen actions: its reads are `none`, everything else is the board.
		expect(effectOf(BOARD_TOOL, { action: "list" })).toBe("none");
		expect(effectOf(BOARD_TOOL, { action: "add" })).toBe("board");
		expect(effectOf(BOARD_TOOL)).toBe("board");
	});

	test("answers nothing for a tool it does not know — the gap, not a default", () => {
		expect(effectOf("mcp__fs__read")).toBeUndefined();
		expect(effectOf("mcp__fs__read", { action: "list" })).toBeUndefined();
	});
});

describe("the roles", () => {
	test("the seat admits the seventeen names its list carried, and nothing else", () => {
		// The list `LEAD_ALLOWED_TOOLS` was written by hand before this card: readers, the trackers,
		// the round's own surfaces, the pinned child, and the git reader.
		const replaced = [
			"read",
			"grep",
			"find",
			"ls",
			READ_DOC_TOOL,
			"run_doctor",
			"web_search",
			"web_fetch",
			"todo",
			"goal",
			"question",
			PLAN_TOOL,
			BOARD_TOOL,
			TEAM_TOOL,
			SESSION_TOOL,
			GIT_TOOL,
			SUBAGENT_TOOL,
		];
		const seat = createRolePolicy(ROLES.seat);
		expect(admitted(seat, KNOWN)).toEqual([...replaced].sort());
		// The export the docs gate reads is derived from the role, so the page cannot drift from it.
		expect([...LEAD_ALLOWED_TOOLS].sort()).toEqual([...replaced].sort());
	});

	test("plan admits the names it listed plus the doctor and the git reader its class now covers", () => {
		const replaced = [...PLAN_ALLOWED_TOOLS, "run_doctor", GIT_TOOL];
		const planning = createRolePolicy(ROLES.planning, { annotations: () => undefined });
		expect(admitted(planning, KNOWN)).toEqual([...replaced].sort());
	});

	test("rewind admits the readers, the trackers, the git reader and the readers its annotation door opens", () => {
		const replaced = [
			...WORKSPACE_READERS,
			"web_search",
			"web_fetch",
			"run_doctor",
			"todo",
			"goal",
			"question",
			GIT_TOOL,
		];
		const reading = createRolePolicy(ROLES.reading, { annotations: () => undefined });
		expect(admitted(reading, KNOWN)).toEqual([...replaced].sort());
	});
});

describe("the gap at each door", () => {
	test("the seat refuses a tool with no class, and names the gap rather than the tool alone", () => {
		const seat = createRolePolicy(ROLES.seat);
		expect(seat.admits("mcp__fs__read")).toBe(false);
		expect(seat.classOf("mcp__fs__read")).toBeUndefined();
		expect(seat.isAllowed("mcp__fs__read")).toBe(false);
	});

	test("plan blocks an unannotated unknown and admits an annotated one, which is its door", () => {
		const unannotated = createRolePolicy(ROLES.planning, { annotations: () => undefined });
		expect(unannotated.check("mcp__fs__read")?.block).toBe(true);
		const annotated = createRolePolicy(ROLES.planning, {
			annotations: () => ({ readOnlyHint: true }),
		});
		expect(annotated.check("mcp__fs__read")).toBeUndefined();
	});

	test("the seat takes no annotation as testimony, whatever a tool claims about itself", () => {
		const seat = createRolePolicy(ROLES.seat, { annotations: () => ({ readOnlyHint: true }) });
		expect(seat.isAllowed("mcp__fs__read")).toBe(false);
	});
});
