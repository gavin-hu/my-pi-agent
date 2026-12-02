/**
 * The board's tools: one per noun, and the seat's read-only `git` reader.
 *
 * `board` is the collection and never names a card; `card` is one card, by the id every one of its verbs
 * names. A model picks a tool by whether it has an id, which is the one rule the two surfaces share, and
 * a verb belongs to exactly one of them. What a call *does* lives in `lib/workflow/dispatch.ts` and
 * `lib/workflow/card-dispatch.ts` — so this module is the surface: the names, the schemas, the text the
 * prompt budget measures, and the transcript hooks `render.ts` owns.
 *
 * The `git` tool is small enough to keep here: it builds its argv in `lib/git/read.ts` and never reaches
 * a shell. It is offered with the board and `card` (`MEMBER_TOOLS`), because it is what a session reads
 * the repository with when it does not want a shell — a coordinator most of all.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type, type Static } from "typebox";
import { resolveEffectiveCwd } from "../../lib/host/env.ts";
import type { GitResult } from "../../lib/git/runner.ts";
import type { Deliver } from "../../lib/session/client.ts";
import { BOARD_TOOL, CARD_TOOL, GIT_TOOL, GIT_VERBS } from "../../lib/host/tool-names.ts";
import { StringEnum } from "../../lib/host/tool-schema.ts";
import type { BoardSession } from "../../lib/workflow/session.ts";
import type { VerifyRun } from "../../lib/workflow/answer.ts";
import { BOARD_VERBS, CARD_VERBS, type Verbs } from "../../lib/workflow/actions.ts";
import { type BoardArgs, BoardParams, type CardArgs, CardParams } from "../../lib/workflow/params.ts";
import { renderBoardCall, renderBoardResult, renderCardCall, renderCardResult } from "./render.ts";

/** The verbs as one sentence, in the table's order; the table owns the words. */
function verbHelp<Action extends string>(verbs: Verbs<Action>): string {
	return `${verbs.actions.map((action) => `\`${action}\` ${verbs.docs[action]}`).join("; ")}.`;
}

/**
 * The two tools' descriptions: what the noun is, and the verbs that act on it.
 *
 * Exported, with the guidelines and snippets, so the surface budget in `test/prompt-budget.test.ts`
 * measures the text that is really registered instead of a second copy of it. The verbs are stated once,
 * in the tables `actions.ts` owns.
 */
export const BOARD_DESCRIPTION =
	"The shared feature list for this repository: one card per feature, which any session reads and writes. " +
	`${verbHelp(BOARD_VERBS)} A card's own life is the \`card\` tool's.`;

export const CARD_DESCRIPTION =
	"One card, by the id every verb names: its lane, owner, contract, notes, and the offer to a peer. " +
	`${verbHelp(CARD_VERBS)}`;

/**
 * The workflow itself: the order a card moves in, the lane count, and the offer.
 *
 * No verb doc can say the order, because each one owns a single verb — the gates are what a session gets
 * wrong on its own, and a checklist that stops at `execute` leaves the review to a paragraph a model
 * reads only when it reaches `done`. The order lives on `card` because that is the tool a session works a
 * card with; the board's three are the round's, which a lead does alone. Everything else a bullet used to
 * say is stated once by the field or the verb it is about — a `blocked` card's resume is the `blocker`
 * parameter's sentence, `dependsOn`'s refusal is its own parameter's, and "in `execute` they are the
 * write boundary" closes `paths`. Repeating one here costs every request for nothing, which is what the
 * ceiling in `test/prompt-budget.test.ts` is for: one idea per bullet, and none of them already said.
 */
export const CARD_GUIDELINES = [
	"`take` a card, design it in plan mode, `contract` it, `present` it, then `move` it to `execute`; `present` again before `done`.",
	"Never edit a card you do not hold: `hand` it on, or `release` it — `release from` takes back a stopped owner's.",
	"An offer in your mail is nobody's: `take` it, then plan it.",
];

/** The board's three: the round, the lane count, and the role that signs. */
export const BOARD_GUIDELINES = [
	"`read round` is the lead's: who is here, and what needs a decision.",
	"Note each phase, and release a card you stop holding, so the lane count means what it says.",
	"`seat` is the role that presents and lands: take it to dispatch; `/lead` is the way in with the mode.",
];

/** The one line in the system prompt's tool list: the verbs, and nothing they do. */
export const BOARD_SNIPPET = `The shared feature list for this repository: ${BOARD_VERBS.actions.join(", ")}.`;

export const CARD_SNIPPET = "One card by id: its lane, contract, notes, and the offer to a peer.";

export function registerTools(
	pi: ExtensionAPI,
	runtime: BoardSession,
	deps: { notify?: Deliver; verify?: VerifyRun } = {},
): void {
	pi.registerTool({
		name: BOARD_TOOL,
		label: "Board",
		// Offered only while this session is on the team, or with no bus loaded: the entry's sync
		// decides, and a registration that activated it would put the tool in every session's list.
		defaultActive: false,
		description: BOARD_DESCRIPTION,
		promptSnippet: BOARD_SNIPPET,
		promptGuidelines: BOARD_GUIDELINES,
		parameters: BoardParams,
		annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
		executionMode: "sequential",
		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			// The state read is the session's own: the door asks for it through the input rather than
			// importing the surface, and loading it here keeps it off the registration graph. The dispatch
			// loads the same way: the tool exists before any call does, so nothing about an action's run
			// is worth paying at registration.
			const { runAction } = await import("../../lib/workflow/dispatch.ts");
			return runAction({
				pi,
				runtime,
				ctx,
				deps,
				args: params as BoardArgs,
				readState: (input) => import("./state-read.ts").then((module) => module.readState(input)),
			});
		},
		renderCall: renderBoardCall,
		renderResult: renderBoardResult,
	});
	pi.registerTool({
		name: CARD_TOOL,
		label: "Card",
		// Offered with the board: one activation rule for the two halves of one surface, so a session that
		// may not work a card is not offered half of it.
		defaultActive: false,
		description: CARD_DESCRIPTION,
		promptSnippet: CARD_SNIPPET,
		promptGuidelines: CARD_GUIDELINES,
		parameters: CardParams,
		annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
		executionMode: "sequential",
		async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
			// The dispatch loads per call, as the board's does: the tool exists before any call does, so
			// nothing about a verb's run is worth paying at registration.
			const { runCard } = await import("../../lib/workflow/card-dispatch.ts");
			return runCard({ pi, runtime, ctx, deps, args: params as CardArgs });
		},
		renderCall: renderCardCall,
		renderResult: renderCardResult,
	});
	registerGitTool(pi);
}

/** A revision token the schema accepts: no leading `-`, no whitespace, no shell punctuation. */
const GIT_REF_PATTERN = "^[A-Za-z0-9_./@^~{}+:=][A-Za-z0-9_./@^~{}+:=,-]*$";

/** A path passed after `--`: no control characters. */
const GIT_PATH_PATTERN = "^[^\\u0000-\\u001f]*$";

/** Most commits `log` returns when `limit` is omitted, and the hard cap. */
const DEFAULT_LOG_LIMIT = 20;
const MAX_LOG_LIMIT = 200;

/**
 * The `git` tool's parameters.
 *
 * A closed verb set and typed fields, so the host refuses an unknown verb or a ref that could be an
 * option before `execute` runs. The schema pattern is the first guard; `gitArgv` refuses a leading
 * `-` again so a direct caller cannot turn a field into a flag either.
 */
export const GitParams = Type.Object({
	action: StringEnum(GIT_VERBS, {
		description: "Which read-only view to return; the schema lists every verb, and none writes.",
	}),
	ref: Type.Optional(
		Type.String({
			pattern: GIT_REF_PATTERN,
			maxLength: 512,
			description:
				"`show`, `log`, `diff`, `blame`, `ls-tree`, `cat-file`, `rev-parse`, `merge-base`, `describe`: a commit, tag, branch, range, or `sha:path`; `HEAD` where the verb has a default.",
		}),
	),
	other: Type.Optional(
		Type.String({ pattern: GIT_REF_PATTERN, maxLength: 512, description: "`merge-base`: the second revision." }),
	),
	path: Type.Optional(
		Type.String({
			pattern: GIT_PATH_PATTERN,
			maxLength: 1024,
			description: "`status`, `diff`, `log`, `show`, `blame`, `ls-tree`: one path or pathspec, after `--`.",
		}),
	),
	limit: Type.Optional(
		Type.Integer({ minimum: 1, maximum: MAX_LOG_LIMIT, description: "`log`: most commits, 1-200 (default 20)." }),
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

/** Register the seat's read-only `git` tool: inactive until the seat's tool set asks for it. */
function registerGitTool(pi: ExtensionAPI): void {
	pi.registerTool({
		name: GIT_TOOL,
		label: "Git",
		// Inactive until membership offers it (`MEMBER_TOOLS`): a repository reader a team gets with the round.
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
