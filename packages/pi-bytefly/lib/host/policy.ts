/**
 * What a tool call does to the world, and what a mode is allowed to do about it.
 *
 * One table, `EFFECTS`, classes every tool this package knows by the surface its call lands on
 * (the classes themselves are the floor's, `effects.ts`) —
 * `none`, `session`, `record`, `tree`, `remote`, `process` — and a mode is a tier per class: `allow`
 * runs the call, `ask` asks the human first, `deny` refuses it. The seat, plan mode and rewind all
 * build from it, so a tool added tomorrow is classified once and answered by three modes that never
 * name it.
 *
 * **Two questions, deliberately apart.** This table answers *which grant admits a call* — a review
 * lands on a shared record and a shell lands in a process, so the admitting mode's grants decide the
 * first and judge the second. Whether a call can have changed a working tree is a different question,
 * answered by `isWork` over these classes plus `isVerbWork`/`isSubagentWork` for the two calls a
 * result refines. It reads the table rather than adding a column to it: a review runs a command in
 * the tree it names and is still `record` class, because the admitting mode's grant is what admits
 * it, so a row cannot hold the answer. Folding the two would make the table claim something its rows
 * cannot say.
 *
 * **The gap.** A tool with no row is refused, never admitted by default: a permission decision
 * cannot rest on a name nobody classified. A mode may still open its `door` for one — the tool's own
 * `readOnlyHint`, read beside the schema it publishes, so a hint cannot admit a tool whose schema
 * names a path — and what a door opens is `ask`, never `allow`: the hint is the server's testimony,
 * so a person says yes, and the yes is never remembered under a key.
 *
 * **Why a mode is classes and not lists.** Every admission used to be "is this name on the list, or
 * annotated read-only", so a new reader had to be remembered in three files. A class is that answer
 * with the names factored out. The exceptions that remain are the ones a class cannot express — a
 * verb that lands elsewhere than its neighbour's, a published flag, a body that leaves — and each is
 * a `Rule` with the sentence it applies.
 *
 * **One call, one tier.** A tool name is not a call: `git` is ten readers and eight writers, `memory`
 * is `list` and `add`. So a mode answers the *call* (`verdict`), and the active-set question
 * (`tierOf`) answers the easiest call a tool can make — which is the only answer that keeps an `ask`
 * tier visible long enough to be asked about.
 *
 * Value-only: one construction answers one caller, the tool lookup is the caller's, and no module
 * here holds state.
 */

// The effect table and the mode stack live apart; this module is their one public door.
export type { Effect, PolicyTable } from "./policy/effect-table.ts";
export {
	EFFECTS,
	WORKSPACE_READERS,
	classOfTool,
	effectOf,
	isClassified,
	isFileWrite,
	isWork,
	pinReadOnlyDelegation,
	pinReadOnlySubagent,
	supportsReadOnlyDelegation,
	takesPath,
} from "./policy/effect-table.ts";
export type { PolicyContribution, PolicyContributionEvent } from "./policy/contribution.ts";
export {
	POLICY_CONTRIBUTION_CHANNEL,
	buildPolicyTable,
	collectPolicyContributions,
	registerPolicyContribution,
} from "./policy/contribution.ts";
export type {
	Mode,
	ModeJudge,
	Policy,
	Rule,
	Tier,
	ToolInfo,
	ToolLookup,
	Verdict,
} from "./policy/mode-stack.ts";
export { TIER_ORDER, notReadOnly, stack } from "./policy/mode-stack.ts";
export type { AskGate, AskGateOptions } from "./policy/ask.ts";
export type { PolicyModeContribution, PolicyModeContributionEvent } from "./policy/mode-provider.ts";
export {
	ASK_CHOICES,
	ASK_DENY_REPO_CHOICE,
	ASK_DENY_SESSION_CHOICE,
	ASK_ENTRY,
	ASK_ONCE_CHOICES,
	ASK_REPO_CHOICE,
	allowedKeys,
	createAskGate,
	declinedReason,
	deniedKeys,
	unanswerableReason,
} from "./policy/ask.ts";
export {
	POLICY_GATE_CHANNEL,
	POLICY_MODE_CHANNEL,
	collectPolicyModes,
	policyGatePresent,
	registerPolicyGate,
	registerPolicyMode,
} from "./policy/mode-provider.ts";
