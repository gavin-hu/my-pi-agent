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
	isFileWrite,
	isWork,
	ROLES,
	takesPath,
	WORKSPACE_READERS,
} from "../lib/host/policy.ts";
import { LEAD_ALLOWED_TOOLS } from "../extensions/board/runtime.ts";
import { PLAN_ALLOWED_TOOLS, BLOCKED_GUIDANCE } from "../extensions/plan/policy.ts";
import { BOARD_ACTIONS, CARD_ACTIONS } from "../lib/workflow/actions.ts";
import {
	BASH_TOOL,
	BOARD_TOOL,
	CARD_TOOL,
	EDIT_TOOL,
	GIT_TOOL,
	GOAL_TOOL,
	JOB_TOOL,
	PLAN_TOOL,
	READ_DOC_TOOL,
	SESSION_TOOL,
	SUBAGENT_TOOL,
	TODO_TOOL,
	WATCH_TOOL,
	WRITE_TOOL,
} from "../lib/host/tool-names.ts";
import type { ToolAnnotations } from "@earendil-works/pi-coding-agent";
import { REGISTERED } from "./helpers/registry.ts";
import { registeredTools } from "./helpers/registered.ts";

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
		expect(effectOf(BOARD_TOOL, { action: "read" })).toBe("none");
		expect(effectOf(BOARD_TOOL, { action: "add" })).toBe("board");
		expect(effectOf(CARD_TOOL, { action: "show" })).toBe("none");
		expect(effectOf(CARD_TOOL, { action: "take" })).toBe("board");
		expect(effectOf(BOARD_TOOL)).toBe("board");
	});

	test("answers nothing for a tool it does not know — the gap, not a default", () => {
		expect(effectOf("mcp__fs__read")).toBeUndefined();
		expect(effectOf("mcp__fs__read", { action: "list" })).toBeUndefined();
	});
});

describe("the work question", () => {
	/** The two tools whose answer a result carries, so no class can give it. */
	const PER_CALL = [BOARD_TOOL, CARD_TOOL, SUBAGENT_TOOL];

	test("every class answers for its own tools, and the two a result decides are asked of it instead", () => {
		for (const name of KNOWN) {
			if (PER_CALL.includes(name)) continue;
			// One fact, read once: the class a row already carries, not a second list of names.
			expect(isWork(name), name).toBe(classOfTool(name) === "tree" || classOfTool(name) === "process");
		}
	});

	test("a call that moves the checkout or starts a process is work, and its own hint is never consulted", () => {
		// The drift this cluster replaces: `worktree`, `job` and `watch` declare no hint, so a name list
		// plus `readOnlyHint` counted all three as nothing — while `worktree enter` moves the checkout
		// and the other two start a command in it. The row already said so, and nothing had to be added.
		for (const name of ["worktree", JOB_TOOL, WATCH_TOOL]) expect(isWork(name), name).toBe(true);
		// The trackers write, with a false hint, and touch nothing in the checkout.
		for (const name of [TODO_TOOL, GOAL_TOOL, PLAN_TOOL, "memory"]) {
			expect(isWork(name, { readOnlyHint: false }), name).toBe(false);
		}
	});

	test("the board's two tools are work only for the verbs that run something in a tree", () => {
		// `board` writes the agent directory and touches no checkout; the card's `land` fetches, merges
		// and pushes, and `present` is the one verb whose effect the lane decides — so a review's
		// presentation is a run and an approval's is a write to the board.
		for (const action of BOARD_ACTIONS)
			expect(isWork(BOARD_TOOL, { readOnlyHint: false }, { action }), action).toBe(false);
		for (const action of CARD_ACTIONS) {
			expect(isWork(CARD_TOOL, { readOnlyHint: false }, { action }), action).toBe(action === "land");
		}
		expect(isWork(CARD_TOOL, { readOnlyHint: false }, { action: "present", sign: "review" })).toBe(true);
		expect(isWork(CARD_TOOL, { readOnlyHint: false }, { action: "present", sign: "approve" })).toBe(false);
		// No action to read, or one the table does not name, is not work: a missed reminder costs
		// nothing, a spent request costs a turn.
		for (const name of [BOARD_TOOL, CARD_TOOL]) {
			expect(isWork(name, { readOnlyHint: false })).toBe(false);
			expect(isWork(name, undefined, { action: "nonesuch" })).toBe(false);
		}
	});

	test("a child is work only in the mode its result publishes", () => {
		expect(isWork(SUBAGENT_TOOL, { readOnlyHint: false }, { readOnly: false })).toBe(true);
		expect(isWork(SUBAGENT_TOOL, { readOnlyHint: false }, { readOnly: true })).toBe(false);
		expect(isWork(SUBAGENT_TOOL, { readOnlyHint: false })).toBe(false);
	});

	test("a tool with no row is the gap: only its own hint can say, and only when it claims to write", () => {
		expect(isWork("some_mcp_tool")).toBe(false);
		expect(isWork("some_mcp_tool", { readOnlyHint: true })).toBe(false);
		expect(isWork("some_mcp_tool", { readOnlyHint: false })).toBe(true);
	});

	test("a file write is work that is not a process, because a command cannot be told from a read by name", () => {
		expect(isFileWrite(WRITE_TOOL)).toBe(true);
		expect(isFileWrite(EDIT_TOOL)).toBe(true);
		expect(isFileWrite("worktree")).toBe(true);
		for (const name of [BASH_TOOL, "powershell", JOB_TOOL, WATCH_TOOL]) expect(isFileWrite(name), name).toBe(false);
		expect(isFileWrite(CARD_TOOL, undefined, { action: "present", sign: "review" })).toBe(true);
		expect(isFileWrite(CARD_TOOL, undefined, { action: "contract" })).toBe(false);
		expect(isFileWrite(SUBAGENT_TOOL, undefined, { readOnly: true })).toBe(false);
		expect(isFileWrite(PLAN_TOOL, { readOnlyHint: false })).toBe(false);
		expect(isFileWrite("some_mcp_tool", { readOnlyHint: false })).toBe(true);
	});
});

describe("the roles", () => {
	test("the seat admits the names its list carries, and nothing else", () => {
		// The list `LEAD_ALLOWED_TOOLS` was written by hand before this card: readers, the trackers,
		// the round's own surfaces, the pinned child, and the git reader. `team` left it with the tool.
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
			CARD_TOOL,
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
		const planning = createRolePolicy(ROLES.planning, { tools: () => undefined });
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
		const reading = createRolePolicy(ROLES.reading, { tools: () => undefined });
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
		const unannotated = createRolePolicy(ROLES.planning, { tools: () => undefined });
		expect(unannotated.check("mcp__fs__read")?.block).toBe(true);
		const annotated = createRolePolicy(ROLES.planning, {
			tools: () => ({ annotations: { readOnlyHint: true }, parameters: { type: "object", properties: {} } }),
		});
		expect(annotated.check("mcp__fs__read")).toBeUndefined();
	});

	test("the seat takes no annotation as testimony, whatever a tool claims about itself", () => {
		const seat = createRolePolicy(ROLES.seat, {
			tools: () => ({ annotations: { readOnlyHint: true } }),
		});
		expect(seat.isAllowed("mcp__fs__read")).toBe(false);
	});
});

describe("the annotation door and the schema", () => {
	/** A planning policy whose one unknown tool is the registration given, and nothing else. */
	const doorOver = (registration: { annotations?: ToolAnnotations; parameters?: unknown } | undefined) =>
		createRolePolicy(ROLES.planning, { tools: () => registration, guidance: BLOCKED_GUIDANCE });

	test("refuses a hinted tool whose schema names a path, and says which door closed", () => {
		const policy = doorOver({
			annotations: { readOnlyHint: true },
			parameters: { type: "object", properties: { filePath: { type: "string" } } },
		});
		expect(policy.isAllowed("mcp__fs__read")).toBe(false);
		const refusal = policy.check("mcp__fs__read");
		expect(refusal?.block).toBe(true);
		expect(refusal?.reason).toBe(
			'"mcp__fs__read" takes a file path and is not a known reader. Call `plan` action `exit` and get approval before using it.',
		);
	});

	test("refuses a hinted tool whose schema does not enumerate its properties", () => {
		// An unenumerable schema — none at all, or `additionalProperties` beside the names — cannot be
		// shown path-free, so the hint alone opens nothing.
		for (const parameters of [
			undefined,
			{ type: "object" },
			{ type: "object", properties: { query: { type: "string" } }, additionalProperties: true },
		]) {
			const policy = doorOver({ annotations: { readOnlyHint: true }, parameters });
			expect(takesPath(parameters), JSON.stringify(parameters)).toBe(true);
			expect(policy.check("mcp__loose")?.block, JSON.stringify(parameters)).toBe(true);
		}
	});

	test("admits a hinted tool whose enumerated schema takes no path", () => {
		const parameters = { type: "object", properties: { query: { type: "string" }, limit: { type: "number" } } };
		expect(takesPath(parameters)).toBe(false);
		expect(doorOver({ annotations: { readOnlyHint: true }, parameters }).check("mcp__search")).toBeUndefined();
	});

	test("admits git under planning, the grant carrying it rather than the hint its schema closes", async () => {
		// The path door is the *hint's* door: `git` takes a path, and is admitted because `none` is a
		// grant, which is how a reader with a path stays available while a hint with one does not.
		const git = (await registeredTools()).find((tool) => tool.name === GIT_TOOL);
		expect(git?.annotations?.readOnlyHint).toBe(true);
		expect(takesPath(git?.parameters), "the seat's git reader takes a path").toBe(true);
		const planning = createRolePolicy(ROLES.planning, { tools: (name) => (name === GIT_TOOL ? git : undefined) });
		expect(planning.admits(GIT_TOOL)).toBe(true);
		expect(planning.check(GIT_TOOL)).toBeUndefined();
	});

	test("no shipped tool that takes a path is admitted by a hint, only by a grant", async () => {
		// The sweep over what this package actually registers: every tool whose schema takes a path is
		// admitted by its class or the role's judgement, so the door added above closes no real tool.
		const shipped = await registeredTools();
		const offenders: string[] = [];
		for (const [role, policy] of [
			["planning", createRolePolicy(ROLES.planning, { tools: (name) => shipped.find((t) => t.name === name) })],
			["reading", createRolePolicy(ROLES.reading, { tools: (name) => shipped.find((t) => t.name === name) })],
		] as const) {
			for (const tool of shipped) {
				if (tool.annotations?.readOnlyHint !== true || !takesPath(tool.parameters)) continue;
				if (!policy.isAllowed(tool.name)) continue;
				if (!policy.admits(tool.name)) offenders.push(`${role}: "${tool.name}" takes a path and only a hint admits it`);
			}
		}
		expect(offenders, "a path-carrying tool must be admitted by a grant, or not at all").toEqual([]);
	});
});
