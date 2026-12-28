/**
 * The `git` tool's published parameters and the details its renderer reads.
 *
 * The schema, its bounds and the details shape live apart from the runner (`tool.ts`) so the
 * renderer and the structured result read one contract without importing the tool's executor.
 */

import { Type, type Static } from "typebox";
import { GIT_ACTIONS } from "@gavin-hu/pi-bytefly/lib/host/policy/verbs.ts";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";

/** A revision token the schema accepts: no leading `-`, no whitespace, no shell punctuation. */
const GIT_REF_PATTERN = "^[A-Za-z0-9_./@^~{}+:=][A-Za-z0-9_./@^~{}+:=,-]*$";

/** A remote name: safe name characters, optional non-empty `/` segments, never a leading `-`. */
const GIT_REMOTE_PATTERN = "^[A-Za-z0-9_][A-Za-z0-9._-]*(?:/[A-Za-z0-9_][A-Za-z0-9._-]*)*$";
export const GIT_REMOTE_NAME = new RegExp(GIT_REMOTE_PATTERN);

/** A path passed after `--`: no control characters. */
const GIT_PATH_PATTERN = "^[^\\u0000-\\u001f]*$";

/** Most commits `log` returns when `limit` is omitted, and the hard cap. */
export const MAX_LOG_LIMIT = 200;

/**
 * A git ref as a caller types one: the published bound, not only the runner's.
 *
 * The host refuses it before `execute`, so the schema states it and the table holds the row beside
 * the constant — a literal tightened here without the schema would turn a free refusal into a turn.
 */
export const MAX_REF = 512;

/** A remote name git is asked to use, published for the same reason {@link MAX_REF} is. */
export const MAX_REMOTE = 256;

/** A path git is asked to read or write, published for the same reason {@link MAX_REF} is. */
export const MAX_PATH = 1024;

/**
 * Most paths one call carries: a payload bound, never a commit-size rule. `commit` without `paths`
 * commits the whole staged index, so a logical commit is not capped by this number.
 */
export const MAX_PATHS = 512;

/** Longest commit message the schema publishes, counted in characters, not lines. */
export const MAX_MESSAGE = 2000;

/**
 * The `git` tool's parameters.
 *
 * A closed verb set and typed fields, so the host refuses an unknown verb or a ref that could be an
 * option before `execute` runs. The schema pattern is the first guard; `gitArgv` refuses a leading
 * `-` again so a direct caller cannot turn a field into a flag either.
 */
export const GitParams = Type.Object({
	action: StringEnum(GIT_ACTIONS, {
		// The prompt and the description carry the verbs; a field description that repeated them
		// would be the copy that pays for itself twice.
		description: "Which view or write to run.",
	}),
	ref: Type.Optional(
		Type.String({
			pattern: GIT_REF_PATTERN,
			maxLength: MAX_REF,
			description:
				"`show`, `log`, `diff`, `blame`, `ls-tree`, `cat-file`, `rev-parse`, `merge-base`, `describe`, `restore`, `merge`, `switch`, `branch`, `fetch`, `push`: a commit, tag, branch, remote ref, or `sha:path`; no leading `-`. `branch` names the branch to create or delete; `push` defaults to the current branch.",
		}),
	),
	remote: Type.Optional(
		Type.String({
			pattern: GIT_REMOTE_PATTERN,
			maxLength: MAX_REMOTE,
			description: "`fetch`, `push`: the remote name (default `origin`); no leading `-`.",
		}),
	),
	other: Type.Optional(
		Type.String({
			pattern: GIT_REF_PATTERN,
			maxLength: MAX_REF,
			description:
				"`merge-base`: the second revision; `branch` (create only): the new branch's start point, refused with `delete`; no leading `-`.",
		}),
	),
	path: Type.Optional(
		Type.String({
			pattern: GIT_PATH_PATTERN,
			maxLength: MAX_PATH,
			description: "`status`, `diff`, `log`, `show`, `blame`, `ls-tree`: one path or pathspec, after `--`.",
		}),
	),
	paths: Type.Optional(
		Type.Array(Type.String({ pattern: GIT_PATH_PATTERN, maxLength: MAX_PATH }), {
			maxItems: MAX_PATHS,
			description:
				"`add`, `commit`, `restore`: the paths it writes, after `--`; never `.`. `commit` without `paths` commits the staged index.",
		}),
	),
	message: Type.Optional(Type.String({ maxLength: MAX_MESSAGE, description: "`commit`, `merge`: the message." })),
	expectedHead: Type.Optional(
		Type.String({
			pattern: GIT_REF_PATTERN,
			maxLength: MAX_REF,
			description:
				"`commit` with `amend`: the local HEAD sha you read — a full or abbreviated commit id; the amend refuses if the tip moved.",
		}),
	),
	expectedRemote: Type.Optional(
		Type.String({
			pattern: GIT_REF_PATTERN,
			maxLength: MAX_REF,
			description:
				"`push`: the remote sha you read — `rev-parse origin/<branch>`, not local HEAD; the push uses a lease and replaces only that.",
		}),
	),
	amend: Type.Optional(Type.Boolean({ description: "`commit`: rewrite the tip instead of adding to it." })),
	noFf: Type.Optional(
		Type.Boolean({ description: "`merge`: create a merge commit even when fast-forward is possible." }),
	),
	abort: Type.Optional(Type.Boolean({ description: "`merge`: abort a conflicted merge instead of starting one." })),
	delete: Type.Optional(
		Type.Boolean({
			description: "`branch`: delete the merged branch named in `ref` instead of creating one; `other` is refused.",
		}),
	),
	limit: Type.Optional(
		Type.Integer({ minimum: 1, maximum: MAX_LOG_LIMIT, description: "`log`: most commits (default 20)." }),
	),
	staged: Type.Optional(Type.Boolean({ description: "`diff`, `restore`: the index, not the working tree." })),
	stat: Type.Optional(Type.Boolean({ description: "`diff`, `log`, `show`: a diffstat instead of content." })),
	recursive: Type.Optional(Type.Boolean({ description: "`ls-tree`: recurse (`-r`)." })),
	tags: Type.Optional(Type.Boolean({ description: "`describe`: use any ref, not only annotated tags." })),
	always: Type.Optional(Type.Boolean({ description: "`describe`: fall back to the abbreviated commit." })),
	short: Type.Optional(Type.Boolean({ description: "`rev-parse`: abbreviate the object id." })),
	print: Type.Optional(
		StringEnum(["content", "type", "size"] as const, {
			description: "`cat-file`: the object's content, type, or size.",
		}),
	),
});

export type GitArgs = Static<typeof GitParams>;

/** What one git call hands its renderer and its structured mirror. */
export interface GitDetails {
	action: GitArgs["action"];
	argv: string[];
	exitCode: number;
	/** Trimmed stdout of the call, capped, so a script can read what a verb printed. */
	output?: string;
	/** The refusal or git's failure detail; present when the call did not succeed. */
	error?: string;
	/** The next step a failed call's known recovery names, when one exists. */
	hint?: string;
	/** The commit a write left `HEAD` at, so a later reader need not ask again. */
	sha?: string;
	/** The branch a `switch` or `branch` names. */
	branch?: string;
}
