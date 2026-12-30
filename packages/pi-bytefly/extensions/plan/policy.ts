/**
 * Plan mode as one record: three tiers over the shared ladder, the rules a class cannot express, and the
 * hatch every refusal ends with.
 *
 * The record answers per *call*, because a tool name is not one thing here: `git` is ten readers and eight
 * writers, `memory` is `list` and `add`, `todo` is `list` and `add`. A class default says what most calls
 * of a tool deserve, and a `Rule` moves the ones that land elsewhere — generated from the verb tables
 * where they exist, so a verb added tomorrow is answered by the table rather than by a list here.
 *
 * What plan mode refuses is what it cannot undo: a write to the working tree, a process, a landing. What
 * it *asks* about is a change a person can weigh and that costs little to regret — a `git fetch`, a body
 * sent to a third party, a shared record. The active set is `allow ∪ ask`: a tool hidden while its own verb
 * is merely `ask` could never be asked about.
 *
 * Value-only: one construction answers one caller, the tool lookup is the caller's, and no module here
 * holds state.
 */

import type { ExtensionAPI, ToolLoadout } from "@earendil-works/pi-coding-agent";
import {
	buildPolicyTable,
	type Mode,
	type Policy,
	type PolicyContribution,
	type Rule,
	pinReadOnlyDelegation,
	stack,
} from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { GIT_VERBS } from "@gavin-hu/pi-bytefly/lib/host/policy/verbs.ts";
import {
	GIT_TOOL,
	GOAL_TOOL,
	MEMORY_TOOL,
	OPEN_PATH_TOOL,
	PLAN_TOOL,
	SUBAGENT_TOOL,
	TODO_TOOL,
	WEB_FETCH_TOOL,
	WEB_SEARCH_TOOL,
} from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";

/**
 * Shown when a call is refused while planning: the hatch every refusal of this mode ends with.
 *
 * Unchanged, byte for byte, because it is the sentence the model has been reading and the one every
 * refusal test compares.
 */
export const BLOCKED_GUIDANCE = "Reads still work. Leave the mode with `plan` action `exit`.";

/** Every refusal of this mode opens with its name; the hatch and the reasons come from the record. */
export const PLAN_REFUSAL_PREFIX = "Plan mode: ";

/** What a plan-mode `ask` reads in the dialog: the tool, and the verb when the call names one. */
export function planAskSubject(toolName: string, input: unknown): string {
	const action = (input as { action?: unknown } | undefined)?.action;
	return typeof action === "string" ? `${toolName} ${action}` : toolName;
}

/** Why `git fetch` asks rather than refuses: it moves refs, and it cannot lose a commit. */
const GIT_FETCH_CLAUSE = "`git` `fetch` moves remote-tracking refs; it changes nothing in the working tree.";

/** Why an unpinned delegation is not here: the pin below makes every call read-only, or refuses it. */
const SUBAGENT_CLAUSE = "delegation, pinned read-only: a child here may read the tree and not write it.";

/**
 * `git`'s writers, one rule each, read off the verb table.
 *
 * The reader keeps its class's `allow` — `git`'s default class is `none` — so only the eight write verbs
 * need a rule, and each says what it does. A verb added to the table as a write is refused by this the
 * day it lands, with no second list to remember.
 */
function gitWriteRules(): Rule[] {
	return Object.entries(GIT_VERBS.kind)
		.filter(([, kind]) => kind === "write")
		.map(([verb]) => ({
			tool: GIT_TOOL,
			actions: [verb],
			tier: "deny" as const,
			clause: `\`${GIT_TOOL}\` \`${verb}\` changes the repository.`,
		}));
}

/** Why the two web readers ask: their query or request leaves for a third party. */
const WEB_EGRESS_CLAUSE = "leaves the machine for a third party; nothing in the tree changes.";

/**
 * Plan mode as data: readers and trackers allowed, a session or shared-record write asked about, and
 * everything that writes the tree, starts a process or reaches a remote refused.
 *
 * `none` is the readers and the trackers; `session` and `record` are writes a person can weigh
 * (`memory add`, a facet's shared-record verb, `open_path`'s editor); `tree`, `remote` and `process`
 * are the class default this mode keeps at `deny`. `door` is `ask` rather than `allow`: an MCP tool's
 * own `readOnlyHint` is testimony, so
 * a person says yes once and the yes is never remembered.
 */
export function planMode(extraRules: readonly Rule[] = []): Mode {
	return {
		name: "plan",
		tiers: {
			none: "allow",
			session: "ask",
			record: "ask",
			tree: "deny",
			remote: "deny",
			process: "deny",
			delegate: "ask",
		},
		door: "ask",
		rules: [
			// The mode's own verbs: each one refuses outside the mode, so asking about them would ask about
			// saving and signing the plan this mode exists to write.
			{ tool: PLAN_TOOL, tier: "allow", clause: "the plan's own verbs, each refused outside this mode." },
			{ tool: GIT_TOOL, actions: ["fetch"], tier: "ask", clause: GIT_FETCH_CLAUSE },
			...gitWriteRules(),
			// `open_path` opens a file for the human to read. It is `session` class with the plan file, and
			// asking before showing a person a file they are reading is the one ask this mode would waste.
			{ tool: OPEN_PATH_TOOL, tier: "allow", clause: "opens a file for the human to read." },
			{ tool: MEMORY_TOOL, actions: ["list"], tier: "allow", clause: "`memory` `list` reads the notes." },
			// Approval owns both trackers: it seeds the todo list and sets the goal when the plan is
			// signed, so a planning turn cannot disagree with the plan it is writing.
			{ tool: TODO_TOOL, tier: "deny", clause: "approval seeds the todo list; leave it alone while planning." },
			{ tool: GOAL_TOOL, tier: "deny", clause: "approval sets the session goal; leave it alone while planning." },
			{ tool: SUBAGENT_TOOL, tier: "allow", clause: SUBAGENT_CLAUSE, when: readOnlyDelegation },
			{
				tool: WEB_SEARCH_TOOL,
				tier: "ask",
				clause: `\`${WEB_SEARCH_TOOL}\` ${WEB_EGRESS_CLAUSE}`,
			},
			{
				tool: WEB_FETCH_TOOL,
				tier: "ask",
				clause: `\`${WEB_FETCH_TOOL}\` ${WEB_EGRESS_CLAUSE}`,
			},
			...extraRules,
		],
		pin: pinDelegation,
		prefix: PLAN_REFUSAL_PREFIX,
		hatch: BLOCKED_GUIDANCE,
	};
}

/** Whether a `subagent` call was pinned read-only, which is what the rule admits. */
function readOnlyDelegation(input: unknown): boolean {
	return (input as { readOnly?: unknown } | undefined)?.readOnly === true;
}

/**
 * Pin a `subagent` call read-only, or refuse it when the tool cannot honour the flag.
 *
 * The pin is written before the verdict, so the call the model sends is the call that runs: an explicit
 * `readOnly: false` is overwritten rather than trusted, because a writing child is a shell by proxy and
 * this mode refuses those outright.
 */
function pinDelegation(
	toolName: string,
	input: unknown,
	tool: { parameters?: unknown } | undefined,
): string | undefined {
	if (toolName !== SUBAGENT_TOOL) return undefined;
	return pinReadOnlyDelegation(input, tool);
}

/**
 * The read-only filter's policy, as the mode's own stack: one record, asked by call (`verdict`) and by
 * name (`tierOf`). The filter decides whether a tool stays active, and the gate decides whether a call
 * runs, and both read this one body — which is why they cannot disagree about `git`.
 */
/** The plan mode record a policy or the shared gate collects; used by both so they cannot disagree. */
export function planPolicyMode(contributions: readonly PolicyContribution[] = []): Mode {
	return planMode(contributions.flatMap((contribution) => contribution.planRules ?? []));
}

export function createPlanPolicy(pi: ExtensionAPI, contributions: readonly PolicyContribution[] = []): Policy {
	return stack([planPolicyMode(contributions)], {
		tools: (name) => pi.getAllTools().find((tool) => tool.name === name),
		table: buildPolicyTable(contributions),
	});
}

/**
 * The error text of the model's direct call of a tool plan mode hid, instead of Pi's `Tool <name>
 * not found`. Only a tool the mode actually removed by policy is answered: a declared tool is left to
 * Pi (`tool_search` can add one mid-turn), an unknown name stays not-found, and a tool hidden by some
 * other owner stays that owner's or Pi's to explain.
 */
export function hiddenToolError(
	toolName: string,
	loadout: Pick<ToolLoadout, "declared" | "registered">,
	query: { enabled: boolean; policy: Pick<Policy, "allows" | "verdict"> },
): string | undefined {
	if (!query.enabled) return undefined;
	if (loadout.declared.some((tool) => tool.name === toolName)) return undefined;
	if (!loadout.registered.some((tool) => tool.name === toolName)) return undefined;
	if (query.policy.allows(toolName)) return undefined;
	return `${PLAN_REFUSAL_PREFIX}${query.policy.verdict(toolName).why}`;
}
