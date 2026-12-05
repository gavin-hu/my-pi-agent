/**
 * Plan mode as one record: the grants, the judges a class cannot express, the annotation door, and
 * the hatch a refusal ends with.
 *
 * The three branches the gate used to carry — the child's pin and the board's two read verbs — are the
 * record's judges now, and `stack` (`lib/kernel/host/policy.ts`) answers a call from them, so the rule that
 * refuses and the line the model is told are written once each.
 *
 * The read-only *filter* is the same record through `stack`: `createPlanPolicy` builds one and answers
 * the tool-set question with its `allows`, so the rule that keeps a tool active and the rule that
 * refuses a call are one body. The allowlist the effect-table suite compares against stays beside the
 * record until that suite reads the stack.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
	isReadCall,
	type Judge,
	type Mode,
	type Policy,
	pinReadOnlySubagent,
	stack,
	WORKSPACE_READERS,
} from "../../lib/kernel/host/policy.ts";
import {
	BOARD_TOOL,
	CARD_TOOL,
	EDIT_TOOL,
	GOAL_TOOL,
	QUESTION_TOOL,
	SUBAGENT_TOOL,
	TODO_TOOL,
	WEB_FETCH_TOOL,
	WEB_SEARCH_TOOL,
	WRITE_TOOL,
} from "../../lib/kernel/host/tool-names.ts";
import { BOARD_VERBS, CARD_VERBS, type Verbs, writeRefusal } from "../../lib/shared/workflow/actions.ts";

/**
 * Tools that may stay active while planning. Two of them are here so they are not filtered out
 * without being readers: the `tool_call` guard narrows each before it runs. `subagent` is forced
 * read-only per call, and the board's `board` and `card` admit only their read verb — `read` and
 * `show` — because a model planning work should be able to read the board it is about to move cards
 * on, and the hint cannot say that because the same tool writes. Every shell is deliberately absent,
 * `powershell` as much as `bash`, and the three tools no list carries — the git reader, the doctor,
 * and the others every mode admits — are admitted by their `none` class instead.
 */
export const PLAN_ALLOWED_TOOLS = [
	...WORKSPACE_READERS,
	TODO_TOOL,
	GOAL_TOOL,
	QUESTION_TOOL,
	WEB_SEARCH_TOOL,
	WEB_FETCH_TOOL,
	SUBAGENT_TOOL,
	BOARD_TOOL,
	CARD_TOOL,
];

/**
 * Tools always blocked while planning, even when annotated read-only. The `plan`
 * tool is not one of them: plan mode keeps it active in both modes, because its
 * actions are the mode's own verbs and each one refuses outside its mode.
 */
export const ALWAYS_BLOCKED_TOOLS = [WRITE_TOOL, EDIT_TOOL];

/** Shown when a tool call is refused while planning: the hatch every refusal of this mode ends with. */
export const BLOCKED_GUIDANCE = "Call `plan` action `present`, then `approve` the answer, before using it.";

/**
 * What each judge adds to the line the model reads, in the record's own order.
 *
 * Nothing, today: every rule here is already stated above — the board's two tools state their verbs
 * themselves, and the child's pin is in `READ_ONLY_SUMMARY` — so a judge contributes no prose, and a
 * clause added to one is a line the model is told rather than a note beside it.
 */
const NO_CLAUSE = "";

/**
 * One of the board's two tools, judged by its verb: every read verb passes, every write verb is
 * refused.
 *
 * The refusal is the board's own sentence and nothing else: the guidance slot is filled with the
 * empty string, because `stack` appends the mode's hatch to whatever a judge answers, and one exit
 * line is the whole point of the hatch. The separator that empty guidance would leave is trimmed so
 * the hatch follows the full stop with one space.
 */
function boardJudge(verbs: Verbs<string>, clause: string): Judge {
	return {
		tools: [verbs.tool],
		clause,
		admit: (input) => {
			if (isReadCall(verbs, input)) return undefined;
			return writeRefusal(verbs, (input as { action?: unknown } | undefined)?.action, "").trimEnd();
		},
	};
}

/**
 * Plan mode as data: `none` and nothing else granted, write and edit denied outright, one judge per
 * call a class cannot read, the hint door open (this mode is a read-only *tool* gate, and the door
 * reads the published schema beside the hint), and the exit hatch every refusal ends with.
 *
 * Nothing a shell could reach is granted or judged: with the `git` tool active, a mode that reads the
 * repository has no use for one, and the class refusal is the whole answer. Each `admit` answers the
 * bare reason and `stack().check` appends the hatch, so no refusal states the exit twice.
 */
export function planMode(pi: Pick<ExtensionAPI, "getAllTools">): Mode {
	return {
		name: "plan",
		grants: ["none"],
		deny: ALWAYS_BLOCKED_TOOLS,
		annotations: true,
		hatch: BLOCKED_GUIDANCE,
		judges: [
			{ tools: [SUBAGENT_TOOL], clause: NO_CLAUSE, admit: (input) => pinReadOnlySubagent(pi, input) },
			boardJudge(BOARD_VERBS, NO_CLAUSE),
			boardJudge(CARD_VERBS, NO_CLAUSE),
		],
	};
}

/**
 * The read-only filter's policy, as the mode's own stack: readers and the trackers are admitted by
 * class, the shells are blocked whatever they claim, and any other tool must carry the MCP
 * `readOnlyHint` to pass — the annotation door this mode keeps because it is a read-only *tool* gate,
 * while the seat's role admission takes no testimony. The door reads the schema with the hint, so a
 * hint cannot admit a tool whose parameters take a file path. `deny` wins over a hint, so an annotated
 * `write` is still refused, and a refusal ends with the mode's hatch.
 *
 * `classify` and `check` are that answer named for the callers that ask by name rather than by call:
 * the filter decides whether a tool stays active, and a judge reads a call this policy is built long
 * before, so `check` here refuses a name the filter refuses and leaves a judged tool alone. The gate
 * that reads a call is the mode's own `stack` in `index.ts`, where the judges run.
 */
export function createPlanPolicy(pi: ExtensionAPI): Policy & { classify(toolName: string): "read-only" | "mutating" } {
	const policy = stack([planMode(pi)], {
		tools: (name) => pi.getAllTools().find((tool) => tool.name === name),
	});
	return {
		...policy,
		check: (toolName) => (policy.allows(toolName) ? undefined : policy.check(toolName)),
		classify: (toolName) => (policy.allows(toolName) ? "read-only" : "mutating"),
	};
}
