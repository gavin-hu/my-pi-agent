/**
 * Plan mode's read-only policy.
 *
 * Builds {@link ROLES.planning} — a grant over the effect table, the readers and trackers its
 * `none` class covers, `bash` and `subagent` judged per call, `board` judged by its action — with
 * the two tools it denies outright and the guidance a refusal ends with. The annotation door stays
 * open here and only here: plan is a read-only *tool* gate, so a tool's own hint may admit it,
 * while the board's seat is a role admission and takes no testimony. It lives apart from `index.ts`
 * so tests can build the policy without loading the extension wiring.
 *
 * Plan mode keeps raw shell on a short leash: `bash` stays active only so the
 * model can run read-only git commands (the `tool_call` guard in `index.ts`
 * refuses anything that is not one, see `lib/git/read-command.ts`), and `powershell` is
 * blocked outright so plan mode has one shell to reason about.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createRolePolicy, ROLES, WORKSPACE_READERS, type RolePolicy } from "../../lib/host/policy.ts";
import {
	BASH_TOOL,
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
} from "../../lib/host/tool-names.ts";

/**
 * Tools that stay available while planning: structured readers (documents
 * included), the trackers, the git-only `bash`, and the known web/question
 * readers. They are also the tools the path backstop does not second-guess.
 */
export const PLAN_SAFE_TOOLS = [
	...WORKSPACE_READERS,
	TODO_TOOL,
	GOAL_TOOL,
	BASH_TOOL,
	QUESTION_TOOL,
	WEB_SEARCH_TOOL,
	WEB_FETCH_TOOL,
];

/**
 * Tools that may stay active while planning. Two of them are here so they are not
 * filtered out, without being in {@link PLAN_SAFE_TOOLS}: the `tool_call` guard
 * narrows each before the path backstop would see it. `subagent` is forced
 * read-only per call, and the board's `board` and `card` admit only their read verb —
 * `read` and `show` — a model planning work should be able to read the board it is
 * about to move cards on, and the hint cannot say that because the same tool writes.
 * `powershell` is deliberately absent — it is default-denied like any other shell.
 */
export const PLAN_ALLOWED_TOOLS = [...PLAN_SAFE_TOOLS, SUBAGENT_TOOL, BOARD_TOOL, CARD_TOOL];
/**
 * Tools always blocked while planning, even when annotated read-only. The `plan`
 * tool is not one of them: plan mode keeps it active in both modes, because its
 * actions are the mode's own verbs and each one refuses outside its mode.
 */
const ALWAYS_BLOCKED_TOOLS = [WRITE_TOOL, EDIT_TOOL];

/** Shown when a tool call is refused while planning. */
export const BLOCKED_GUIDANCE = "Call `plan` action `exit` and get approval before using it.";

/** Appended to a refused `bash` call; names the readers and the exit hatch. */
export const BASH_BLOCKED_GUIDANCE =
	"Use the read, grep, find, and ls tools for files, or call `plan` action `exit` and get approval before using other shell commands.";

/**
 * Build plan mode's policy: readers and the trackers are admitted by class, the shells are blocked
 * whatever they claim, and any other tool must carry the MCP `readOnlyHint` to pass — the annotation
 * door this mode keeps because it is a read-only *tool* gate, while the seat's role admission takes
 * no testimony. `deny` wins over a hint, so an annotated `write` is still refused.
 */
export function createPlanPolicy(pi: ExtensionAPI): RolePolicy {
	return createRolePolicy(
		{ ...ROLES.planning, deny: [...(ROLES.planning.deny ?? []), ...ALWAYS_BLOCKED_TOOLS] },
		{
			annotations: (name) => pi.getAllTools().find((tool) => tool.name === name)?.annotations,
			guidance: BLOCKED_GUIDANCE,
		},
	);
}
