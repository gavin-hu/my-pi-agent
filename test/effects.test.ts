/**
 * The effect table against the tools that exist, each mode against the list it replaced, and the
 * cell no mode had before: planning while holding the seat.
 *
 * The walk is the anti-drift device this refactor stands on: `REGISTERED` is every tool the package
 * registers, imported from the module that registers it, so a renamed or newly registered tool fails
 * here until its row exists. Each mode is one record through `stack`, and its admitted set is frozen
 * here as data — the names the hand-kept list carried, written out — so a widened grant fails here.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ToolAnnotations } from "@earendil-works/pi-coding-agent";
import {
	classOfTool,
	EFFECTS,
	effectOf,
	isClassified,
	isFileWrite,
	isWork,
	type Mode,
	type Policy,
	stack,
	takesPath,
} from "../lib/host/policy.ts";
import { LEAD_ALLOWED_TOOLS } from "../extensions/board/runtime.ts";
import { seatMode } from "../extensions/board/seat-mode.ts";
import { planMode } from "../extensions/plan/policy.ts";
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
	QUESTION_TOOL,
	READ_DOC_TOOL,
	SUBAGENT_READ_ONLY_PARAM,
	SUBAGENT_TOOL,
	TODO_TOOL,
	WATCH_TOOL,
	WRITE_TOOL,
} from "../lib/host/tool-names.ts";
import { REGISTERED } from "./helpers/registry.ts";
import { registeredTools } from "./helpers/registered.ts";

/** The built-in tools this package's modes judge, which no extension registers. */
const BUILTINS = ["read", "grep", "find", "ls", WRITE_TOOL, EDIT_TOOL, BASH_TOOL, "powershell"];

/** Every name the table is expected to know: the package's tools and the built-ins. */
const KNOWN = [...REGISTERED.map((entry) => entry.name), ...BUILTINS];

/** A host with the tools a mode resolves: none, unless a case names some. */
const piWith = (tools: Array<{ name: string; annotations?: ToolAnnotations; parameters?: unknown }>) =>
	({ getAllTools: () => tools }) as unknown as Pick<ExtensionAPI, "getAllTools">;

/** The names a policy allows, as a sorted list a case can compare. */
function admitted(policy: Policy, names: readonly string[]): string[] {
	return names.filter((name) => policy.allows(name)).sort();
}

/** Rewind's read-only filter, as the record a stack can hold it in. */
const REWIND: Mode = { name: "rewind", grants: ["none"], annotations: true, hatch: "" };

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

describe("the modes", () => {
	/** Plan's record over a host with no tools, so its door has nothing to open. */
	const plan = planMode(piWith([]));
	/** The seat's record with a pin that always succeeds: this file asks it by name, never a pin. */
	const seat = seatMode(() => undefined);

	/** The three sets, frozen: the names each hand-kept list carried, written out, so this file is the
	 * record of what those lists were. The seat's seventeen; plan's fourteen plus the doctor and git. */
	const FROZEN = {
		seat: "read grep find ls read_doc run_doctor web_search web_fetch todo goal question plan board card session git subagent",
		plan: "read grep find ls read_doc todo goal bash question web_search web_fetch subagent board card run_doctor git",
		rewind: "read grep find ls read_doc web_search web_fetch run_doctor todo goal question git",
	};
	const frozen = (names: string): string[] => names.split(" ").sort();

	test("the seat holds the names its list carried, and keeps the shell only to word a refusal", () => {
		const policy = stack([seat]);
		// The export the docs gate reads is the record's own set, so the page cannot drift from it.
		expect([...LEAD_ALLOWED_TOOLS].sort()).toEqual(frozen(FROZEN.seat));
		// `allows` is the name-level gate, not the set: the judged shell answers true so a call already
		// in flight can be refused in the seat's words, while the set never offers one (`inSeatSet`).
		expect(admitted(policy, KNOWN)).toEqual(frozen(`${FROZEN.seat} ${BASH_TOOL}`));
		expect(policy.admits(BASH_TOOL, { command: "git log" })).toBe(false);
	});

	test("plan holds the names its list carried, plus the doctor and the git reader its class covers", () => {
		expect(admitted(stack([plan]), KNOWN)).toEqual(frozen(FROZEN.plan));
	});

	test("rewind holds the readers, the trackers and the git reader its annotation door opened", () => {
		const policy = stack([REWIND], { tools: () => undefined });
		expect(admitted(policy, KNOWN)).toEqual(frozen(FROZEN.rewind));
	});

	/** One name from every class, with the answer each frozen set gives it. */
	const SAMPLE: ReadonlyArray<readonly [string, boolean, boolean, boolean]> = [
		// name, seat, plan, rewind
		["read", true, true, true], // a reader
		[READ_DOC_TOOL, true, true, true], // a reader
		[TODO_TOOL, true, true, true], // a tracker
		[QUESTION_TOOL, true, true, true], // a tracker
		[PLAN_TOOL, true, false, false], // the plan file: the seat's session, and not plan's own
		[BASH_TOOL, true, true, false], // judged by both, held by neither
		["powershell", false, false, false], // process, with no read-only form
		[WRITE_TOOL, false, false, false], // tree
		[EDIT_TOOL, false, false, false], // tree
		[SUBAGENT_TOOL, true, true, false], // tree, judged and pinned
		[BOARD_TOOL, true, true, false], // board
		[CARD_TOOL, true, true, false], // board
		["memory", false, false, false], // session, declined by the seat
		["open_path", false, false, false], // session, declined
		["code_review", false, false, false], // board, declined
		["mcp__fs__read", false, false, false], // the gap: no row
	];

	test("every class answers the sample name by name", () => {
		const policies = [stack([seat]), stack([plan]), stack([REWIND])] as const;
		for (const [name, ...answers] of SAMPLE) {
			answers.forEach((answer, index) => expect(policies[index].allows(name), name).toBe(answer));
		}
	});
});

describe("the cell: planning while holding the seat", () => {
	// Two records in one stack: grants intersect, and the judges and denials union.
	const both = stack([planMode(piWith([])), seatMode(() => undefined)]);

	test("admits the board's read, refuses its write, and holds no shell at all", () => {
		expect(both.admits(BOARD_TOOL, { action: "read" })).toBe(true);
		expect(both.check(CARD_TOOL, { action: "take" })?.reason).toBe(
			"Plan mode: `take` changes the card — only `show` reads it; take the card before you plan, and record its plan once the plan is approved. Call `plan` action `exit` and get approval before using it.",
		);
		// The seat grants no process, and judges every shell itself rather than by grammar.
		expect(both.check(BASH_TOOL, { command: "git log" })?.reason).toBe(
			"The seat is coordination: `git` reads the repository; `/lead drop` gives the tools back before running a shell.",
		);
		expect(both.check(BASH_TOOL, { command: "rm -rf x" })?.reason).toBe(
			'only read-only git commands run in the shell while planning (got "rm"). Use the read, grep, find, and ls tools for files. Call `plan` action `exit` and get approval before using it.',
		);
	});

	test("refuses the seat's denied names and the tree, and pins the child once", () => {
		expect(both.check("memory", {})?.reason).toBe('"memory" is not read-only.');
		expect(both.check(WRITE_TOOL, {})?.reason).toBe(
			'"write" is not read-only. Call `plan` action `exit` and get approval before using it.',
		);
		const pin =
			'the registered "subagent" tool does not support read-only delegation; explore with the structured tools instead.';
		const refusal = both.check(SUBAGENT_TOOL, {})?.reason ?? "";
		expect(refusal).toBe(`${pin} Call \`plan\` action \`exit\` and get approval before using it.`);
		// One sentence from the record that refuses, not one from each mode: a second copy is the bug.
		expect(refusal.split(pin)).toHaveLength(2);
	});

	test("a child that can honour the flag is pinned rather than refused", () => {
		const input: Record<string, unknown> = {};
		const capable = piWith([{ name: SUBAGENT_TOOL, parameters: { properties: { [SUBAGENT_READ_ONLY_PARAM]: {} } } }]);
		const planning = stack([planMode(capable), seatMode(() => undefined)]);
		expect(planning.admits(SUBAGENT_TOOL, input)).toBe(true);
		expect(input[SUBAGENT_READ_ONLY_PARAM]).toBe(true);
	});
});

describe("a mode is data", () => {
	test("a third mode built here is admitted and refused by the stack, with no module edited", () => {
		const scratch: Mode = {
			name: "scratch",
			grants: ["none", "process"],
			deny: [WATCH_TOOL],
			annotations: true,
			hatch: "Leave scratch mode first.",
		};
		const door = { annotations: { readOnlyHint: true }, parameters: { properties: {} } };
		const policy = stack([scratch], { tools: (name) => (name === "mcp__safe" ? door : undefined) });
		for (const name of ["read", "grep", BASH_TOOL, "powershell", JOB_TOOL])
			expect(policy.allows(name), name).toBe(true);
		for (const name of [WATCH_TOOL, WRITE_TOOL, BOARD_TOOL, PLAN_TOOL, "mcp__hinted_path"]) {
			expect(policy.allows(name), name).toBe(false);
		}
		// The door this record opened, and the hatch it ends a refusal with.
		expect(policy.allows("mcp__safe")).toBe(true);
		expect(policy.check(WRITE_TOOL, {})?.reason).toBe('"write" is not read-only. Leave scratch mode first.');
	});
});

describe("the refusals, to the byte", () => {
	const plan = stack([planMode(piWith([]))]);

	test("the shell's git-only sentence, with the readers and the exit plan has always named", () => {
		expect(plan.check(BASH_TOOL, { command: "git log" })).toBeUndefined();
		expect(plan.check(BASH_TOOL, { command: "git log | cat" })?.reason).toBe(
			"a `|` is refused even inside quotes while planning, because this guard reads no quoting — write the argument without it. Use the read, grep, find, and ls tools for files. Call `plan` action `exit` and get approval before using it.",
		);
	});

	test("the board's two verb refusals, and the hatch one space after the full stop", () => {
		// An empty guidance left two spaces before the hatch; `boardJudge`'s `.trimEnd()` is the fix.
		const reasons = [
			plan.check(BOARD_TOOL, { action: "add" })?.reason,
			plan.check(CARD_TOOL, { action: "take" })?.reason,
			stack([seatMode(() => undefined)]).check(CARD_TOOL, { action: "take" })?.reason,
		];
		expect(reasons[0]).toBe(
			"Plan mode: `add` changes the board — only `read` or `state` read it; take the card before you plan, and record its plan once the plan is approved. Call `plan` action `exit` and get approval before using it.",
		);
		expect(reasons[1]).toBe(
			"Plan mode: `take` changes the card — only `show` reads it; take the card before you plan, and record its plan once the plan is approved. Call `plan` action `exit` and get approval before using it.",
		);
		// The seat appends no hatch of its own: its one door is already in the sentence.
		expect(reasons[2]).toBe(
			"Plan mode: `take` changes the card — only `show` reads it; take the card before you plan, and record its plan once the plan is approved.",
		);
		for (const reason of reasons) expect(reason).not.toContain("  ");
	});
});

describe("the gap at each door", () => {
	const seat = stack([seatMode(() => undefined)]);

	test("the seat names the gap rather than the tool alone, and takes no annotation as testimony", () => {
		expect(seat.allows("mcp__fs__read")).toBe(false);
		expect(effectOf("mcp__fs__read")).toBeUndefined();
		expect(seat.check("mcp__fs__read", {})?.reason).toBe('"mcp__fs__read" is not read-only.');
		// The seat's record opens no door, so a tool's own claim adds nothing to its answer.
		const claimed = stack([seatMode(() => undefined)], { tools: () => ({ annotations: { readOnlyHint: true } }) });
		expect(claimed.allows("mcp__fs__read")).toBe(false);
	});
});

describe("the annotation door and the schema", () => {
	/** A plan mode's stack whose one unknown tool is the registration given, and nothing else. */
	const doorOver = (registration: { annotations?: ToolAnnotations; parameters?: unknown } | undefined) =>
		stack([planMode(piWith([]))], { tools: () => registration });

	test("refuses a hinted tool whose schema names a path, and says which door closed", () => {
		const policy = doorOver({
			annotations: { readOnlyHint: true },
			parameters: { type: "object", properties: { filePath: { type: "string" } } },
		});
		expect(policy.allows("mcp__fs__read")).toBe(false);
		expect(policy.check("mcp__fs__read")?.reason).toBe(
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
			expect(policy.allows("mcp__loose"), JSON.stringify(parameters)).toBe(false);
		}
	});

	test("admits a hinted tool whose enumerated schema takes no path", () => {
		const parameters = { type: "object", properties: { query: { type: "string" }, limit: { type: "number" } } };
		expect(takesPath(parameters)).toBe(false);
		expect(doorOver({ annotations: { readOnlyHint: true }, parameters }).allows("mcp__search")).toBe(true);
	});

	test("admits git under planning, the grant carrying it rather than the hint its schema closes", async () => {
		// The path door is the *hint's* door: `git` takes a path, and is admitted because `none` is a
		// grant, which is how a reader with a path stays available while a hint with one does not.
		const git = (await registeredTools()).find((tool) => tool.name === GIT_TOOL);
		expect(git?.annotations?.readOnlyHint).toBe(true);
		expect(takesPath(git?.parameters), "the seat's git reader takes a path").toBe(true);
		const planning = stack([planMode(piWith([]))], { tools: (name) => (name === GIT_TOOL ? git : undefined) });
		expect(planning.allows(GIT_TOOL)).toBe(true);
		expect(planning.check(GIT_TOOL)).toBeUndefined();
	});

	test("no shipped tool that takes a path is admitted by a hint, only by a grant", async () => {
		// The sweep over what this package actually registers: every tool whose schema takes a path is
		// admitted by its class or the mode's judgement, so the door added above closes no real tool.
		const shipped = await registeredTools();
		const lookup = (name: string) => shipped.find((tool) => tool.name === name);
		const offenders: string[] = [];
		for (const [mode, policy] of [
			["plan", stack([planMode(piWith([]))], { tools: lookup })],
			["rewind", stack([REWIND], { tools: lookup })],
		] as const) {
			for (const tool of shipped) {
				if (tool.annotations?.readOnlyHint !== true || !takesPath(tool.parameters)) continue;
				if (!policy.allows(tool.name)) continue;
				if (!policy.admits(tool.name)) offenders.push(`${mode}: "${tool.name}" takes a path and only a hint admits it`);
			}
		}
		expect(offenders, "a path-carrying tool must be admitted by a grant, or not at all").toEqual([]);
	});
});
