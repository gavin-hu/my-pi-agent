/**
 * Plan mode as one record: the grants, the one judge a class cannot express, the annotation door, and
 * the hatch a refusal ends with.
 *
 * The record admits by capability and names no other surface's verbs. A tool is admitted because its
 * class is granted, because it is the one capability pinned read-only (`subagent`), or because it
 * carries the MCP `readOnlyHint` and a schema with no path in it. `board` and `card` are one tool each,
 * carrying both the read and the write verbs, so admitting their read half would mean keeping their
 * verb list here — the coupling this record refuses — and they are refused by class instead.
 *
 * The read-only *filter* is the same record through `stack`: `createPlanPolicy` builds one and answers
 * the tool-set question with its `allows`, so the rule that keeps a tool active and the rule that
 * refuses a call are one body. The allowlist the effect-table suite compares against stays beside the
 * record until that suite reads the stack.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
	type Judge,
	type Mode,
	type Policy,
	pinReadOnlySubagent,
	stack,
	WORKSPACE_READERS,
} from "../../lib/host/policy.ts";
import { GIT_VERBS, isReadAction } from "../../lib/record/workflow/actions.ts";
import {
	EDIT_TOOL,
	GIT_TOOL,
	GOAL_TOOL,
	QUESTION_TOOL,
	SUBAGENT_TOOL,
	TODO_TOOL,
	WEB_FETCH_TOOL,
	WEB_SEARCH_TOOL,
	WRITE_TOOL,
} from "../../lib/host/tool-names.ts";

/**
 * Tools that may stay active while planning: the readers, the two trackers this mode works with, the
 * ask, the two web readers, and the one delegation it pins. Every one of them is admitted by its class
 * or by the pin beside the record — this list is the effect-table suite's frozen copy of that answer,
 * not a second way to admit a tool. Every shell is deliberately absent, `powershell` as much as `bash`,
 * and the tools no list carries — the git reader, the doctor, and the others every mode admits — are
 * admitted by their `none` class instead.
 */
export const PLAN_ALLOWED_TOOLS = [
	...WORKSPACE_READERS,
	TODO_TOOL,
	GOAL_TOOL,
	QUESTION_TOOL,
	WEB_SEARCH_TOOL,
	WEB_FETCH_TOOL,
	SUBAGENT_TOOL,
];

/**
 * Tools always blocked while planning, even when annotated read-only. The `plan`
 * tool is not one of them: plan mode keeps it active in both modes, because its
 * actions are the mode's own verbs and each one refuses outside its mode.
 */
export const ALWAYS_BLOCKED_TOOLS = [WRITE_TOOL, EDIT_TOOL];

/** Shown when a tool call is refused while planning: the hatch every refusal of this mode ends with. */
export const BLOCKED_GUIDANCE =
	"Reads still work (`read`, `grep`, `ls`, and the `git` tool). Leave the mode with `plan` action `cancel`.";

/**
 * The `git` tool's write half, as the mode's own rule.
 *
 * The tool is one surface over sixteen verbs, so its class cannot separate the reader from the writer:
 * the grant keeps it visible, and this judge is what refuses a write while planning. An absent action is
 * not this judge's question — `action` is required, so the host refuses such a call before `execute` —
 * and the hatch the mode appends is the sentence that says how to leave, so this one does not repeat it.
 */
const GIT_JUDGE: Judge = {
	tools: [GIT_TOOL],
	clause: "`git`: the ten readers only.",
	admit: (input) => {
		const action = (input as { action?: unknown } | undefined)?.action;
		if (action === undefined || isReadAction(GIT_VERBS, action)) return undefined;
		const verb = typeof action === "string" ? `\`${action}\`` : "that call";
		return `\`git\` ${verb} changes the repository.`;
	},
};

/**
 * Plan mode as data: `none` and nothing else granted, write and edit denied outright, two judges for the
 * capabilities that can write and can be constrained, the hint door open (this mode is a read-only
 * *tool* gate, and the door reads the published schema beside the hint), and the exit hatch every
 * refusal ends with.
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
		judges: [{ tools: [SUBAGENT_TOOL], clause: "", admit: (input) => pinReadOnlySubagent(pi, input) }, GIT_JUDGE],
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
