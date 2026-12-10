/**
 * The effect table against the tools that exist, and each surviving mode against the list it replaced.
 *
 * The walk is the anti-drift device this refactor stands on: `registeredTools()` is every tool the
 * package registers, loaded the way Pi loads it, so a renamed or newly registered tool fails here
 * until its row exists. Each mode is one record through `stack`, and its admitted set is frozen
 * here as data — the names the hand-kept list carried, written out — so a widened grant fails here.
 *
 * The board's own record is gone (#1173): a seat narrows nothing and refuses nothing, so there is no
 * mode to freeze. Admission is `write-gate.ts`'s, and its sentences are frozen in `write-gate.test.ts`.
 */

import { describe, expect, test } from "bun:test";
import type { ExtensionAPI, ToolAnnotations } from "@earendil-works/pi-coding-agent";
import { planMode } from "../extensions/plan/policy.ts";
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
	SUBAGENT_TOOL,
	TODO_TOOL,
	WATCH_TOOL,
	WRITE_TOOL,
} from "../lib/host/tool-names.ts";
import { BOARD_ACTIONS, CARD_ACTIONS } from "../lib/record/workflow/actions.ts";
import { registeredTools } from "./helpers/registered.ts";

/** The built-in tools this package's modes judge, which no extension registers. */
const BUILTINS = ["read", "grep", "find", "ls", WRITE_TOOL, EDIT_TOOL, BASH_TOOL, "powershell"];

/** Every name the table is expected to know: the package's tools and the built-ins. */
const KNOWN = [...(await registeredTools()).map((tool) => tool.name), ...BUILTINS];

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

	test("the git table refines the reader by verb: none, remote, or tree", () => {
		// One tool over sixteen verbs, so its default class is the reader's: that is the answer a mode's
		// active-set filter reads, and an absent action has to keep the tool visible while planning.
		expect(effectOf(GIT_TOOL)).toBe("none");
		expect(effectOf(GIT_TOOL, { action: "log" })).toBe("none");
		expect(effectOf(GIT_TOOL, { action: "fetch" })).toBe("remote");
		expect(effectOf(GIT_TOOL, { action: "push" })).toBe("remote");
		for (const action of ["commit", "restore", "switch", "branch"])
			expect(effectOf(GIT_TOOL, { action }), action).toBe("tree");
		expect(effectOf(GIT_TOOL, { action: "nonesuch" })).toBe("none");
	});

	test("answers nothing for a tool it does not know — the gap, not a default", () => {
		expect(effectOf("mcp__fs__read")).toBeUndefined();
		expect(effectOf("mcp__fs__read", { action: "list" })).toBeUndefined();
	});
});

describe("the work question", () => {
	/** The tools whose answer a result carries, so no class can give it. */
	const PER_CALL = [BOARD_TOOL, CARD_TOOL, GIT_TOOL, SUBAGENT_TOOL];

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

	test("a git write is work and a git read is not, read off the verb the result carries", () => {
		// The classification, not the refusal: this says a commit counts as work for the todo nudge. The
		// lane that refuses it is `extensions/board/write-gate.test.ts`'s, and plan mode's is its own.
		// The second half of the tool's split: a commit changes the tree, so the todo nudge owes a
		// reminder; a status or a log changes nothing, and counting one would spend a model request.
		for (const action of ["commit", "restore", "switch", "branch", "fetch", "push"])
			expect(isWork(GIT_TOOL, { readOnlyHint: false }, { action }), action).toBe(true);
		for (const action of ["status", "diff", "log", "show", "blame", "describe"])
			expect(isWork(GIT_TOOL, { readOnlyHint: false }, { action }), action).toBe(false);
		expect(isWork(GIT_TOOL, { readOnlyHint: false })).toBe(false);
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

	/** The sets, frozen: the names each hand-kept list carried, written out, so this file is the
	 * record of what those lists were. Plan's eleven plus git. */
	const FROZEN = {
		plan: "read grep find ls read_doc todo goal question web_search web_fetch subagent git",
		rewind: "read grep find ls read_doc web_search web_fetch todo goal question git",
	};
	const frozen = (names: string): string[] => names.split(" ").sort();

	test("plan holds the names its list carried, plus the git reader its class covers", () => {
		expect(admitted(stack([plan]), KNOWN)).toEqual(frozen(FROZEN.plan));
	});

	test("rewind holds the readers, the trackers and the git reader its annotation door opened", () => {
		const policy = stack([REWIND], { tools: () => undefined });
		expect(admitted(policy, KNOWN)).toEqual(frozen(FROZEN.rewind));
	});

	/** One name from every class, with the answer each frozen set gives it. */
	const SAMPLE: ReadonlyArray<readonly [string, boolean, boolean]> = [
		// name, plan, rewind
		["read", true, true], // a reader
		[READ_DOC_TOOL, true, true], // a reader
		[TODO_TOOL, true, true], // a tracker
		[QUESTION_TOOL, true, true], // a tracker
		[PLAN_TOOL, false, false], // the plan file: not plan's own
		[BASH_TOOL, false, false], // process, with no read-only form in either mode
		["powershell", false, false], // process, with no read-only form
		[WRITE_TOOL, false, false], // tree
		[EDIT_TOOL, false, false], // tree
		[SUBAGENT_TOOL, true, false], // tree, judged and pinned
		[BOARD_TOOL, false, false], // board: one tool, read and write verbs
		[CARD_TOOL, false, false], // board, the same shape
		["memory", false, false], // session
		["open_path", false, false], // session
		["code_review", false, false], // board
		["mcp__fs__read", false, false], // the gap: no row
	];

	test("every class answers the sample name by name", () => {
		const policies = [stack([plan]), stack([REWIND])] as const;
		for (const [name, ...answers] of SAMPLE) {
			answers.forEach((answer, index) => expect(policies[index].allows(name), name).toBe(answer));
		}
	});
});

describe("the cell: planning beside a second record", () => {
	// Two records in one stack: grants intersect, and the judges and hatches union. The board's own
	// record is gone (#1173), so the second is the read-only one rewind runs — the cell's point is the
	// composition, not which mode supplies it.
	const both = stack([planMode(piWith([])), REWIND]);

	test("keeps plan's own sentence and the readers both records grant", () => {
		expect(both.admits(BOARD_TOOL, { action: "read" })).toBe(false);
		expect(both.check(CARD_TOOL, { action: "take" })?.reason).toBe(
			'"card" is not read-only. Reads still work (`read`, `grep`, `ls`, and the `git` tool). Leave the mode with `plan` action `cancel`.',
		);
		// Neither record grants a process, so the shell is the class's to refuse, in the mode's hatch.
		expect(both.check(BASH_TOOL, { command: "git log" })?.reason).toBe(
			'"bash" is not read-only. Reads still work (`read`, `grep`, `ls`, and the `git` tool). Leave the mode with `plan` action `cancel`.',
		);
	});

	test("intersects the grants rather than widening to the wider record", () => {
		expect(both.allows(WRITE_TOOL)).toBe(false);
		expect(both.allows(GIT_TOOL)).toBe(true);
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

	test("the shell's refusal is the class's, with the hatch every refusal ends on", () => {
		expect(plan.check(BASH_TOOL, { command: "git log" })?.reason).toBe(
			'"bash" is not read-only. Reads still work (`read`, `grep`, `ls`, and the `git` tool). Leave the mode with `plan` action `cancel`.',
		);
		expect(plan.allows(BASH_TOOL)).toBe(false);
	});

	test("the board and the card are refused by class, in the mode's hatch and no verb of theirs", () => {
		// The mode knows no board or card verb any more: both tools are one mutating tool each, so
		// the class sentence is the whole refusal, and the exit it names is the one always legal.
		for (const [toolName, input] of [
			[BOARD_TOOL, { action: "add" }],
			[CARD_TOOL, { action: "take" }],
		] as const) {
			const reason = plan.check(toolName, input)?.reason ?? "";
			expect(reason).toBe(
				`"${toolName}" is not read-only. Reads still work (\`read\`, \`grep\`, \`ls\`, and the \`git\` tool). Leave the mode with \`plan\` action \`cancel\`.`,
			);
			expect(reason).not.toContain("changes the");
		}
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
			'"mcp__fs__read" takes a file path and is not a known reader. Reads still work (`read`, `grep`, `ls`, and the `git` tool). Leave the mode with `plan` action `cancel`.',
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

	test("keeps git available while planning by its grant, and refuses its writes by its judge", async () => {
		// The path door is the *hint's* door: `git` takes a path, and is admitted because `none` is a
		// grant — which is how one tool can hold both halves while only one of them may run here.
		const git = (await registeredTools()).find((tool) => tool.name === GIT_TOOL);
		expect(takesPath(git?.parameters), "the git tool takes a path").toBe(true);
		const planning = stack([planMode(piWith([]))], { tools: (name) => (name === GIT_TOOL ? git : undefined) });
		expect(planning.allows(GIT_TOOL)).toBe(true);
		expect(planning.check(GIT_TOOL, { action: "log" })).toBeUndefined();
		const refusal = planning.check(GIT_TOOL, { action: "commit" });
		expect(refusal?.block).toBe(true);
		expect(refusal?.reason).toContain("changes the repository");
		// A name-level question is the grant's, not the judge's: the schema requires `action`, so the
		// absence of one is refused by the host before this mode is ever asked.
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
