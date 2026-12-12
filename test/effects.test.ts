/**
 * The effect table against the tools that exist, and each mode's tiers against the calls that exist.
 *
 * The walk is the anti-drift device this refactor stands on: `registeredTools()` is every tool the
 * package registers, loaded the way Pi loads it, so a renamed or newly registered tool fails here
 * until its row exists. Each mode is then one record through `stack`, and what it answers is frozen
 * here as data — the tier of a call, and the names it keeps active — so a widened tier fails here.
 */

import { describe, expect, test } from "bun:test";
import type { ToolAnnotations } from "@earendil-works/pi-coding-agent";
import { planMode } from "@gavin-hu/pi-bytefly/extensions/plan/policy.ts";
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
	type Tier,
} from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import {
	BASH_TOOL,
	CARD_TOOL,
	CODE_REVIEW_TOOL,
	EDIT_TOOL,
	GIT_TOOL,
	GOAL_TOOL,
	JOB_TOOL,
	MEMORY_TOOL,
	PLAN_TOOL,
	QUESTION_TOOL,
	READ_DOC_TOOL,
	SUBAGENT_TOOL,
	TEAM_TOOL,
	TODO_TOOL,
	WATCH_TOOL,
	WEB_FETCH_TOOL,
	WEB_SEARCH_TOOL,
	WRITE_TOOL,
} from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { CARD_ACTIONS, TEAM_ACTIONS } from "@gavin-hu/pi-bytefly/lib/record/workflow/actions.ts";
import { registeredTools } from "./helpers/registered.ts";

/** The built-in tools this package's modes judge, which no extension registers. */
const BUILTINS = ["read", "grep", "find", "ls", WRITE_TOOL, EDIT_TOOL, BASH_TOOL, "powershell"];

/** Every name the table is expected to know: the package's tools and the built-ins. */
const KNOWN = [...(await registeredTools()).map((tool) => tool.name), ...BUILTINS];

/** The names a policy keeps active, as a sorted list a case can compare. */
function active(policy: Policy, names: readonly string[]): string[] {
	return names.filter((name) => policy.allows(name)).sort();
}

/** Rewind's read-only filter, as the record a stack can hold it in. */
const REWIND: Mode = { name: "rewind", tiers: { none: "allow" }, door: "ask", hatch: "" };

describe("the effect table", () => {
	test("has a row for every tool the package registers and every built-in", () => {
		const missing = KNOWN.filter((name) => !isClassified(name));
		expect(missing, "classify it in lib/host/policy.ts, or the modes refuse it by name").toEqual([]);
	});

	test("names no tool that does not exist, so a rename cannot leave a row behind", () => {
		const stale = Object.keys(EFFECTS).filter((name) => !KNOWN.includes(name));
		expect(stale, "the tool this row named is gone; rename the row with it").toEqual([]);
	});

	test("gives every tool exactly one class, and the collection's actions refine it", () => {
		for (const name of KNOWN) expect(classOfTool(name), name).toBeDefined();
		expect(effectOf(CARD_TOOL, { action: "list" })).toBe("none");
		expect(effectOf(CARD_TOOL, { action: "add" })).toBe("board");
		expect(effectOf(CARD_TOOL, { action: "show" })).toBe("none");
		expect(effectOf(CARD_TOOL, { action: "take" })).toBe("board");
		// The round's own tool: a send writes the bus, and `status` reads it.
		expect(effectOf(TEAM_TOOL, { action: "status" })).toBe("none");
		expect(effectOf(TEAM_TOOL, { action: "send" })).toBe("board");
		expect(effectOf(TEAM_TOOL)).toBe("board");
	});

	test("the git table refines the reader by verb: none, remote, or tree", () => {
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
	const PER_CALL = [TEAM_TOOL, CARD_TOOL, GIT_TOOL, SUBAGENT_TOOL];

	test("every class answers for its own tools, and the two a result decides are asked of it instead", () => {
		for (const name of KNOWN) {
			if (PER_CALL.includes(name)) continue;
			expect(isWork(name), name).toBe(classOfTool(name) === "tree" || classOfTool(name) === "process");
		}
	});

	test("a call that moves the checkout or starts a process is work, and its own hint is never consulted", () => {
		for (const name of ["worktree", JOB_TOOL, WATCH_TOOL]) expect(isWork(name), name).toBe(true);
		for (const name of [TODO_TOOL, GOAL_TOOL, PLAN_TOOL, MEMORY_TOOL]) {
			expect(isWork(name, { readOnlyHint: false }), name).toBe(false);
		}
	});

	test("the board's two tools are work only for the verbs that run something in a tree", () => {
		for (const action of TEAM_ACTIONS)
			expect(isWork(TEAM_TOOL, { readOnlyHint: false }, { action }), action).toBe(false);
		for (const action of CARD_ACTIONS)
			expect(isWork(CARD_TOOL, { readOnlyHint: false }, { action }), action).toBe(action === "land");
		expect(isWork(CARD_TOOL, { readOnlyHint: false }, { action: "present", sign: "review" })).toBe(true);
		expect(isWork(CARD_TOOL, { readOnlyHint: false }, { action: "present", sign: "approve" })).toBe(false);
		for (const name of [TEAM_TOOL, CARD_TOOL]) {
			expect(isWork(name, { readOnlyHint: false })).toBe(false);
			expect(isWork(name, undefined, { action: "nonesuch" })).toBe(false);
		}
	});

	test("a git write is work and a git read is not, read off the verb the result carries", () => {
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
	});
});

describe("the modes", () => {
	/** The one registration plan mode's pin reads: the `subagent` tool that declares `readOnly`. */
	const PINS = [{ name: SUBAGENT_TOOL, parameters: { type: "object", properties: { readOnly: { type: "boolean" } } } }];

	/** Plan's record, and the stack that reads it: the pin needs the registration, and no door opens. */
	const plan = () => stack([planMode()], { tools: (name) => PINS.find((tool) => tool.name === name) });

	/** The active sets, frozen: the names each mode keeps, so a widened class fails here. */
	const FROZEN = {
		// Everything but the tree, the process and the remote classes.
		plan: "card find git goal grep ls memory open_path question read read_doc team subagent todo web_fetch web_search plan",
		// Rewind's own: the readers, the trackers, and git's reader beside them.
		rewind: "read grep find ls read_doc web_search web_fetch todo goal question git",
	};
	const frozen = (names: string): string[] => names.split(" ").sort();

	test("plan keeps every ask-tier tool active, and every deny-tier one out", () => {
		expect(active(plan(), KNOWN)).toEqual(frozen(FROZEN.plan));
		// The two that made the old design look wrong: reads of the round and of a card.
		expect(plan().allows(TEAM_TOOL)).toBe(true);
		expect(plan().allows(CARD_TOOL)).toBe(true);
	});

	test("rewind keeps the readers, and a tree or a process out", () => {
		expect(active(stack([REWIND], { tools: () => undefined }), KNOWN)).toEqual(frozen(FROZEN.rewind));
	});

	/** One call from every class, with the tier each mode gives it. */
	const SAMPLE: ReadonlyArray<readonly [string, unknown, Tier, Tier]> = [
		// tool, input, plan, rewind
		["read", undefined, "allow", "allow"], // the readers
		[READ_DOC_TOOL, undefined, "allow", "allow"],
		["mcp__fs__read", undefined, "deny", "deny"], // the gap, with no hint at all
		[TODO_TOOL, undefined, "allow", "allow"], // a tracker
		[QUESTION_TOOL, undefined, "allow", "allow"],
		[PLAN_TOOL, { action: "write" }, "allow", "deny"], // the mode's own verbs, allowed by its rule
		[BASH_TOOL, { command: "git log" }, "deny", "deny"], // process
		["powershell", undefined, "deny", "deny"],
		[WRITE_TOOL, undefined, "deny", "deny"], // tree
		[EDIT_TOOL, undefined, "deny", "deny"],
		[SUBAGENT_TOOL, { readOnly: true }, "allow", "deny"], // tree, pinned and judged
		[CARD_TOOL, { action: "list" }, "allow", "allow"], // one tool, verbs that differ
		[CARD_TOOL, { action: "add" }, "ask", "deny"],
		[TEAM_TOOL, { action: "status" }, "allow", "allow"], // the round's read
		[TEAM_TOOL, { action: "send" }, "ask", "deny"],
		[CARD_TOOL, { action: "show", id: "1" }, "allow", "allow"],
		[CARD_TOOL, { action: "land", id: "1" }, "deny", "deny"], // work, refused before any rule
		[CODE_REVIEW_TOOL, { action: "new" }, "deny", "deny"],
		[MEMORY_TOOL, { action: "add" }, "ask", "deny"], // session
		["open_path", undefined, "allow", "deny"],
		[WEB_SEARCH_TOOL, undefined, "allow", "allow"],
		[WEB_FETCH_TOOL, { method: "GET" }, "allow", "allow"],
		[WEB_FETCH_TOOL, { method: "POST" }, "ask", "allow"], // a rule lifts the body that leaves
	];

	test("every class answers the sample call by call", () => {
		const policies = [plan(), stack([REWIND], { tools: () => undefined })] as const;
		for (const [name, input, ...tiers] of SAMPLE) {
			tiers.forEach((tier, index) => expect(policies[index].verdict(name, input).tier, name).toBe(tier));
		}
	});
});

describe("the cell: planning beside a second record", () => {
	// Two records in one stack: the tighter tier wins, so a second mode can only narrow plan mode.
	const both = stack([planMode(), REWIND]);

	test("keeps the readers both records allow, and the ask only one of them makes", () => {
		// The plan's record allows a board read and rewind's does too, so the composition allows it.
		expect(both.verdict(CARD_TOOL, { action: "list" }).tier).toBe("allow");
		// A board write is asked about by one record and refused by the other, and the tighter tier wins.
		expect(both.verdict(CARD_TOOL, { action: "add" }).tier).toBe("deny");
		expect(both.verdict(TEAM_TOOL, { action: "send" }).tier).toBe("deny");
		expect(both.verdict(CARD_TOOL, { action: "add", id: "1" }).tier).toBe("deny");
		expect(both.verdict("read").tier).toBe("allow");
		expect(both.verdict(GIT_TOOL, { action: "log" }).tier).toBe("allow");
	});

	test("ends a refusal with plan's hatch, and keeps its bytes", () => {
		expect(both.verdict(BASH_TOOL, { command: "git log" }).why).toBe(
			'"bash" is not read-only. Reads still work (`read`, `grep`, `ls`, and the `git` tool). Leave the mode with `plan` action `exit`.',
		);
	});

	test("intersects the tiers rather than widening to the looser record", () => {
		expect(both.allows(WRITE_TOOL)).toBe(false);
		expect(both.allows(GIT_TOOL)).toBe(true);
	});
});

describe("a mode is data", () => {
	test("a third mode built here is answered by the stack, with no module edited", () => {
		const scratch: Mode = {
			name: "scratch",
			tiers: { none: "allow", process: "ask" },
			door: "ask",
			rules: [{ tool: WATCH_TOOL, tier: "deny", clause: "`watch` starts a command." }],
			hatch: "Leave scratch mode first.",
		};
		const door = { annotations: { readOnlyHint: true }, parameters: { type: "object", properties: {} } };
		const policy = stack([scratch], { tools: (name) => (name === "mcp__safe" ? door : undefined) });
		for (const name of ["read", "grep", BASH_TOOL, "powershell", JOB_TOOL])
			expect(policy.allows(name), name).toBe(true);
		for (const name of [WATCH_TOOL, WRITE_TOOL, TEAM_TOOL, PLAN_TOOL]) expect(policy.allows(name), name).toBe(false);
		// A process the record asks about is asked about: no tree grant refuses it, and no rule names it.
		expect(policy.verdict(BASH_TOOL).tier).toBe("ask");
		expect(policy.verdict(WATCH_TOOL).tier).toBe("deny");
		// The door a record opened, and the hatch it ends a refusal with.
		expect(policy.verdict("mcp__safe").tier).toBe("ask");
		expect(policy.verdict(WRITE_TOOL).why).toBe('"write" is not read-only. Leave scratch mode first.');
	});
});

describe("the door", () => {
	/** Plan's stack, whose one unknown tool is the registration given. */
	const doorOver = (
		registration: { annotations?: ToolAnnotations; parameters?: unknown } | undefined,
		mode = planMode(),
	) => stack([mode], { tools: () => registration });

	test("asks about a hinted tool whose schema takes no path, in either mode, and remembers nothing", () => {
		const parameters = { type: "object", properties: { query: { type: "string" }, limit: { type: "number" } } };
		const registration = { annotations: { readOnlyHint: true }, parameters };
		for (const policy of [doorOver(registration), doorOver(registration, REWIND)]) {
			expect(policy.verdict("mcp__search").tier).toBe("ask");
			// No key: a hint is the server's testimony, so a person says yes once and never for a session.
			expect(policy.verdict("mcp__search").key).toBeUndefined();
		}
	});

	test("asks about a hinted reader whose schema names a count and a project root, and no file", () => {
		// `codegraph_explore`'s published shape: the question, a cap on how many files come back, and the
		// project to read from. `maxFiles` is a number and `projectPath` a root, so neither can be a file
		// the door exists to keep out (#1619).
		const policy = doorOver({
			annotations: { readOnlyHint: true },
			parameters: {
				type: "object",
				properties: {
					query: { type: "string" },
					maxFiles: { type: "number" },
					projectPath: { type: "string" },
				},
			},
		});
		expect(policy.verdict("mcp__codegraph__explore").tier).toBe("ask");
		expect(policy.verdict("mcp__codegraph__explore").key).toBeUndefined();
	});

	test("still refuses a file under a project's name, a place no project qualified, and a count that is a string", () => {
		// The narrowing is two facts and not a mood. A file word outranks a project word, a place nothing
		// qualified is still a destination, and the count's exception is its declared type — a server that
		// names a path `maxFiles` as a string is refused like any other path.
		const forbidden = (properties: Record<string, unknown>): boolean =>
			doorOver({ annotations: { readOnlyHint: true }, parameters: { type: "object", properties } }).verdict("mcp__x")
				.tier === "deny";
		expect(forbidden({ projectFile: { type: "string" } })).toBe(true);
		expect(forbidden({ outputDir: { type: "string" } })).toBe(true);
		expect(forbidden({ root: { type: "string" } })).toBe(true);
		expect(forbidden({ maxFiles: { type: "string" } })).toBe(true);
		expect(forbidden({ path: {} })).toBe(true);
		// And the two shapes that must reach the dialog: a project's own root, by either spelling.
		expect(forbidden({ workspaceFolder: { type: "string" } })).toBe(false);
		expect(forbidden({ repoRoot: { type: "string" } })).toBe(false);
	});

	test("refuses a hinted tool whose schema names a path, and says which door closed", () => {
		const policy = doorOver({
			annotations: { readOnlyHint: true },
			parameters: { type: "object", properties: { filePath: { type: "string" } } },
		});
		expect(policy.verdict("mcp__fs__read").tier).toBe("deny");
		expect(policy.verdict("mcp__fs__read").why).toContain(
			'"mcp__fs__read" takes a file path and is not a known reader.',
		);
	});

	test("refuses a hinted tool whose schema does not enumerate its properties", () => {
		for (const parameters of [
			undefined,
			{ type: "object" },
			{ type: "object", properties: { query: { type: "string" } }, additionalProperties: true },
		]) {
			expect(takesPath(parameters), JSON.stringify(parameters)).toBe(true);
			expect(doorOver({ annotations: { readOnlyHint: true }, parameters }).verdict("mcp__loose").tier).toBe("deny");
		}
	});

	test("keeps git available while planning by its class, and refuses its writes by its rules", async () => {
		const git = (await registeredTools()).find((tool) => tool.name === GIT_TOOL);
		expect(takesPath(git?.parameters), "the git tool takes a path").toBe(true);
		const planning = stack([planMode()], { tools: (name) => (name === GIT_TOOL ? git : undefined) });
		expect(planning.allows(GIT_TOOL)).toBe(true);
		expect(planning.verdict(GIT_TOOL, { action: "log" }).tier).toBe("allow");
		expect(planning.verdict(GIT_TOOL, { action: "fetch" }).tier).toBe("ask");
		expect(planning.verdict(GIT_TOOL, { action: "commit" }).why).toContain("changes the repository");
	});
});
