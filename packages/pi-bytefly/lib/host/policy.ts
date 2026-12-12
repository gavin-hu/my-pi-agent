/**
 * What a tool call does to the world, and what a mode is allowed to do about it.
 *
 * One table, `EFFECTS`, classes every tool this package knows by the surface its call lands on
 * (the classes themselves are the floor's, `effects.ts`) —
 * `none`, `session`, `board`, `tree`, `remote`, `process` — and a mode is a tier per class: `allow`
 * runs the call, `ask` asks the human first, `deny` refuses it. The seat, plan mode and rewind all
 * build from it, so a tool added tomorrow is classified once and answered by three modes that never
 * name it.
 *
 * **Two questions, deliberately apart.** This table answers *which grant admits a call* — a review
 * lands on the board and a shell lands in a process, so the seat's grants admit the first and judge
 * the second. Whether a call can have changed a working tree is a different question, answered by
 * `isWork` over these classes plus `isVerbWork`/`isSubagentWork` for the two calls a result refines.
 * It reads the table rather than adding a column to it: `board`'s `review` runs a command in the tree
 * it names and is still `board` class, because the seat's grant is what admits it, so a row cannot
 * hold the answer. Folding the two would make the table claim something its rows cannot say.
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
 * **One call, one tier.** A tool name is not a call: `git` is ten readers and six writers, `board` is
 * `read` and `add`. So a mode answers the *call* (`verdict`), and the active-set question
 * (`tierOf`) answers the easiest call a tool can make — which is the only answer that keeps an `ask`
 * tier visible long enough to be asked about.
 *
 * Value-only: one construction answers one caller, the tool lookup is the caller's, and no module
 * here holds state.
 */

import type { ExtensionAPI, ToolAnnotations } from "@earendil-works/pi-coding-agent";
import type { EffectClass } from "./effects.ts";
import {
	CARD_VERBS,
	GIT_VERBS,
	isReadAction,
	isWorkAction,
	normalize,
	TEAM_VERBS,
	verbsOf,
	type Verbs,
} from "../record/workflow/actions.ts";
import {
	BASH_TOOL,
	CARD_TOOL,
	CODE_REVIEW_TOOL,
	EDIT_TOOL,
	GIT_TOOL,
	GOAL_TOOL,
	JOB_TOOL,
	MEMORY_TOOL,
	OPEN_PATH_TOOL,
	PLAN_TOOL,
	QUESTION_TOOL,
	READ_DOC_TOOL,
	SEND_WECHAT_TOOL,
	SUBAGENT_READ_ONLY_PARAM,
	SUBAGENT_TOOL,
	TEAM_TOOL,
	TODO_TOOL,
	WATCH_TOOL,
	WEB_FETCH_TOOL,
	WEB_SEARCH_TOOL,
	WORKTREE_TOOL,
	WRITE_TOOL,
} from "./tool-names.ts";

/** The one shell with no read-only form: a process, and judged by lane rather than by grammar. */
const POWERSHELL_TOOL = "powershell";

/**
 * Words that mark a parameter as able to name a place, from a key split on camelCase and
 * non-alphanumerics: deliberately over-eager, because a tool that really reads a path is a reader a
 * mode admits by its class. {@link pathKey} narrows it on two facts a schema states.
 */
const PATH_KEY_WORDS: ReadonlySet<string> = new Set([
	"path",
	"paths",
	"file",
	"files",
	"filename",
	"filenames",
	"dir",
	"dirs",
	"directory",
	"directories",
	"folder",
	"folders",
	"root",
	"cwd",
	"glob",
	"globs",
	"dest",
	"destination",
	"source",
	"sources",
	"target",
	"targets",
	"include",
	"includes",
	"exclude",
	"excludes",
]);

/** The words a key may end on and still be a place, and the words that make it a project's own root. */
const PLACE_END = /^(path|paths|dir|dirs|directory|directories|folder|folders|root|cwd)$/;
const PROJECT_WORD = /^(project|projects|workspace|workspaces|repo|repos|repository|repositories)$/;

/** Types no path value can be — `maxFiles: 11` is a cap on how many files come back, not a file. */
const NOT_A_PATH = /^(number|integer|boolean|null)$/;

/**
 * Whether a property name can name a file: a place a project qualifies is a tree to read
 * (`projectPath`), where `projectFile` ends on a file and `outputDir` carries no project word.
 */
function pathKey(key: string): boolean {
	const words = key
		.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter(Boolean);
	if (!words.some((word) => PATH_KEY_WORDS.has(word))) return false;
	return !(words.some((word) => PROJECT_WORD.test(word)) && PLACE_END.test(words.at(-1) ?? ""));
}

/**
 * Whether a tool's parameter schema can take a file path — the question a `readOnlyHint` cannot answer.
 * A schema that does not enumerate its properties cannot be shown path-free, so that and
 * `additionalProperties` both answer `true`: the bias is a refusal. Two facts a schema states keep it
 * from swallowing readers it was never about — a declared count or flag cannot carry a path
 * ({@link NOT_A_PATH}), and a place a project qualifies is a tree to read ({@link pathKey}). One caller:
 * the annotation door below, which asks this and not the effect table's question.
 */
export function takesPath(parameters: unknown): boolean {
	if (typeof parameters !== "object" || parameters === null) return true;
	const schema = parameters as { properties?: unknown; additionalProperties?: unknown };
	if (schema.properties === undefined || schema.additionalProperties !== undefined) return true;
	if (typeof schema.properties !== "object" || schema.properties === null) return true;
	const declared = ([key, property]: [string, unknown]): boolean =>
		pathKey(key) && !NOT_A_PATH.test(String((property as { type?: unknown } | undefined)?.type));
	return Object.entries(schema.properties).some(declared);
}

/** What one tool does, and — for a tool that dispatches on `action` — what each action does. */
export interface Effect {
	/** The class its calls land in. */
	class: EffectClass;
	/** For an action-shaped tool: the class of one call, from the tool's own table. */
	byAction?: (raw: unknown) => EffectClass;
}

/**
 * Every tool this package can be asked about, one row each.
 *
 * A row is the *surface*, not the emphasis: `review` runs a command and is still `board`, because
 * the seat's board grant is what admits it (see `isVerbWork` for the tree question). A tool from
 * another package has no row and is the gap.
 */
export const EFFECTS: Readonly<Record<string, Effect>> = {
	// Readers and the model's own context.
	read: { class: "none" },
	grep: { class: "none" },
	find: { class: "none" },
	ls: { class: "none" },
	[READ_DOC_TOOL]: { class: "none" },
	// A reader whose verbs are told apart: the ten that read are `none`, `fetch` and `push` reach a
	// remote, and the other four change the tree.
	[GIT_TOOL]: { class: "none", byAction: gitVerbClass },
	[WEB_SEARCH_TOOL]: { class: "none" },
	[WEB_FETCH_TOOL]: { class: "none" },
	[TODO_TOOL]: { class: "none" },
	[GOAL_TOOL]: { class: "none" },
	[QUESTION_TOOL]: { class: "none" },
	// This session's state outside its context: the plan file, the memory store, the user's editor.
	[PLAN_TOOL]: { class: "session" },
	[MEMORY_TOOL]: { class: "session" },
	[OPEN_PATH_TOOL]: { class: "session" },
	// The round's records, in the agent directory.
	[TEAM_TOOL]: {
		class: "board",
		// One tool over the round's ten verbs: `status` reads it, and the membership and the mail write it.
		byAction: (raw) => (isReadAction(TEAM_VERBS, raw) ? "none" : "board"),
	},
	[CARD_TOOL]: {
		class: "board",
		// A card is one tool over nineteen verbs: the collection's `list` and a card's `show` read.
		byAction: (raw) => (isReadAction(CARD_VERBS, raw) ? "none" : "board"),
	},
	[CODE_REVIEW_TOOL]: { class: "board" },
	// A working tree.
	[WRITE_TOOL]: { class: "tree" },
	[EDIT_TOOL]: { class: "tree" },
	[WORKTREE_TOOL]: { class: "tree" },
	[SUBAGENT_TOOL]: { class: "tree" },
	// A third party.
	[SEND_WECHAT_TOOL]: { class: "remote" },
	// A process this session starts.
	[BASH_TOOL]: { class: "process" },
	[POWERSHELL_TOOL]: { class: "process" },
	[JOB_TOOL]: { class: "process" },
	[WATCH_TOOL]: { class: "process" },
};

/** The class of one tool's default call, or `undefined` for a tool the table does not know. */
export function classOfTool(toolName: string): EffectClass | undefined {
	return EFFECTS[toolName]?.class;
}

/**
 * The class of one call: its tool's row, refined by the action when the tool has one.
 *
 * `undefined` is the gap — a tool this build has no row for — and a caller that admits a gap anyway
 * has to say why. A tool with a table and an action neither table names is its tool's class, because
 * a call the action cannot classify is not thereby a read.
 */
export function effectOf(toolName: string, input?: unknown): EffectClass | undefined {
	const effect = EFFECTS[toolName];
	if (effect === undefined) return undefined;
	if (effect.byAction === undefined) return effect.class;
	return effect.byAction((input as { action?: unknown } | undefined)?.action);
}

const GIT_REMOTE_ACTIONS: ReadonlySet<string> = new Set(["fetch", "push"]);

/**
 * One `git` call's class, from the verb's own table.
 *
 * An absent or unknown action answers `none`, and that is load-bearing rather than lenient: `stack`
 * asks `effectOf(name)` with no input to decide whether a tool stays in a mode's active set, and the
 * answer there is what keeps the reader visible while planning. A call the schema does not publish
 * never reaches `execute`, and the board's gate is the strict reader — it refuses a verb its list
 * does not name.
 */
function gitVerbClass(raw: unknown): EffectClass {
	const verb = normalize(GIT_VERBS, raw);
	if (verb === undefined || GIT_VERBS.kind[verb] === "read") return "none";
	return GIT_REMOTE_ACTIONS.has(verb) ? "remote" : "tree";
}

/** Whether the table has a row for `toolName`. */
export function isClassified(toolName: string): boolean {
	return EFFECTS[toolName] !== undefined;
}

/**
 * Tools that only read the workspace: the built-in structured readers and the
 * packaged document reader. One list for the read-only consumers — plan mode's
 * allowlist, rewind's snapshot policy, and subagent's read-only child allowlist —
 * so adding a reader is one edit rather than three.
 *
 * This is a *path* question — which tools a file hint is safe on — and not the effect table: a
 * reader is `none`-class, but so are the trackers, and neither list can be derived from the other.
 */
export const WORKSPACE_READERS = ["read", "grep", "find", "ls", READ_DOC_TOOL] as const;

/**
 * Whether a `subagent` tool declares the read-only parameter a mode pins. A mode that only reads
 * must not start a writing child, and a `subagent` that cannot honour the flag is refused rather
 * than run read-write — which is why the probe, the pin, and the parameter name agree here, beside
 * the classification both modes already share, instead of in the extension that happened to need it
 * first. Two callers: plan mode pins every call while planning, and the board's write gate pins one
 * while the session holds no card in `execute`.
 */
/**
 * Whether a `subagent` registration declares the read-only parameter a mode pins. Exported for the
 * modes that read it through their own tool lookup (plan mode's `pin`), beside the one that reads it
 * from the extension API (the board's write gate).
 */
export function supportsReadOnlyDelegation(tool: { parameters?: unknown } | undefined): boolean {
	const properties = (tool?.parameters as { properties?: Record<string, unknown> } | undefined)?.properties;
	return properties !== undefined && Object.prototype.hasOwnProperty.call(properties, SUBAGENT_READ_ONLY_PARAM);
}

/** Whether the registered `subagent` tool can honour the pin. */
function declaresReadOnly(pi: Pick<ExtensionAPI, "getAllTools">): boolean {
	return supportsReadOnlyDelegation(pi.getAllTools().find((tool) => tool.name === SUBAGENT_TOOL));
}

/**
 * Pin a `subagent` call to read-only delegation, or say why it cannot be pinned.
 *
 * The pair plan mode used to hold alone — probe the tool, refuse when it cannot honour the
 * parameter, then set the parameter in place so the model cannot forget it — is one body, because
 * the board's write gate pins the same flag while the session holds no card in `execute`. The
 * sentence comes back bare: the caller prefixes its own mode and appends its own guidance.
 *
 * `undefined` is the ordinary answer, and the call now runs read-only.
 */
export function pinReadOnlySubagent(pi: Pick<ExtensionAPI, "getAllTools">, input: unknown): string | undefined {
	if (!declaresReadOnly(pi)) {
		return `the registered "${SUBAGENT_TOOL}" tool does not support read-only delegation; explore with the structured tools instead.`;
	}
	if (typeof input === "object" && input !== null) {
		(input as Record<string, unknown>)[SUBAGENT_READ_ONLY_PARAM] = true;
	}
	return undefined;
}

/**
 * Whether a call to a tool with a verb table can have changed a working tree.
 *
 * The table answers it, from the `effect` each verb carries: a board write is the agent directory, a
 * landing runs in a tree, a `git` commit changes the tree while a `git` log changes nothing. The verb
 * is read from the result’s own `details`, which is the record a `tool_execution_end` event carries.
 */
function isVerbWork(verbs: Verbs<string>, call: unknown): boolean {
	if (typeof call !== "object" || call === null) return false;
	const details = call as { action?: unknown };
	return isWorkAction(verbs, details.action, details);
}

/**
 * Whether a `subagent` call can have changed a working tree.
 *
 * The child's mode is the answer, and the tool publishes it: `makeDetails`
 * (`extensions/subagent/index.ts`) puts `readOnly: args.readOnly === true` into every result
 * it builds — a dispatched run and a refused call. A `tool_execution_end` event carries no
 * input, but it carries this, so the hint —
 * `readOnlyHint: false`, because a writing child may do anything — never has to be guessed at.
 *
 * One answer serves two questions: a read-only child is investigation, the same as `rg`, while a
 * writing child may have changed any file, so it is work and a file write together.
 *
 * The caller gates on the tool's name before asking, and that gate is load-bearing: the field is
 * read off whatever details it is handed, so another tool that happens to publish `readOnly`
 * would otherwise answer for this one. A missing field is not work, the bias the nudge states —
 * a false positive costs a model request, a missed reminder costs nothing.
 */
function isSubagentWork(call: unknown): boolean {
	if (typeof call !== "object" || call === null) return false;
	return (call as { readOnly?: unknown }).readOnly === false;
}

/**
 * The classes whose call can have changed a working tree: a writer, and a process started in one.
 *
 * `tree` is `write`, `edit`, `worktree` and the `subagent` tool, whose child is judged by the mode
 * its result publishes; `process` is the shells, `job` and `watch`, where the command may already
 * have run. Every other class lands somewhere else: `none` reads, `session` writes the plan file or
 * the agent directory, `board` writes the board's records, `remote` reaches a third party.
 */
const TREE_WORK_CLASSES: ReadonlySet<EffectClass> = new Set(["tree", "process"]);

/**
 * Whether a finished call counts as work on the working tree — the question a lagging list asks, as
 * opposed to which grant admits the call.
 *
 * The classes answer it for every tool but the two a *result* has to refine, so this reads them
 * first: a board card write is the agent directory while `review` and `land` run in a tree, and a
 * `subagent` child is work only in its writing mode. That is what {@link isVerbWork} and
 * {@link isSubagentWork} are for, and why the tree question is not a column this table's rows could
 * hold.
 *
 * A tool with no row is the gap, and the bias is a missed reminder rather than a spent request: it
 * counts only when its registration declares `readOnlyHint: false`. The nudge used to keep its own
 * name lists beside this table, which drifted — three tools its comment called work declared no hint
 * and counted as nothing — so the question lives here, where the names already are.
 */
export function isWork(toolName: string, annotations?: ToolAnnotations, details?: unknown): boolean {
	const verbs = verbsOf(toolName);
	if (verbs !== undefined) return isVerbWork(verbs, details);
	if (toolName === SUBAGENT_TOOL) return isSubagentWork(details);
	const kind = classOfTool(toolName);
	return kind === undefined ? annotations?.readOnlyHint === false : TREE_WORK_CLASSES.has(kind);
}

/**
 * Whether a finished call can have written a *file*, rather than merely started something that may
 * have read one. The difference is the `process` class: `bash`, `powershell`, `job` and `watch` are
 * work, and none of them can be told from `rg` by its name, so a run that only started processes is
 * investigation until something else writes.
 */
export function isFileWrite(toolName: string, annotations?: ToolAnnotations, details?: unknown): boolean {
	if (classOfTool(toolName) === "process") return false;
	return isWork(toolName, annotations, details);
}

/** The three answers a mode gives one call. */
export type Tier = "allow" | "ask" | "deny";

/** The ladder, loosest first: a stack answers the maximum of its modes', so a mode can only tighten. */
export const TIER_ORDER: Readonly<Record<Tier, number>> = { allow: 0, ask: 1, deny: 2 };

/**
 * What one call answers: the tier, the sentence a dialog or a refusal reads, and the key a remembered
 * yes is filed under.
 */
export interface Verdict {
	tier: Tier;
	/** One sentence: what this call would do. A deny's ends with the hatch of the mode that made it. */
	why: string;
	/**
	 * The key a "for this session" answer is filed under — the tool, and the verb when the call names
	 * one. Absent where nobody has said what the tool is (the annotation door), so its yes is `once`.
	 */
	key?: string;
}

/** The registration a mode's door reads: the hint a tool declares and the schema it publishes. */
export interface ToolInfo {
	annotations?: ToolAnnotations;
	parameters?: unknown;
}

/** The tools a stack resolves, so the door can read the schema beside the hint. */
export type ToolLookup = (name: string) => ToolInfo | undefined;

/**
 * One call a class cannot answer: a verb that lands elsewhere than its neighbour's, a published flag, a
 * body that leaves for a third party.
 *
 * `tier` moves the call off its class default in either direction — `git fetch` up to `ask`, a landing
 * down to `deny` — and `clause` is the sentence a dialog or a refusal reads for it, so the rule applied
 * and the words told cannot disagree. A rule names a *call*, which is why it stands as written where a
 * class default is held to the work guard: a person wrote this line about this verb.
 */
export interface Rule {
	/** The tool it speaks for. */
	tool: string;
	/** The verbs of that tool it answers for, from the tool's own table; omitted answers every call. */
	actions?: readonly string[];
	tier: Tier;
	clause: string;
	/** A further condition, for a call a verb list cannot separate — `method: "POST"`, a pin. */
	when?: (input: unknown) => boolean;
}

/**
 * One mode as data.
 *
 * `tiers` is a tier per effect class, and an absent class is `deny` — a tool added tomorrow is refused
 * until a mode names its class. `door` is the tier an unclassified tool earns from its own hint beside a
 * path-free schema. `rules` carries the calls a class cannot answer. `pin` corrects a call's input before
 * the verdict is read, and answers the refusal when the tool cannot honour it. `hatch` is the sentence a
 * refusal ends with.
 */
export interface Mode {
	name: string;
	tiers: Partial<Record<EffectClass, Tier>>;
	door?: Tier;
	rules?: readonly Rule[];
	pin?: (toolName: string, input: unknown, tool: ToolInfo | undefined) => string | undefined;
	hatch: string;
}

/** What a stack answers: the active-set question, the call's question, and the hatch. */
export interface Policy {
	/** The easiest call the tool can make: `allow`, `ask` or `deny`. The active-set question. */
	tierOf(toolName: string): Tier;
	/** This call's answer, with the sentence a dialog or a refusal reads. */
	verdict(toolName: string, input?: unknown): Verdict;
	/** Whether the tool may stay in the active set: `allow` or `ask`, never `deny`. */
	allows(toolName: string): boolean;
	/** The sentence a refusal of this stack ends with. */
	hatch(): string;
}

/** One class's sentence, for a tier a mode gave no clause of its own. */
const CLASS_SENTENCE: Readonly<Record<EffectClass, string>> = {
	none: "reads",
	session: "writes this session's own state",
	board: "writes the shared board",
	tree: "writes the working tree",
	remote: "leaves the machine",
	process: "starts a command",
};

/** The verb a call names, or undefined for a call with no `action`. */
function actionOf(input: unknown): string | undefined {
	const action = (input as { action?: unknown } | undefined)?.action;
	return typeof action === "string" ? action : undefined;
}

/** The key a remembered answer is filed under: the tool, and the verb when the call names one. */
function keyOf(toolName: string, action: string | undefined): string {
	return action === undefined ? toolName : `${toolName}:${action}`;
}

/** The sentence a call the record refuses by class earns, before its mode's hatch. */
export function notReadOnly(toolName: string): string {
	return `"${toolName}" is not read-only.`;
}

/** The sentence a work call earns when a rule tried to admit it into a mode that refuses the tree. */
function workRefusal(toolName: string, action: string | undefined): string {
	const call = action === undefined ? `\`${toolName}\`` : `\`${toolName}\` \`${action}\``;
	return `${call} runs a command in the working tree.`;
}

/**
 * A stack of modes as one policy: each answers one call, and the stack takes the tightest — `deny` over
 * `ask` over `allow` — so a mode can only ever narrow another's. A refusal ends with the hatch of the mode
 * that made it.
 *
 * Two questions and no third. `verdict` answers the call, from the unvalidated `input`, so a verb the
 * tool's table does not name falls back to its class rather than reading as a read. `tierOf` answers the
 * *easiest* call a tool can make, which is what the active set asks: a tool hidden while its own verb is
 * merely `ask` could never be asked about.
 */
export function stack(modes: readonly Mode[], options: { tools?: ToolLookup } = {}): Policy {
	const lookup = options.tools;
	const toolOf = (toolName: string): ToolInfo | undefined => lookup?.(toolName);
	const opens = modes.some((mode) => mode.door !== undefined);

	const hatched = (mode: Mode, why: string): string => (mode.hatch === "" ? why : `${why} ${mode.hatch}`);

	/** One mode's answer for one call. */
	const ofMode = (mode: Mode, toolName: string, input: unknown): Verdict => {
		const action = actionOf(input);
		const kind = effectOf(toolName, input);
		// A rule is a person's answer about one call, so it stands as written. What the guard below stops is a
		// *class* admitting work by default — the shape that let a landing ride in on the board's `ask`.
		for (const rule of mode.rules ?? []) {
			if (rule.tool !== toolName) continue;
			if (rule.actions !== undefined && (action === undefined || !rule.actions.includes(action))) continue;
			if (rule.when !== undefined && !rule.when(input)) continue;
			return rule.tier === "ask"
				? { tier: rule.tier, why: rule.clause, key: keyOf(toolName, action) }
				: { tier: rule.tier, why: rule.clause };
		}
		if (kind !== undefined) {
			const tier = mode.tiers[kind] ?? "deny";
			// A call that runs a command in the tree is never merely asked about in a mode that refuses the tree:
			// this is what makes "an ask never starts a process" true of every class, not of a rule table.
			if (tier !== "deny" && mode.tiers.tree === "deny" && isWork(toolName, toolOf(toolName)?.annotations, input))
				return { tier: "deny", why: workRefusal(toolName, action) };
			if (tier !== "ask")
				return { tier, why: tier === "deny" ? notReadOnly(toolName) : `\`${toolName}\` ${CLASS_SENTENCE[kind]}.` };
			return { tier, why: `\`${toolName}\` ${CLASS_SENTENCE[kind]}.`, key: keyOf(toolName, action) };
		}
		// The gap: no row anywhere, so only the tool's own testimony answers, and only through a door a
		// mode opened. It is never remembered — nobody has said what this tool is.
		const tool = toolOf(toolName);
		const hinted = tool?.annotations?.readOnlyHint === true;
		const path = opens && hinted && takesPath(tool?.parameters);
		if (mode.door !== undefined && hinted && !takesPath(tool?.parameters))
			return { tier: mode.door, why: `\`${toolName}\` declares itself read-only.` };
		return {
			tier: "deny",
			why: path ? `"${toolName}" takes a file path and is not a known reader.` : notReadOnly(toolName),
		};
	};

	/** Every mode's answer, composed: the tightest tier wins, and a deny ends with its mode's hatch. */
	const verdictOf = (toolName: string, input: unknown): Verdict => {
		for (const mode of modes) {
			const refusal = mode.pin?.(toolName, input, toolOf(toolName));
			if (refusal !== undefined) return { tier: "deny", why: hatched(modes[0] ?? mode, refusal) };
		}
		let best: { verdict: Verdict; mode: Mode } | undefined;
		for (const mode of modes) {
			const verdict = ofMode(mode, toolName, input);
			if (best === undefined || TIER_ORDER[verdict.tier] > TIER_ORDER[best.verdict.tier]) best = { verdict, mode };
		}
		if (best === undefined) return { tier: "deny", why: notReadOnly(toolName) };
		if (best.verdict.tier !== "deny") return best.verdict;
		return {
			tier: "deny",
			why: hatched(best.mode, best.verdict.why),
			...(best.verdict.key ? { key: best.verdict.key } : {}),
		};
	};

	/** The easiest call a tool can make, over every mode: the question the active set asks by name. */
	const tierOf = (toolName: string): Tier => {
		let best: Tier = "deny";
		const consider = (tier: Tier): void => {
			if (TIER_ORDER[tier] < TIER_ORDER[best]) best = tier;
		};
		const kind = effectOf(toolName);
		for (const mode of modes) {
			const rules = (mode.rules ?? []).filter((rule) => rule.tool === toolName);
			// A rule that names the tool and no verb speaks for every call it has, so the class is unreachable
			// and reading it would keep a tool visible that every call of which is refused.
			const blanket = rules.some((rule) => rule.actions === undefined);
			if (kind !== undefined && !blanket) consider(mode.tiers[kind] ?? "deny");
			for (const rule of rules) consider(rule.tier);
			if (kind !== undefined || blanket || mode.door === undefined) continue;
			const tool = toolOf(toolName);
			if (tool?.annotations?.readOnlyHint === true && !takesPath(tool.parameters)) consider(mode.door);
		}
		return best;
	};

	return {
		tierOf,
		verdict: (toolName, input) => verdictOf(toolName, input),
		allows: (toolName) => tierOf(toolName) !== "deny",
		hatch: () => modes[0]?.hatch ?? "",
	};
}
