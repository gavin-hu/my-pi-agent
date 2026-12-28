/**
 * The effect table: what a tool call does to the world, and whether it did work on the tree.
 *
 * The admission question — `EFFECTS`, `effectOf` — and the tree-work question — `isWork`,
 * `isFileWrite` — live here; the modes that answer them are in `mode-stack.ts`, and
 * `policy.ts` re-exports both. Value-only: one table and pure functions, no state.
 */

import type { ExtensionAPI, ToolAnnotations } from "@earendil-works/pi-coding-agent";
import type { EffectClass } from "../effects.ts";
import { ROUTE_EXEMPT } from "../routing.ts";
import { GIT_VERBS, isWorkAction, normalize, VERBS, verbsOf, type Verbs } from "../../record/workflow/actions.ts";
import {
	BASH_TOOL,
	CODE_TOOL,
	EDIT_TOOL,
	GIT_TOOL,
	GOAL_TOOL,
	JOB_TOOL,
	MEMORY_TOOL,
	OPEN_PATH_TOOL,
	PLAN_TOOL,
	POWERSHELL_TOOL,
	QUESTION_TOOL,
	READ_DOC_TOOL,
	SUBAGENT_READ_ONLY_PARAM,
	SUBAGENT_TOOL,
	TODO_TOOL,
	WEB_FETCH_TOOL,
	WEB_SEARCH_TOOL,
	WORKTREE_TOOL,
	WRITE_TOOL,
} from "../tool-names.ts";
import type { PolicyContribution } from "./contribution.ts";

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

/** The policy table a synchronous caller caches: base rows plus every facet's contribution. */
export interface PolicyTable {
	/** Tool name -> effect row. */
	readonly effects: Readonly<Record<string, Effect>>;
	/** Every action table, base and contributed, for the tree-work question. */
	readonly verbs: readonly Verbs<string>[];
	/** Routing exemptions, base and contributed. */
	readonly routeExempt: Readonly<Record<string, string>>;
}

/**
 * Every tool this package can be asked about, one row each.
 *
 * A row is the *surface*, not the emphasis: `review` runs a command and is still `record`, because
 * the shared record's grant is what admits it (see `isVerbWork` for the tree question). A tool from
 * another package has no row and is the gap.
 */
export const EFFECTS: Readonly<Record<string, Effect>> = {
	// Readers and the model's own context.
	read: { class: "none" },
	grep: { class: "none" },
	find: { class: "none" },
	ls: { class: "none" },
	[READ_DOC_TOOL]: { class: "none" },
	[CODE_TOOL]: { class: "none" },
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
	// A working tree.
	[WRITE_TOOL]: { class: "tree" },
	[EDIT_TOOL]: { class: "tree" },
	[WORKTREE_TOOL]: { class: "tree" },
	[SUBAGENT_TOOL]: { class: "tree" },
	// A process this session starts.
	[BASH_TOOL]: { class: "process" },
	[POWERSHELL_TOOL]: { class: "process" },
	[JOB_TOOL]: { class: "process" },
};

/** The table a synchronous call reads: the cached one, or base alone. */
const tableOrBase = (table: PolicyTable | undefined): PolicyTable =>
	table ?? { effects: EFFECTS, verbs: VERBS, routeExempt: ROUTE_EXEMPT };

/** Merge contributions over base into one cached table. */
export function buildPolicyTable(contributions: readonly PolicyContribution[] = []): PolicyTable {
	const effects: Record<string, Effect> = { ...EFFECTS };
	const verbs: Verbs<string>[] = [...VERBS];
	const routeExempt: Record<string, string> = { ...ROUTE_EXEMPT };
	for (const contribution of contributions) {
		for (const [tool, effect] of Object.entries(contribution.effects ?? {})) effects[tool] = effect;
		for (const actionTable of contribution.verbs ?? []) verbs.push(actionTable);
		Object.assign(routeExempt, contribution.routeExempt);
	}
	return { effects, verbs, routeExempt };
}

/** The class of one tool's default call, or `undefined` for a tool the table does not know. */
export function classOfTool(toolName: string, table?: PolicyTable): EffectClass | undefined {
	return tableOrBase(table).effects[toolName]?.class;
}

/**
 * The class of one call: its tool's row, refined by the action when the tool has one.
 *
 * `undefined` is the gap — a tool this build has no row for — and a caller that admits a gap anyway
 * has to say why. A tool with a table and an action neither table names is its tool's class, because
 * a call the action cannot classify is not thereby a read.
 */
export function effectOf(toolName: string, input?: unknown, table?: PolicyTable): EffectClass | undefined {
	const effect = tableOrBase(table).effects[toolName];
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
 * never reaches `execute`, and a tool's own gate is the strict reader — it refuses a verb its list
 * does not name.
 */
function gitVerbClass(raw: unknown): EffectClass {
	const verb = normalize(GIT_VERBS, raw);
	if (verb === undefined || GIT_VERBS.kind[verb] === "read") return "none";
	return GIT_REMOTE_ACTIONS.has(verb) ? "remote" : "tree";
}

/** Whether the table has a row for `toolName`. */
export function isClassified(toolName: string, table?: PolicyTable): boolean {
	return tableOrBase(table).effects[toolName] !== undefined;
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
 * first. Two callers: plan mode pins every call while planning, and a facet's write gate pins one
 * while the session holds a record in `execute`.
 */
/**
 * Whether a `subagent` registration declares the read-only parameter a mode pins. Exported for the
 * modes that read it through their own tool lookup (plan mode's `pin`), beside the one that reads it
 * from the extension API (a facet's write gate).
 */
export function supportsReadOnlyDelegation(tool: { parameters?: unknown } | undefined): boolean {
	const properties = (tool?.parameters as { properties?: Record<string, unknown> } | undefined)?.properties;
	return properties !== undefined && Object.prototype.hasOwnProperty.call(properties, SUBAGENT_READ_ONLY_PARAM);
}

/**
 * Pin a `subagent` call to read-only delegation, or say why it cannot be pinned.
 *
 * The pair plan mode used to hold alone — probe the tool, refuse when it cannot honour the
 * parameter, then set the parameter in place so the model cannot forget it — is one body, because
 * a facet's write gate pins the same flag while the session holds a record in `execute`. The
 * sentence comes back bare: the caller prefixes its own mode and appends its own guidance.
 *
 * `undefined` is the ordinary answer, and the call now runs read-only.
 */
export function pinReadOnlyDelegation(input: unknown, tool: { parameters?: unknown } | undefined): string | undefined {
	if (!supportsReadOnlyDelegation(tool)) {
		return `the registered "${SUBAGENT_TOOL}" tool does not support read-only delegation; explore with the structured tools instead.`;
	}
	if (typeof input === "object" && input !== null) {
		(input as Record<string, unknown>)[SUBAGENT_READ_ONLY_PARAM] = true;
	}
	return undefined;
}

/** Pin a `subagent` call read-only using the tool the session published, or say why it cannot be pinned. */
export function pinReadOnlySubagent(pi: Pick<ExtensionAPI, "getAllTools">, input: unknown): string | undefined {
	return pinReadOnlyDelegation(
		input,
		pi.getAllTools().find((tool) => tool.name === SUBAGENT_TOOL),
	);
}

/**
 * Whether a call to a tool with a verb table can have changed a working tree.
 *
 * The table answers it, from the `effect` each verb carries: a shared-record write is the agent
 * directory, a landing runs in a tree, a `git` commit changes the tree while a `git` log changes
 * nothing. The verb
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
 * its result publishes; `process` is the shells and `job`, where the command may already
 * have run. Every other class lands somewhere else: `none` reads, `session` writes this session's
 * own state, `record` writes shared records in the agent directory, `remote` reaches a third party.
 */
const TREE_WORK_CLASSES: ReadonlySet<EffectClass> = new Set(["tree", "process"]);

/**
 * Whether a finished call counts as work on the working tree — the question a lagging list asks, as
 * opposed to which grant admits the call.
 *
 * The classes answer it for every tool but the two a *result* has to refine, so this reads them
 * first: a shared-record write is the agent directory while `review` and `land` run in a tree, and a
 * `subagent` child is work only in its writing mode. That is what {@link isVerbWork} and
 * {@link isSubagentWork} are for, and why the tree question is not a column this table's rows could
 * hold.
 *
 * A tool with no row is the gap, and the bias is a missed reminder rather than a spent request: it
 * counts only when its registration declares `readOnlyHint: false`. The nudge used to keep its own
 * name lists beside this table, which drifted — three tools its comment called work declared no hint
 * and counted as nothing — so the question lives here, where the names already are.
 */
export function isWork(
	toolName: string,
	annotations?: ToolAnnotations,
	details?: unknown,
	table?: PolicyTable,
): boolean {
	const verbs = verbsOf(toolName, tableOrBase(table).verbs);
	if (verbs !== undefined) return isVerbWork(verbs, details);
	if (toolName === SUBAGENT_TOOL) return isSubagentWork(details);
	const kind = classOfTool(toolName, table);
	return kind === undefined ? annotations?.readOnlyHint === false : TREE_WORK_CLASSES.has(kind);
}

/**
 * Whether a finished call can have written a *file*, rather than merely started something that may
 * have read one. The difference is the `process` class: `bash`, `powershell` and `job` are
 * work, and none of them can be told from `rg` by its name, so a run that only started processes is
 * investigation until something else writes.
 */
export function isFileWrite(
	toolName: string,
	annotations?: ToolAnnotations,
	details?: unknown,
	table?: PolicyTable,
): boolean {
	if (classOfTool(toolName, table) === "process") return false;
	return isWork(toolName, annotations, details, table);
}
