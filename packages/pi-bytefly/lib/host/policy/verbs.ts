/**
 * The verb-table shape, its pure readers, and base's own `git` table.
 *
 * A tool that dispatches on `action` publishes one table: the verbs, whether each reads or writes,
 * what it can do to a working tree, its sentence and the fields it reads. The table is the one answer
 * the schema, the prompt, the effect table and the tree-work question share. Value-only, no state.
 */

import { GIT_TOOL } from "../tool-names.ts";

/** Whether a verb reads the surface or writes it. */
export type VerbKind = "read" | "write";

/**
 * What a verb's call can do to the working tree.
 *
 * `none` changes nothing anywhere and is what a reader says; `state` writes a record outside a
 * checkout; `work` runs a child process in a tree. `depends` is the one answer a verb cannot give
 * alone: a presentation runs its contract's command only at the review gate, so the result's own
 * `sign` decides it.
 */
export type VerbEffect = "none" | "state" | "work" | "depends";

/** One tool's verbs, and every answer each of them owes. */
export interface Verbs<Action extends string> {
	/** The tool's name, for the refusals that name it. */
	readonly tool: string;
	/** What a write changes, in the words the refusal uses. */
	readonly subject: string;
	/** The verbs, in the order the description lists them. */
	readonly actions: readonly Action[];
	/** Whether each verb reads or writes. */
	readonly kind: Readonly<Record<Action, VerbKind>>;
	/** Verbs whose write reaches a remote rather than the checkout's tree. */
	readonly remote?: readonly Action[];
	/** What each verb can do to a working tree. */
	readonly effect: Readonly<Record<Action, VerbEffect>>;
	/** What each verb does, in one sentence: the description is this table said once. */
	readonly docs: Readonly<Record<Action, string>>;
	/** The fields each verb acts on, so a field no verb reads cannot be published. */
	readonly fields: Readonly<Record<Action, readonly string[]>>;
}

/**
 * The verbs as one sentence, in the table's order: the table owns the words.
 *
 * Here rather than at either surface because a tool states its verbs twice — once in the tool
 * description and once on the `action` field a caller picks one with — and two hand-written
 * sentences are how a field came to offer a verb no table had (#1315).
 */
export function verbHelp<Action extends string>(verbs: Verbs<Action>): string {
	return `${verbs.actions.map((action) => `\`${action}\` ${verbs.docs[action]}`).join("; ")}.`;
}

/** An action, when the table holds it — an unknown string is not one. */
function known<Action extends string>(verbs: Verbs<Action>, raw: unknown): Action | undefined {
	return typeof raw === "string" && (verbs.actions as readonly string[]).includes(raw) ? (raw as Action) : undefined;
}

/** Whether a value is one of a tool's verbs, so an unknown one is a refusal and not a crash. */
export function normalize<Action extends string>(verbs: Verbs<Action>, raw: unknown): Action | undefined {
	return known(verbs, raw);
}

/**
 * Whether a call's action only reads.
 *
 * A call's `action` is whatever the model sent, so an unknown string is not a read: the answer has to be
 * safe before the tool has normalized the argument.
 */
export function isReadAction<Action extends string>(verbs: Verbs<Action>, raw: unknown): boolean {
	const action = known(verbs, raw);
	return action !== undefined && verbs.kind[action] === "read";
}

/**
 * Whether a finished call's action can have changed a working tree.
 *
 * A call's `action` is whatever the model sent, and a result recorded before a tool was folded may
 * carry none. An unknown or missing action is not work: the todo nudge spends a whole model request on a
 * false positive, so a missed reminder is the cheaper failure.
 */
export function isWorkAction<Action extends string>(verbs: Verbs<Action>, raw: unknown, details?: unknown): boolean {
	const action = known(verbs, raw);
	if (action === undefined) return false;
	const effect = verbs.effect[action];
	if (effect === "depends") return isPresentedRun(details);
	return effect === "work" && !(verbs.remote ?? []).includes(action);
}

/**
 * What a `present`'s gate did: the review's spot-check runs the contract's command, the contract's own
 * gate writes nothing but the record.
 *
 * The one answer a verb cannot give alone, recorded in the result's details beside the action — the same
 * record a `tool_execution_end` event carries. Anything else is not a run, the bias {@link isWorkAction}
 * states.
 */
export function isPresentedRun(details: unknown): boolean {
	if (typeof details !== "object" || details === null) return false;
	return (details as { sign?: unknown }).sign === "review";
}

/**
 * The `git` tool's verbs: the ten that read the repository, then the eight that change it.
 *
 * One list, read by the schema, the effect table, plan mode's judge and the session gate — the read
 * half first, in the order the description states them, so `kind` is a contiguous split and no caller
 * has to say which side a verb is on twice.
 */
export const GIT_ACTIONS = [
	"status",
	"diff",
	"log",
	"show",
	"blame",
	"ls-tree",
	"cat-file",
	"rev-parse",
	"merge-base",
	"describe",
	"add",
	"commit",
	"restore",
	"merge",
	"switch",
	"branch",
	"fetch",
	"push",
] as const;

/** One `git` verb. */
export type GitAction = (typeof GIT_ACTIONS)[number];

/**
 * The `git` tool: eighteen verbs, ten of them reads.
 *
 * The read half is ten argv that touch nothing, and `effect: "none"` where the write half says
 * `work`: each changes the tree or a ref. The two remote verbs are named `remote`, so the tree-work
 * question and the effect table's admission class both read one place rather than each keeping a
 * second list. No verb here destroys what its argv cannot name.
 */
export const GIT_VERBS: Verbs<GitAction> = {
	tool: GIT_TOOL,
	subject: "the repository",
	actions: GIT_ACTIONS,
	kind: {
		status: "read",
		diff: "read",
		log: "read",
		show: "read",
		blame: "read",
		"ls-tree": "read",
		"cat-file": "read",
		"rev-parse": "read",
		"merge-base": "read",
		describe: "read",
		add: "write",
		commit: "write",
		restore: "write",
		merge: "write",
		switch: "write",
		branch: "write",
		fetch: "write",
		push: "write",
	},
	remote: ["fetch", "push"],
	effect: {
		status: "none",
		diff: "none",
		log: "none",
		show: "none",
		blame: "none",
		"ls-tree": "none",
		"cat-file": "none",
		"rev-parse": "none",
		"merge-base": "none",
		describe: "none",
		add: "work",
		commit: "work",
		restore: "work",
		merge: "work",
		switch: "work",
		branch: "work",
		fetch: "work",
		push: "work",
	},
	docs: {
		status: "short status with the branch and untracked files",
		diff: "the diff, `staged` for the index",
		log: "commits, one line each",
		show: "one commit and its diff",
		blame: "who wrote each line",
		"ls-tree": "a directory in a commit",
		"cat-file": "one object",
		"rev-parse": "resolve a revision",
		"merge-base": "where two lines parted",
		describe: "the nearest tag",
		add: "stages the named paths for the next commit",
		commit: "commits the staged index, or stages and commits the named paths",
		restore: "puts paths back from a ref",
		merge: "merges a branch into the current one, or aborts a conflicted merge",
		switch: "changes branch",
		branch: "creates or deletes a branch",
		fetch: "updates a remote's refs (origin by default)",
		push: "publishes a branch to a remote (origin and current branch by default)",
	},
	fields: {
		status: ["path"],
		diff: ["ref", "path", "staged", "stat"],
		log: ["ref", "path", "limit", "stat"],
		show: ["ref", "path", "stat"],
		blame: ["ref", "path"],
		"ls-tree": ["ref", "path", "recursive"],
		"cat-file": ["ref", "print"],
		"rev-parse": ["ref", "short"],
		"merge-base": ["ref", "other"],
		describe: ["ref", "tags", "always"],
		add: ["paths"],
		commit: ["message", "paths", "amend", "expectedHead"],
		restore: ["ref", "paths", "staged"],
		merge: ["ref", "message", "noFf", "abort"],
		switch: ["ref"],
		branch: ["ref", "other", "delete"],
		fetch: ["ref", "remote"],
		push: ["ref", "remote", "expectedRemote"],
	},
};

/** Base's tables, so a caller that keeps one list cannot forget it. */
export const VERBS: readonly Verbs<string>[] = [GIT_VERBS];

/** One table by the name of the tool it belongs to, over the given tables or base's own. */
export function verbsOf(tool: string, tables: readonly Verbs<string>[] = VERBS): Verbs<string> | undefined {
	return tables.find((verbs) => verbs.tool === tool);
}
