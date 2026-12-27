/**
 * Base's own action table and the generic verb-table helpers.
 *
 * `git` is the one tool base owns with verbs, so its table lives here. The generic shape and readers
 * are `host/policy/verbs.ts` (re-exported here), so a facet's own table uses the same one answer
 * without base knowing its tools. The docs and field tables live beside the verbs for the same reason:
 * a description built from a second copy is a description that drifts.
 */

import { GIT_TOOL } from "../../host/tool-names.ts";
import type { Verbs } from "../../host/policy/verbs.ts";

export { isPresentedRun, isReadAction, isWorkAction, normalize, verbHelp } from "../../host/policy/verbs.ts";
export type { VerbEffect, VerbKind, Verbs } from "../../host/policy/verbs.ts";

/**
 * The `git` tool's verbs: the ten that read the repository, then the seven that change it.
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
	"switch",
	"branch",
	"fetch",
	"push",
] as const;

/** One `git` verb. */
export type GitAction = (typeof GIT_ACTIONS)[number];

/**
 * The `git` tool: seventeen verbs, ten of them reads.
 *
 * The read half is ten argv that touch nothing, and `effect: "none"` where the write half says
 * `work`: each changes the tree or a ref. No verb here destroys what its argv cannot name.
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
		switch: "write",
		branch: "write",
		fetch: "write",
		push: "write",
	},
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
		switch: "work",
		branch: "work",
		fetch: "work",
		push: "work",
	},
	docs: {
		status: "short status with the branch",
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
		commit: "records the named paths as a commit",
		restore: "puts paths back from a ref",
		switch: "changes branch",
		branch: "creates a branch",
		fetch: "updates a remote's refs (origin by default)",
		push: "publishes a branch to a remote (origin by default)",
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
		commit: ["message", "paths", "amend", "expected"],
		restore: ["ref", "paths", "staged"],
		switch: ["ref"],
		branch: ["ref", "other"],
		fetch: ["ref", "remote"],
		push: ["ref", "remote", "expected"],
	},
};

/** Base's tables, so a caller that keeps one list cannot forget it. */
export const VERBS: readonly Verbs<string>[] = [GIT_VERBS];

/** One table by the name of the tool it belongs to, over the given tables or base's own. */
export function verbsOf(tool: string, tables: readonly Verbs<string>[] = VERBS): Verbs<string> | undefined {
	return tables.find((verbs) => verbs.tool === tool);
}
