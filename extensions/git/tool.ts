/**
 * The `git` tool: ten read-only views, built as argv and never handed to a shell.
 *
 * The whole of the surface lives here — the schema, the description and the guidelines the prompt
 * budget measures, the argv builder, and the formatter — because one extension uses them all and
 * `lib/` is for a helper two do. Which verbs exist is `GIT_VERBS`' list in
 * `lib/host/tool-names.ts`, shared with the policies that admit the tool by name.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type, type Static } from "typebox";
import { resolveEffectiveCwd } from "../../lib/host/env.ts";
import type { GitResult } from "../../lib/host/git/runner.ts";
import { GIT_ACTIONS, GIT_VERBS } from "../../lib/record/workflow/actions.ts";
import { GIT_TOOL } from "../../lib/host/tool-names.ts";
import { StringEnum } from "../../lib/host/tool-schema.ts";

/** A revision token the schema accepts: no leading `-`, no whitespace, no shell punctuation. */
const GIT_REF_PATTERN = "^[A-Za-z0-9_./@^~{}+:=][A-Za-z0-9_./@^~{}+:=,-]*$";

/** A path passed after `--`: no control characters. */
const GIT_PATH_PATTERN = "^[^\\u0000-\\u001f]*$";

/** Most commits `log` returns when `limit` is omitted, and the hard cap. */
const DEFAULT_LOG_LIMIT = 20;
const MAX_LOG_LIMIT = 200;

/**
 * A git ref as a caller types one: the published bound, not only the runner's.
 *
 * The host refuses it before `execute`, so the schema states it and the table holds the row beside
 * the constant — a literal tightened here without the schema would turn a free refusal into a turn.
 */
export const MAX_REF = 512;

/** A path git is asked to read or write, published for the same reason {@link MAX_REF} is. */
export const MAX_PATH = 1024;

/**
 * The verbs this build can run: the table's read half, until the write arms exist beside them.
 *
 * It is derived from `GIT_VERBS` rather than written again, so the moment an arm is built the verb it
 * answers is already in the schema's order and the split cannot drift.
 */
const RUNNABLE_VERBS = GIT_ACTIONS.filter((verb) => GIT_VERBS.kind[verb] === "read");

/**
 * The `git` tool's parameters.
 *
 * A closed verb set and typed fields, so the host refuses an unknown verb or a ref that could be an
 * option before `execute` runs. The schema pattern is the first guard; `gitArgv` refuses a leading
 * `-` again so a direct caller cannot turn a field into a flag either.
 */
export const GitParams = Type.Object({
	action: StringEnum(RUNNABLE_VERBS, {
		// The read-only guarantee is a guideline and the verbs are the enum; a field description
		// that repeated either would be the copy that pays for itself twice.
		description: "Which read-only view to return.",
	}),
	ref: Type.Optional(
		Type.String({
			pattern: GIT_REF_PATTERN,
			maxLength: MAX_REF,
			description:
				"`show`, `log`, `diff`, `blame`, `ls-tree`, `cat-file`, `rev-parse`, `merge-base`, `describe`: a commit, tag, branch, range, or `sha:path`; `HEAD` where the verb has a default; no leading `-`.",
		}),
	),
	other: Type.Optional(
		Type.String({
			pattern: GIT_REF_PATTERN,
			maxLength: MAX_REF,
			description: "`merge-base`: the second revision; no leading `-`.",
		}),
	),
	path: Type.Optional(
		Type.String({
			pattern: GIT_PATH_PATTERN,
			maxLength: MAX_PATH,
			description: "`status`, `diff`, `log`, `show`, `blame`, `ls-tree`: one path or pathspec, after `--`.",
		}),
	),
	limit: Type.Optional(
		Type.Integer({ minimum: 1, maximum: MAX_LOG_LIMIT, description: "`log`: most commits (default 20)." }),
	),
	staged: Type.Optional(Type.Boolean({ description: "`diff`: compare the index (`--cached`)." })),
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

export interface GitDetails {
	action: GitArgs["action"];
	argv: string[];
	exitCode: number;
}

/** Local git calls are fast; cap one so a stuck invocation cannot hang a turn. */
const GIT_TIMEOUT_MS = 30_000;

const GIT_DESCRIPTION =
	"Read-only git inspection with no shell: `status`, `diff`, `log`, `show`, `blame`, `ls-tree`, " +
	"`cat-file`, `rev-parse`, `merge-base`, `describe`. It builds git's arguments itself and cannot " +
	"commit, stage, push, checkout, or write a file.";

const GIT_SNIPPET = "Inspect repository state and history read-only, with no shell.";

const GIT_GUIDELINES = [
	"Use `git` for status, diff, log, and show instead of a shell command.",
	"`git` is read-only: it cannot commit, stage, push, or write a file.",
];

/**
 * Register the read-only `git` tool.
 *
 * Inactive, and activated by a policy rather than by membership: the board's envelope offers it
 * beside `board` and `card` to a narrowed session, and plan mode asks for it so a mode with no
 * shell still reads the repository.
 */
export function registerGitTool(pi: ExtensionAPI): void {
	pi.registerTool({
		name: GIT_TOOL,
		label: "Git",
		defaultActive: false,
		description: GIT_DESCRIPTION,
		promptSnippet: GIT_SNIPPET,
		promptGuidelines: GIT_GUIDELINES,
		parameters: GitParams,
		annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
		executionMode: "sequential",
		async execute(_toolCallId, params, signal, _onUpdate, ctx) {
			const args = params as GitArgs;
			let argv: string[];
			try {
				argv = gitArgv(args);
			} catch (error) {
				return {
					content: [{ type: "text", text: error instanceof Error ? error.message : String(error) }],
					details: { action: args.action, argv: [], exitCode: 1 } satisfies GitDetails,
					isError: true,
				};
			}
			const result = await pi.exec("git", argv, {
				cwd: resolveEffectiveCwd(ctx.cwd),
				timeout: GIT_TIMEOUT_MS,
				signal,
			});
			const { text, isError } = formatGitResult(argv, result);
			return {
				content: [{ type: "text", text }],
				details: { action: args.action, argv, exitCode: result.code } satisfies GitDetails,
				...(isError ? { isError: true } : {}),
			};
		},
	});
}

/** What every diff-running verb is given, so a repository's own program never runs. */
const FORCED_DIFF_FLAGS = ["--no-textconv", "--no-ext-diff", "--no-color"] as const;

/** `limit` as git will take it: a finite positive integer, clamped to the cap. */
function commitLimit(limit: number | undefined): number {
	if (limit === undefined || !Number.isFinite(limit)) return DEFAULT_LOG_LIMIT;
	return Math.min(MAX_LOG_LIMIT, Math.max(1, Math.round(limit)));
}

/**
 * A revision as one git token, or a model-readable refusal.
 *
 * The schema's pattern already refuses a leading `-`; this is the second line, so a direct caller
 * of {@link gitArgv} cannot turn a field into an option either.
 */
function revisionOf(value: string | undefined, fallback: string, verb: string): string {
	const token = value ?? fallback;
	if (token === "" || token.startsWith("-")) {
		throw new Error(`\`git ${verb}\` needs a revision that does not start with "-".`);
	}
	return token;
}

/** `--` and a pathspec, when the call names one. */
function pathOf(path: string | undefined): string[] {
	return path === undefined || path === "" ? [] : ["--", path];
}

/** `cat-file`'s flag for the requested part of the object. */
function printFlag(print: GitArgs["print"]): string {
	if (print === "type") return "-t";
	if (print === "size") return "-s";
	return "-p";
}

/**
 * The exact `git` argv for one tool call.
 *
 * Every token is built here from a typed field, never parsed from a command string. A verb that
 * runs a diff is given {@link FORCED_DIFF_FLAGS}, a path is passed after `--`, and a revision gets
 * {@link revisionOf}. Throws a model-readable `Error` for a missing revision or path, so the tool
 * can answer with the sentence rather than git's own usage text.
 */
export function gitArgv(args: GitArgs): string[] {
	switch (args.action) {
		case "show":
			return [
				"show",
				...FORCED_DIFF_FLAGS,
				...(args.stat ? ["--stat"] : []),
				revisionOf(args.ref, "HEAD", "show"),
				...pathOf(args.path),
			];
		case "log":
			return [
				"log",
				"--oneline",
				...FORCED_DIFF_FLAGS,
				`-n${commitLimit(args.limit)}`,
				...(args.stat ? ["--stat"] : []),
				revisionOf(args.ref, "HEAD", "log"),
				...pathOf(args.path),
			];
		case "diff":
			return [
				"diff",
				...FORCED_DIFF_FLAGS,
				...(args.staged ? ["--cached"] : []),
				...(args.stat ? ["--stat"] : []),
				...(args.ref === undefined ? [] : [revisionOf(args.ref, "HEAD", "diff")]),
				...pathOf(args.path),
			];
		case "blame":
			if (args.path === undefined || args.path === "") throw new Error("`git blame` needs a path.");
			return ["blame", revisionOf(args.ref, "HEAD", "blame"), "--", args.path];
		case "status":
			return ["status", "--short", "--branch", ...pathOf(args.path)];
		case "ls-tree":
			return [
				"ls-tree",
				...(args.recursive ? ["-r"] : []),
				revisionOf(args.ref, "HEAD", "ls-tree"),
				...pathOf(args.path),
			];
		case "cat-file":
			return ["cat-file", printFlag(args.print), revisionOf(args.ref, "", "cat-file")];
		case "rev-parse":
			return ["rev-parse", "--verify", ...(args.short ? ["--short"] : []), revisionOf(args.ref, "HEAD", "rev-parse")];
		case "merge-base":
			return ["merge-base", revisionOf(args.ref, "", "merge-base"), revisionOf(args.other, "", "merge-base")];
		case "describe":
			return [
				"describe",
				...(args.tags ? ["--tags"] : []),
				...(args.always ? ["--always"] : []),
				revisionOf(args.ref, "HEAD", "describe"),
			];
		default:
			throw new Error(`Unknown git verb "${String((args as { action?: unknown }).action)}".`);
	}
}

/** Longest tool output kept before the text is cut. */
export const MAX_GIT_OUTPUT = 20_000;

/** The text and error flag a `git` call returns. */
export interface GitOutput {
	text: string;
	isError: boolean;
}

/** Cap the output at {@link MAX_GIT_OUTPUT}, marking where it was cut. */
function capGitOutput(text: string): string {
	return text.length > MAX_GIT_OUTPUT ? `${text.slice(0, MAX_GIT_OUTPUT)}\n… output truncated` : text;
}

/** The model-facing text for one git invocation, and whether it failed. */
export function formatGitResult(argv: readonly string[], result: GitResult): GitOutput {
	const command = `$ git ${argv.join(" ")}`;
	const stdout = result.stdout.trimEnd();
	if (result.code !== 0) {
		const detail = result.stderr.trim() || stdout || `git exited with code ${result.code}`;
		return { text: capGitOutput(`${command}\n${detail}`), isError: true };
	}
	return { text: stdout === "" ? `${command}\n(no output)` : capGitOutput(stdout), isError: false };
}
