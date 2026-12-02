/**
 * What a tool call does to the world, and what a role is allowed to do about it.
 *
 * One table, `EFFECTS`, classes every tool this package knows by the surface its call lands on
 * (the classes themselves are the floor's, `effects.ts`) —
 * `none`, `session`, `board`, `tree`, `remote`, `process` — and a role is a grant list over those
 * classes. The seat, plan mode and rewind all build from it, so a tool added tomorrow is classified
 * once and admitted (or not) by three roles that never name it.
 *
 * **Two questions, deliberately apart.** This table answers *which grant admits a call* — a review
 * lands on the board and a shell lands in a process, so the seat's grants admit the first and judge
 * the second. Whether a call can have changed a working tree is a different question, answered by
 * `isWork` over these classes plus `isBoardWork`/`isSubagentWork` for the two calls a result refines.
 * It reads the table rather than adding a column to it: `board`'s `review` runs a command in the tree
 * it names and is still `board` class, because the seat's grant is what admits it, so a row cannot
 * hold the answer. Folding the two would make the table claim something its rows cannot say.
 *
 * **The gap.** A tool with no row is refused by name, never admitted by default: a permission
 * decision cannot rest on a name nobody classified. Plan mode may still admit one through its
 * annotation door, because that mode is a read-only *tool* gate — the tool's own `readOnlyHint` is
 * its testimony, read beside the parameter schema it publishes, so a hint cannot admit a tool whose
 * schema names a path — while the seat is a role admission and takes no testimony at all.
 *
 * **Why roles are grants and not lists.** Every admission used to be "is this name on the list, or
 * annotated read-only", so a new reader had to be remembered in three files. A class is that answer
 * with the names factored out. The exceptions that remain are the ones a class cannot express: a
 * role that keeps a tool its grants would hide (`judged`), or declines one its grants would admit
 * (`deny`), and each is written with its reason.
 *
 * Value-only: one construction answers one caller, the tool lookup is the caller's, and no module
 * here holds state.
 */

import type { ExtensionAPI, ToolAnnotations } from "@earendil-works/pi-coding-agent";
import type { EffectClass } from "./effects.ts";
import { BOARD_VERBS, CARD_VERBS, isReadAction, isWorkAction, type Verbs } from "../workflow/actions.ts";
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
	RUN_DOCTOR_TOOL,
	SESSION_TOOL,
	SUBAGENT_READ_ONLY_PARAM,
	SUBAGENT_TOOL,
	TODO_TOOL,
	WATCH_TOOL,
	WEB_FETCH_TOOL,
	WEB_SEARCH_TOOL,
	WRITE_TOOL,
} from "./tool-names.ts";

/** The one shell with no read-only form: a process, and judged by lane rather than by grammar. */
const POWERSHELL_TOOL = "powershell";

/**
 * Five names whose constant lives in the extension that registers it, so `lib/` cannot import one
 * without importing a surface. The registry walk (`test/effects.test.ts`) is what makes a rename of
 * any of them fail here instead of drifting: it asks every registered tool for its row.
 */
const CODE_REVIEW_TOOL = "code_review";
const MEMORY_TOOL = "memory";
const OPEN_PATH_TOOL = "open_path";
const SEND_WECHAT_TOOL = "send_wechat";
const WORKTREE_TOOL = "worktree";

/**
 * Words that mark a parameter as path-carrying. A key is split on camelCase and non-alphanumerics,
 * so `outputDir`, `file_path`, and `SourceFiles` all match.
 *
 * The list is deliberately over-eager: a schema that merely *could* name a file is enough to refuse a
 * hint, and the tools that really do read a path are the readers a role admits by their class.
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

/** Whether a property name carries a path word. */
function pathKey(key: string): boolean {
	const words = key
		.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter(Boolean);
	return words.some((word) => PATH_KEY_WORDS.has(word));
}

/**
 * Whether a tool's parameter schema can take a file path — the question a `readOnlyHint` cannot
 * answer, asked of the schema the tool publishes instead of the call it was handed.
 *
 * A schema that does not enumerate its properties is an unenumerable one, and an unenumerable
 * schema cannot be shown path-free: `properties` absent, or `additionalProperties` alongside it, is
 * a caller free to send a path the tool never named. Both answer `true`, so the bias is a refusal
 * rather than a hint trusted on a shape nobody declared.
 *
 * One caller: the annotation door below. This is a *path* question and not the effect table's — a
 * reader is `none`-class, but so are the trackers, and neither list can be derived from the other.
 */
export function takesPath(parameters: unknown): boolean {
	if (typeof parameters !== "object" || parameters === null) return true;
	const schema = parameters as { properties?: unknown; additionalProperties?: unknown };
	if (schema.properties === undefined || schema.additionalProperties !== undefined) return true;
	if (typeof schema.properties !== "object" || schema.properties === null) return true;
	return Object.keys(schema.properties).some(pathKey);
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
 * the seat's board grant is what admits it (see `isBoardWork` for the tree question). A tool from
 * another package has no row and is the gap.
 */
export const EFFECTS: Readonly<Record<string, Effect>> = {
	// Readers and the model's own context.
	read: { class: "none" },
	grep: { class: "none" },
	find: { class: "none" },
	ls: { class: "none" },
	[READ_DOC_TOOL]: { class: "none" },
	[RUN_DOCTOR_TOOL]: { class: "none" },
	[GIT_TOOL]: { class: "none" },
	[WEB_SEARCH_TOOL]: { class: "none" },
	[WEB_FETCH_TOOL]: { class: "none" },
	[TODO_TOOL]: { class: "none" },
	[GOAL_TOOL]: { class: "none" },
	[QUESTION_TOOL]: { class: "none" },
	// This session's state outside its context: the plan file, the memory store, the user's editor.
	[PLAN_TOOL]: { class: "session" },
	[MEMORY_TOOL]: { class: "session" },
	[OPEN_PATH_TOOL]: { class: "session" },
	// The board's and the bus's records, in the agent directory.
	[BOARD_TOOL]: {
		class: "board",
		// The board is one tool over five verbs: `read` and `state` read, the rest write it.
		byAction: (raw) => (isReadAction(BOARD_VERBS, raw) ? "none" : "board"),
	},
	[CARD_TOOL]: {
		class: "board",
		// A card is one tool over fifteen verbs: `show` reads, the rest write it.
		byAction: (raw) => (isReadAction(CARD_VERBS, raw) ? "none" : "board"),
	},
	[SESSION_TOOL]: { class: "board" },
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
 * Whether a call to one of the board's two tools only reads it.
 *
 * Each is a tool over many verbs, so its `readOnlyHint` says "may write" and cannot answer this. The
 * verb can, and it travels in the call's input — and in the result's `details`, which is all a
 * `tool_execution_end` event carries. Plan mode asks before the call and the todo nudge after it, so
 * the answer lives here once — and the answer is the tool's own table, because a verb list kept here
 * is a list that drifts.
 */
export function isReadCall(verbs: Verbs<string>, call: unknown): boolean {
	if (typeof call !== "object" || call === null) return false;
	return isReadAction(verbs, (call as { action?: unknown }).action);
}

/**
 * The table one of the board's two tools owns, or nothing for any other tool.
 *
 * The two are asked the same two questions — does this read, did it do work — and both answers come
 * from the table, so the pair of branches that used to name each tool once now names the table.
 */
export function boardVerbsOf(toolName: string): Verbs<string> | undefined {
	if (toolName === BOARD_TOOL) return BOARD_VERBS;
	if (toolName === CARD_TOOL) return CARD_VERBS;
	return undefined;
}

/**
 * Whether a `subagent` tool declares the read-only parameter a mode pins. A mode that only reads
 * must not start a writing child, and a `subagent` that cannot honour the flag is refused rather
 * than run read-write — which is why the probe, the pin, and the parameter name agree here, beside
 * the classification both modes already share, instead of in the extension that happened to need it
 * first. Two callers: plan mode pins every call while planning, and the board's write gate pins one
 * while the session holds no card in `execute`.
 */
export function supportsReadOnlyDelegation(pi: Pick<ExtensionAPI, "getAllTools">): boolean {
	const info = pi.getAllTools().find((tool) => tool.name === SUBAGENT_TOOL);
	const properties = (info?.parameters as { properties?: Record<string, unknown> } | undefined)?.properties;
	return properties !== undefined && Object.prototype.hasOwnProperty.call(properties, SUBAGENT_READ_ONLY_PARAM);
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
	if (!supportsReadOnlyDelegation(pi)) {
		return `the registered "${SUBAGENT_TOOL}" tool does not support read-only delegation; explore with the structured tools instead.`;
	}
	if (typeof input === "object" && input !== null) {
		(input as Record<string, unknown>)[SUBAGENT_READ_ONLY_PARAM] = true;
	}
	return undefined;
}

/**
 * Whether a call to one of the board's two tools can have changed a working tree.
 *
 * Not the complement of {@link isReadCall}: plan mode must admit a `read` and refuse a card write,
 * while the todo nudge needs to know whether a call did work — and a card write did none, because the
 * board lives in the agent directory. `present` at the review gate and `land` are the two on the
 * other side, and the review's answer is the result's own `sign`. The answer is the tool's effect
 * table, read from the same place a `tool_execution_end` event carries: the result's `details`.
 */
export function isBoardWork(verbs: Verbs<string>, call: unknown): boolean {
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
export function isSubagentWork(call: unknown): boolean {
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
 * `subagent` child is work only in its writing mode. That is what {@link isBoardWork} and
 * {@link isSubagentWork} are for, and why the tree question is not a column this table's rows could
 * hold.
 *
 * A tool with no row is the gap, and the bias is a missed reminder rather than a spent request: it
 * counts only when its registration declares `readOnlyHint: false`. The nudge used to keep its own
 * name lists beside this table, which drifted — three tools its comment called work declared no hint
 * and counted as nothing — so the question lives here, where the names already are.
 */
export function isWork(toolName: string, annotations?: ToolAnnotations, details?: unknown): boolean {
	if (toolName === BOARD_TOOL || toolName === CARD_TOOL) {
		const verbs = boardVerbsOf(toolName);
		return verbs !== undefined && isBoardWork(verbs, details);
	}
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

/** How a tool would be treated in a role: kept active, or hidden. */
type ToolKind = "read-only" | "mutating";

/** A role over the table: which classes it grants, and the exceptions a class cannot say. */
export interface Role {
	/** The classes this role admits. */
	grants: readonly EffectClass[];
	/**
	 * Tools it keeps active but judges itself, per call: the seat's pinned child, plan's
	 * action-read board and its shell. A judged tool is never admitted by its class.
	 */
	judged?: readonly string[];
	/**
	 * Tools it declines even though its grants would admit them: the seat's board grant covers the
	 * memory store and the review page, and the round is neither.
	 */
	deny?: readonly string[];
	/**
	 * Whether a tool's own `readOnlyHint` can admit it, when its schema takes no path. Plan's door;
	 * the seat's role takes none.
	 */
	annotations?: boolean;
}

/**
 * The three roles, as the extensions state them.
 *
 * Each is the list it replaced, expressed as grants: the seat's seventeen names are
 * `none ∪ session ∪ board` minus three it declines, plus the one it judges; plan's are `none` plus
 * the three it judges; rewind's are `none`. `test/effects.test.ts` asserts each admitted set against
 * the list it replaced, name by name, so a grant that widened would fail there rather than in a
 * model's turn.
 */
export const ROLES: Readonly<Record<"seat" | "planning" | "reading", Role>> = {
	seat: {
		grants: ["none", "session", "board"],
		judged: [SUBAGENT_TOOL],
		deny: [MEMORY_TOOL, OPEN_PATH_TOOL, CODE_REVIEW_TOOL],
	},
	planning: { grants: ["none"], judged: [BASH_TOOL, SUBAGENT_TOOL, BOARD_TOOL, CARD_TOOL], annotations: true },
	reading: { grants: ["none"], annotations: true },
};

/** What a role says about one call. */
export interface RolePolicy {
	/** The class of one call, or `undefined` when the table has no row for its tool. */
	classOf(toolName: string, input?: unknown): EffectClass | undefined;
	/** Whether one call is admitted: its class granted, or its tool judged by the caller. */
	admits(toolName: string, input?: unknown): boolean;
	/** Whether the tool may stay active at all — the tool-set filter's question. */
	isAllowed(toolName: string): boolean;
	/** Classify a tool by name, as the read-only consumers ask it. */
	classify(toolName: string): ToolKind;
	/** `{ block: true, reason }` when a call must be blocked, else `undefined`. */
	check(toolName: string): BlockedCall | undefined;
}

interface BlockedCall {
	block: true;
	reason: string;
}

export interface RolePolicyOptions {
	/**
	 * Resolve a tool's registration — its annotations and the parameter schema it publishes — for a
	 * role whose `annotations` door is open. A tool it cannot resolve has neither, so the door stays
	 * shut on it.
	 */
	tools?: (toolName: string) => { annotations?: ToolAnnotations; parameters?: unknown } | undefined;
	/** Appended to a block reason to tell the model how to proceed. */
	guidance?: string;
}

/**
 * A policy for one role: classes decide, the role's names are its exceptions, and the caller keeps
 * whatever per-call judgement it owns (`bash`'s grammar, the board's actions, the child's pin).
 */
export function createRolePolicy(role: Role, options: RolePolicyOptions = {}): RolePolicy {
	const denied = new Set(role.deny ?? []);
	const judged = new Set(role.judged ?? []);
	const tools = options.tools;
	const guidance = options.guidance ? ` ${options.guidance}` : "";

	const classOf = (toolName: string, input?: unknown): EffectClass | undefined => effectOf(toolName, input);

	/**
	 * What the annotation door says about a tool: a hint whose schema takes no path admits it, a hint
	 * whose schema can take one is refused as a reader, and no hint at all is a shut door.
	 */
	const door = (toolName: string): "admitted" | "path" | "closed" => {
		if (role.annotations !== true) return "closed";
		const tool = tools?.(toolName);
		if (tool?.annotations?.readOnlyHint !== true) return "closed";
		return takesPath(tool.parameters) ? "path" : "admitted";
	};

	const admittedBy = (toolName: string): boolean => {
		if (denied.has(toolName)) return false;
		if (judged.has(toolName)) return true;
		const kind = classOf(toolName);
		if (kind !== undefined && role.grants.includes(kind)) return true;
		return door(toolName) === "admitted";
	};

	const classify = (toolName: string): ToolKind => (admittedBy(toolName) ? "read-only" : "mutating");

	return {
		classOf,
		admits: (toolName, input) => {
			if (denied.has(toolName)) return false;
			if (judged.has(toolName)) return true;
			const kind = classOf(toolName, input);
			return kind !== undefined && role.grants.includes(kind);
		},
		isAllowed: (toolName) => admittedBy(toolName),
		classify,
		check(toolName) {
			if (classify(toolName) === "read-only") return undefined;
			// A denied name is refused for the role's reason, not the schema's: `write` takes a path and is
			// refused by the deny list, so its sentence stays the plain one it always was.
			const reason =
				!denied.has(toolName) && door(toolName) === "path"
					? `"${toolName}" takes a file path and is not a known reader.`
					: `"${toolName}" is not read-only.`;
			return { block: true, reason: `${reason}${guidance}` };
		},
	};
}

/**
 * One per-call rule with the line the model reads for it: a judge reads the call rather than the tool —
 * `bash`'s grammar, the board's verbs, the child's pin — and `clause` writes the rule it applies, so the
 * sentence told and the rule that refuses cannot disagree. `admit` answers `undefined` or a reason.
 */
export interface Judge {
	/** The tool names it speaks for. */
	tools: readonly string[];
	clause: string;
	admit(input: unknown): string | undefined;
}

/**
 * One mode as data: `grants` is a ceiling other modes intersect, `deny` unions across the stack, `judges`
 * carries the rules a class cannot express, `annotations` opens the `readOnlyHint` door on a path-free
 * schema, and `hatch` is the sentence a refusal ends with.
 */
export interface Mode {
	name: string;
	grants: readonly EffectClass[];
	deny?: readonly string[];
	judges?: readonly Judge[];
	annotations?: boolean;
	hatch: string;
}

/** What a stack answers: the filter's name, the gate's call, the model's contract and the door. */
export interface Policy {
	allows(toolName: string): boolean;
	admits(toolName: string, input?: unknown): boolean;
	check(toolName: string, input?: unknown): { block: true; reason: string } | undefined;
	contract(): string;
	hatch(): string;
}

type Rule = { mode: Mode; judge: Judge };

/**
 * A stack of modes as one policy: a mode is a ceiling — grants intersect, denials and judges union — and a
 * refusal ends with the hatch of the mode that made it, the annotation door the stack's last resort.
 */
export function stack(
	modes: readonly Mode[],
	options: { tools?: (name: string) => { annotations?: ToolAnnotations; parameters?: unknown } | undefined } = {},
): Policy {
	const judged: Rule[] = modes.flatMap((mode) => (mode.judges ?? []).map((judge) => ({ mode, judge })));
	const namedBy = (toolName: string): readonly Rule[] => judged.filter((rule) => rule.judge.tools.includes(toolName));
	const denied = (toolName: string): boolean => modes.some((mode) => mode.deny?.includes(toolName));

	const carries = (mode: Mode, toolName: string): boolean => {
		const kind = effectOf(toolName);
		return kind !== undefined && mode.grants.includes(kind);
	};

	const door = (toolName: string): "admitted" | "path" | "closed" => {
		if (!modes.some((mode) => mode.annotations === true)) return "closed";
		const tool = options.tools?.(toolName);
		if (tool?.annotations?.readOnlyHint !== true) return "closed";
		return takesPath(tool.parameters) ? "path" : "admitted";
	};

	const allows = (toolName: string): boolean =>
		!denied(toolName) &&
		(modes.every((mode) => carries(mode, toolName)) || namedBy(toolName).length > 0 || door(toolName) === "admitted");

	/** The mode a name-level refusal belongs to: the one denying it, else the first that withholds the class. */
	const refuserOf = (toolName: string): Mode | undefined =>
		modes.find((mode) => mode.deny?.includes(toolName)) ?? modes.find((mode) => !carries(mode, toolName));

	const hatched = (mode: Mode | undefined, why: string): string => (mode?.hatch ? `${why} ${mode.hatch}` : why);

	return {
		allows,
		admits: (toolName, input) =>
			allows(toolName) && namedBy(toolName).every((rule) => rule.judge.admit(input) === undefined),
		check(toolName, input) {
			if (!allows(toolName)) {
				// The path sentence is the door's; a denied name keeps the plain one, as `createRolePolicy` words it.
				const sentence =
					!denied(toolName) && door(toolName) === "path"
						? `"${toolName}" takes a file path and is not a known reader.`
						: `"${toolName}" is not read-only.`;
				return { block: true, reason: hatched(refuserOf(toolName), sentence) };
			}
			for (const rule of namedBy(toolName)) {
				const reason = rule.judge.admit(input);
				if (reason !== undefined) return { block: true, reason: hatched(rule.mode, reason) };
			}
			return undefined;
		},
		contract: () => judged.map((rule) => rule.judge.clause).join("\n"),
		hatch: () => modes[0]?.hatch ?? "",
	};
}
