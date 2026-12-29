/**
 * The `git` tool: eighteen views and writes, built as argv and never handed to a shell.
 *
 * The whole of the surface lives here — the schema, the description and the guidelines the prompt
 * budget measures, the argv builder, and the formatter — because one extension uses them all and
 * `lib/` is for a helper two do. Which verbs exist is `GIT_VERBS` in `lib/host/policy/verbs.ts`,
 * shared with the effect table, plan mode's judge and the board's gate, so the prompt and the four
 * admissions cannot disagree about what the tool can do.
 *
 * Two kinds of verb, and the argv is where the difference is enforced rather than described: a read
 * builds the same command it built when this tool could only read, and a write builds one whose every
 * flag is the builder's — no `-A`, no `--hard`, no `--force`, no `--no-verify`. A caller's choice is a
 * path, a ref, a message or a sha; it is never a flag.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { effectiveCwdOf, ENV_GIT_READ_ONLY, worktreeRoot } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { sessionIdOf } from "@gavin-hu/pi-bytefly/lib/host/session-context.ts";
import { gitOnPath, insideRepository } from "@gavin-hu/pi-bytefly/lib/host/git/probe.ts";
import {
	createExecRunner,
	type GitResult,
	NO_TERMINAL_PROMPT,
	type RunGit,
} from "@gavin-hu/pi-bytefly/lib/host/git/runner.ts";
import { GIT_ACTIONS, GIT_VERBS, verbHelp } from "@gavin-hu/pi-bytefly/lib/host/policy/verbs.ts";
import { routeRule } from "@gavin-hu/pi-bytefly/lib/host/routing.ts";
import { GIT_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { startToolProgress } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool-clock.ts";
import { renderGitCall, renderGitResult } from "./render.ts";
import { GitToolResult, toGitStructured } from "./result.ts";
import { GIT_REMOTE_NAME, GitParams, type GitArgs, type GitDetails, MAX_LOG_LIMIT } from "./schema.ts";

export { GitParams, MAX_MESSAGE, MAX_PATH, MAX_PATHS, MAX_REF, MAX_REMOTE } from "./schema.ts";
export type { GitArgs, GitDetails } from "./schema.ts";

/**
 * Why this call cannot run, when this process is a read-only delegated child (or the env says so).
 *
 * The child still receives the one `git` tool, because `--tools` selects tool names and not verbs;
 * the guard is the verb table's own `kind`, so a write added to `GIT_VERBS` is refused here too.
 */
export function gitReadOnlyRefusal(action: GitArgs["action"]): string | undefined {
	if (process.env[ENV_GIT_READ_ONLY] !== "1") return undefined;
	return GIT_VERBS.kind[action] === "write"
		? "`git` is read-only in this delegated child: only the reading verbs run."
		: undefined;
}

/** The sentence every git verb receives outside a repository: no process runs where no history can be. */
export const GIT_NOT_A_REPOSITORY =
	"not inside a git repository — there is no history here; read files with `read`, `grep`, `find` or `ls`.";

/** The sentence every git verb receives when no runnable git is on PATH. */
export const GIT_NOT_INSTALLED =
	"git is not installed or not on PATH — install git, then restart Pi before using the git tool.";

/** Host seams for tests: whether git can run, instead of reading process PATH. */
export interface GitToolDeps {
	readonly gitAvailable?: () => boolean;
}

/** Most commits `log` returns when `limit` is omitted, and the hard cap. */
const DEFAULT_LOG_LIMIT = 20;

/** Local git calls are fast; cap one so a stuck invocation cannot hang a turn. */
const TREE_TIMEOUT_MS = 60_000;

/** A network verb may wait on a server, so it gets more room than the tree verbs. */
const NETWORK_TIMEOUT_MS = 120_000;

/** The verbs that reach a remote, and so need a longer deadline and no credential prompt. */
const NETWORK_ACTIONS: ReadonlySet<string> = new Set(["fetch", "push"]);

const GIT_DESCRIPTION =
	"Git without a shell: every argument is built from a field, never parsed, so a path cannot become a " +
	`flag. ${verbHelp(GIT_VERBS)}`;

const GIT_SNIPPET = "Inspect and change the repository without a shell.";

const GIT_GUIDELINES = [
	routeRule(GIT_TOOL),
	"A `commit` with `paths` stages and commits those paths, new files included; without `paths` it commits the staged index — nothing stages the whole tree.",
	"Write verbs change the tree; readers never do.",
	"`commit` and `push` may run the repository's own hooks; the tool itself never starts a shell.",
];

/**
 * Register the read-only-or-writing `git` tool.
 *
 * Registered active in every session, like every tool this pack ships (#1621): the list answers
 * whether the build has the tool, never whether this session may use it. Which verbs a session may
 * run is not this tool's question — the mode's judge and the round's gate answer it per call — and
 * a solo session needs git most of all, so there is no rule here to state.
 */
export function registerGitTool(pi: ExtensionAPI, deps: GitToolDeps = {}): void {
	const run = createExecRunner(pi);
	pi.registerTool({
		name: GIT_TOOL,
		label: "Git",
		description: GIT_DESCRIPTION,
		promptSnippet: GIT_SNIPPET,
		promptGuidelines: GIT_GUIDELINES,
		parameters: GitParams,
		outputSchema: GitToolResult,
		// Annotations are per tool, not per action: the union of the ten readers and eight writers is
		// not read-only, can discard work (`restore`, `amend`) or move a remote ref (`push`), and
		// reaches the network on `fetch`/`push`, so the conservative flags stay.
		annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
		executionMode: "sequential",
		async execute(_toolCallId, params, signal, onUpdate, ctx) {
			const args = params as GitArgs;
			const { strayField } = await import("@gavin-hu/pi-bytefly/lib/host/stray-fields.ts");
			const stray = strayField(args.action, args as unknown as Record<string, unknown>, GIT_VERBS.fields);
			if (stray !== undefined) return refused(args, stray);
			const readOnly = gitReadOnlyRefusal(args.action);
			if (readOnly !== undefined) return refused(args, readOnly);
			if (!(deps.gitAvailable ?? gitOnPath)()) return refused(args, GIT_NOT_INSTALLED);
			const cwd = effectiveCwdOf(ctx);
			// A directory with no repository answers before any process exists: a raw `fatal` on every read
			// taught a model in a non-git project to retry instead of reading the files it already has.
			if (!insideRepository(cwd)) return refused(args, GIT_NOT_A_REPOSITORY);
			const blocked = worktreeRefusal(args, sessionIdOf(ctx)) ?? (await amendDrift(run, args, cwd));
			if (blocked !== undefined) return refused(args, blocked);
			let argv: string[];
			let stagedAdd: string[] | undefined;
			let resolvedArgs = args;
			try {
				if (args.action === "push" && args.ref === undefined) {
					const { currentBranch } = await import("@gavin-hu/pi-bytefly/lib/host/git/read.ts");
					const branch = await currentBranch(run, cwd);
					if (branch === undefined || branch === "") {
						return refused(args, "`git push` needs a `ref` when HEAD is detached: pass the branch to push.");
					}
					resolvedArgs = { ...args, ref: branch };
				}
				argv = gitArgv(resolvedArgs);
				if (args.action === "commit" && (args.paths?.length ?? 0) > 0) {
					stagedAdd = gitArgv({ action: "add", paths: args.paths });
				}
			} catch (error) {
				return refused(args, messageOf(error));
			}
			const network = NETWORK_ACTIONS.has(args.action);
			startToolProgress(onUpdate);
			const options = {
				cwd,
				timeoutMs: network ? NETWORK_TIMEOUT_MS : TREE_TIMEOUT_MS,
				...(network ? { env: NO_TERMINAL_PROMPT } : {}),
				...(signal === undefined ? {} : { signal }),
			};
			if (stagedAdd !== undefined) {
				const added = await run(stagedAdd, options);
				if (added.code !== 0) return failed(args, stagedAdd, added);
			}
			const result = await run(argv, options);
			if (result.code !== 0) return failed(args, argv, result);
			const moved = await movedRef(run, resolvedArgs, cwd);
			const details: GitDetails = { action: args.action, argv, exitCode: result.code, ...moved };
			const output = result.stdout.trimEnd();
			if (output !== "") details.output = capGitOutput(output);
			const text = output === "" ? "(no output)" : capGitOutput(output);
			return {
				content: [{ type: "text" as const, text }],
				details,
				structuredContent: toGitStructured(details),
			};
		},

		renderCall(args, theme, context) {
			return renderGitCall(args as Partial<GitArgs>, theme, context);
		},

		renderResult(result, options, theme, context) {
			return renderGitResult(result, options, theme, context);
		},
	});
}

/** The verb a refusal names, kept inside the published enum for a caller the host schema did not parse. */
function actionOf(args: GitArgs): GitArgs["action"] {
	return GIT_ACTIONS.find((candidate) => candidate === args.action) ?? "status";
}

/** One refusal as the tool answers it: no command ran, and the sentence is the whole result. */
function refused(args: GitArgs, text: string) {
	const details: GitDetails = { action: actionOf(args), argv: [], exitCode: 1, error: text };
	return {
		content: [{ type: "text" as const, text }],
		details,
		structuredContent: toGitStructured(details),
		isError: true,
	};
}

/**
 * Why `switch` or branch creation may not run here, or nothing.
 *
 * Inside a managed worktree the branch is the task's identity: the lock, the status line and the exit
 * all read it, so a `switch` would leave a checkout whose recorded branch is not the one it holds. The
 * variable is the worktree extension's, and reading it is the half this tool does not move. Deleting
 * another branch leaves this checkout's branch where it is.
 */
function worktreeRefusal(args: GitArgs, sessionId?: string): string | undefined {
	const changesBranch = args.action === "switch" || (args.action === "branch" && args.delete !== true);
	if (!changesBranch) return undefined;
	const root = worktreeRoot(sessionId);
	if (root === undefined || root === "") return undefined;
	return `\`git\` ${args.action} is refused inside a managed worktree (${root}): that branch is the task's identity — \`worktree\` action \`exit\` first.`;
}

/**
 * Why an `amend` may not run, or nothing.
 *
 * An amend rewrites the commit `HEAD` points at, so it names the one it replaces and the tool reads
 * `HEAD` before writing: a tip that moved since the caller looked would rewrite a commit nobody read.
 * This is `land.ts`'s read-then-act, in the one verb small enough to need it here.
 */
async function amendDrift(run: RunGit, args: GitArgs, cwd: string): Promise<string | undefined> {
	if (args.action !== "commit" || args.amend !== true) return undefined;
	const expected = (args.expectedHead ?? "").trim();
	if (expected === "") {
		return "`git commit` with `amend` needs the `expectedHead` sha it read: an amend rewrites a commit, so it names the one it replaces.";
	}
	// A commit output or UI badge spells the sha abbreviated, so `expectedHead` may be any hex prefix
	// git resolves; a ref like `HEAD` would resolve to whatever the tip is now and defeat the check.
	if (!/^[0-9a-fA-F]{4,64}$/.test(expected)) {
		return `\`git commit\` with \`amend\` needs \`expectedHead\` to be the commit sha it read (hex, at least 4 characters), not \`${expected}\`.`;
	}
	// The read queries defer: a registration graph pays for what it evaluates, and this one is reached
	// only on the write path, so the module a reader loads once is not a module every entry loads.
	const { revParse, short } = await import("@gavin-hu/pi-bytefly/lib/host/git/read.ts");
	const at = await revParse(run, cwd, "HEAD");
	if (at === undefined) return "`git commit` with `amend` found no commit to rewrite.";
	const read = await revParse(run, cwd, expected);
	if (read === undefined) {
		return `\`git commit\` with \`amend\` cannot resolve \`expectedHead\` ${short(expected)}: read \`rev-parse\` for the tip and pass the sha you read.`;
	}
	if (at !== read) {
		return `HEAD is at ${short(at)}, not ${short(read)}: the commit moved since you read it, so the amend would rewrite one you never saw.`;
	}
	return undefined;
}

/** What a successful write may state about the ref it moved. */
async function movedRef(run: RunGit, args: GitArgs, cwd: string): Promise<Pick<GitDetails, "sha" | "branch">> {
	if (args.action === "commit" || args.action === "merge") {
		const { revParse } = await import("@gavin-hu/pi-bytefly/lib/host/git/read.ts");
		const at = await revParse(run, cwd, "HEAD");
		return at === undefined ? {} : { sha: at };
	}
	if ((args.action === "switch" || args.action === "branch") && args.ref !== undefined) return { branch: args.ref };
	if (args.action === "push" && args.ref !== undefined) {
		const { revParse } = await import("@gavin-hu/pi-bytefly/lib/host/git/read.ts");
		const branch = args.ref.replace(/^refs\/heads\//, "").replace(/^heads\//, "");
		const at = await revParse(run, cwd, `refs/remotes/${args.remote ?? "origin"}/${branch}`);
		return at === undefined ? { branch } : { branch, sha: at };
	}
	return {};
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
	if (token === "") {
		throw new Error(`\`git ${verb}\` needs a revision (a commit, tag, branch or remote ref).`);
	}
	if (token.startsWith("-")) {
		throw new Error(`\`git ${verb}\` needs a revision that does not start with "-".`);
	}
	return token;
}

/**
 * A remote name as git will take it, or a model-readable refusal.
 *
 * The schema's pattern is the first guard; this is the second, so a direct caller of
 * {@link gitArgv} cannot turn the field into an option or a refspec either. Omitting `remote` keeps
 * `origin` as the default.
 */
function remoteOf(value: string | undefined, verb: string): string {
	const remote = value ?? "origin";
	if (remote === "") {
		throw new Error(`\`git ${verb}\` needs a remote name; omit \`remote\` for \`origin\`.`);
	}
	if (!GIT_REMOTE_NAME.test(remote)) {
		throw new Error(
			`\`git ${verb}\` needs a remote name (letters, digits, \`.\`, \`_\`, \`-\`, or \`/\` segments; no leading \`-\`), not \`${remote}\`.`,
		);
	}
	return remote;
}

/** `--` and a pathspec, when the call names one. */
function pathOf(path: string | undefined): string[] {
	return path === undefined || path === "" ? [] : ["--", path];
}

/**
 * One explicit path a write is handed, as git will take it: trimmed, folded to a
 * repository-relative spelling, and refused when it names the whole tree, leaves it, or is a
 * pathspec pattern.
 *
 * A leading `./` is folded away, while `.` and `./` name the whole tree, `..` leaves the
 * repository, and the pathspec magic and wildcards (`:`, `*`, `?`, `[`) are refused so a path
 * cannot widen into a pattern. This keeps the tool's stated rule — every write names explicit
 * files — true of the argv rather than only of the sentence.
 */
function explicitPath(raw: string, verb: string): string {
	const trimmed = raw.trim();
	const segments = trimmed.split("/").filter((segment) => segment !== "" && segment !== ".");
	const normalized = segments.join("/");
	if (normalized === "" || segments.includes("..")) {
		throw new Error(
			`\`git ${verb}\` needs explicit paths inside the repository: \`${trimmed === "" ? "." : trimmed}\` would write the whole tree or leave it.`,
		);
	}
	if (normalized.startsWith(":") || /[*?[]/.test(normalized)) {
		throw new Error(`\`git ${verb}\` needs literal paths, not a pathspec pattern: \`${trimmed}\`.`);
	}
	return normalized;
}

/**
 * The paths a write is handed, as git will take them: explicit, after `--`, and never the tree.
 *
 * `.`, `./`, `..` and the empty string are refused rather than trimmed into something git would
 * read as "all of it", which is the `add -A` this tool does not have a spelling for.
 */
function pathList(args: GitArgs, verb: string): string[] {
	const raw = args.paths ?? [];
	if (raw.length === 0) throw new Error(`\`git ${verb}\` needs the \`paths\` it writes.`);
	return raw.map((path) => explicitPath(path, verb));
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
 *
 * The write arms are the same rule from the other side: the caller names a path, a branch, a message
 * or a sha, and the flags are this function's. There is no field that becomes `--force`, `-A`,
 * `--hard` or `--no-verify`, so the refusals the package states in prose are argv that cannot exist.
 */
/** What a caller already knows about the repository when it builds argv. */
export interface GitArgvContext {
	/** The current branch, used when `push` omits `ref`. */
	readonly branch?: string;
}

export function gitArgv(args: GitArgs, context: GitArgvContext = {}): string[] {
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
			return ["status", "--short", "--branch", "--untracked-files=all", ...pathOf(args.path)];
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
		case "add":
			return ["add", "--", ...pathList(args, "add")];
		case "commit": {
			const message = (args.message ?? "").trim();
			if (message === "") throw new Error("`git commit` needs a `message`.");
			const paths = (args.paths ?? []).map((path) => explicitPath(path, "commit"));
			const amend = args.amend === true ? ["--amend"] : [];
			return paths.length === 0
				? ["commit", ...amend, "-m", message]
				: ["commit", ...amend, "-m", message, "--", ...paths];
		}
		case "restore": {
			const paths = pathList(args, "restore");
			// Without a revision git restores the working tree from the index; `--staged` alone unstages,
			// and a revision names the tree the index or working tree is restored from.
			const source = args.ref === undefined ? [] : ["--source", revisionOf(args.ref, "", "restore")];
			return ["restore", ...(args.staged === true ? ["--staged"] : []), ...source, "--", ...paths];
		}
		case "merge": {
			if (args.abort === true) {
				if (args.ref !== undefined || args.noFf === true || (args.message ?? "").trim() !== "") {
					throw new Error("`git merge` with `abort` takes no `ref`, `message` or `noFf`.");
				}
				return ["merge", "--abort"];
			}
			const ref = revisionOf(args.ref, "", "merge");
			const message = (args.message ?? "").trim();
			return [
				"merge",
				...(args.noFf === true ? ["--no-ff"] : []),
				...(message === "" ? ["--no-edit"] : ["-m", message]),
				ref,
			];
		}
		case "switch":
			return ["switch", revisionOf(args.ref, "", "switch")];
		case "branch": {
			if (args.delete === true) {
				if (args.other !== undefined) {
					throw new Error(
						"`git branch` with `delete` takes no `other` start point: name the branch to delete in `ref`.",
					);
				}
				return ["branch", "-d", revisionOf(args.ref, "", "branch")];
			}
			const ref = revisionOf(args.ref, "", "branch");
			return ["branch", ref, ...(args.other === undefined ? [] : [revisionOf(args.other, "HEAD", "branch")])];
		}
		case "fetch": {
			const remote = remoteOf(args.remote, "fetch");
			return ["fetch", "--no-tags", remote, ...(args.ref === undefined ? [] : [revisionOf(args.ref, "", "fetch")])];
		}
		case "push": {
			const named = args.ref ?? context.branch;
			if (named === undefined || named === "") {
				throw new Error("`git push` needs a `ref` when HEAD is detached: pass the branch to push.");
			}
			const branch = revisionOf(named, "", "push");
			if (branch.includes(":")) {
				throw new Error("`git push` takes a branch name, not a refspec: pass the branch as `ref`.");
			}
			const remote = remoteOf(args.remote, "push");
			let lease: string[] = [];
			if (args.expectedRemote !== undefined) {
				const expected = args.expectedRemote.trim();
				if (!/^[0-9a-fA-F]{4,64}$/.test(expected)) {
					throw new Error(
						`\`git push\` needs \`expectedRemote\` to be the remote sha it read (hex, at least 4 characters), not \`${args.expectedRemote}\`.`,
					);
				}
				// The lease is the compare-and-swap: the remote ref may only be replaced by the caller that
				// read the sha it holds, so a "force" is never "whatever is there now".
				lease = [`--force-with-lease=${branch}:${expected}`];
			}
			return ["push", ...lease, remote, `${branch}:${branch}`];
		}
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

/** What a failed git call said, in the order a reader looks for it. */
function failureDetail(result: GitResult): string {
	return result.stderr.trim() || result.stdout.trimEnd() || `git exited with code ${result.code}`;
}

/** The next call a known failure owes, or nothing when the failure has no canned recovery. */
function failureHint(args: GitArgs, result: GitResult): string | undefined {
	const said = `${result.stderr}\n${result.stdout}`;
	if (args.action === "commit") {
		if (/nothing (added )?to commit|no changes added to commit/i.test(said)) {
			return "nothing staged: pass `paths` to stage and commit them, or run `add` first.";
		}
		return undefined;
	}
	if (args.action === "merge") {
		if (/CONFLICT|Automatic merge failed/i.test(said)) {
			return "resolve the conflicts, run `add` on the resolved paths, then `commit` without `paths`; or run `merge` with `abort: true`.";
		}
		return undefined;
	}
	if (args.action !== "push") return undefined;
	if (/stale info|stale-info|lease/i.test(said)) {
		return "`expectedRemote` must be the remote sha you read (`rev-parse origin/<branch>`), not local HEAD; fetch, read it again, and retry.";
	}
	if (/non-fast-forward|\(fetch first\)|fetch first/i.test(said)) {
		return "the remote has commits you do not: fetch and merge it, then push again with the new remote sha.";
	}
	return undefined;
}

/** A failed git call as the tool returns it: raw failure, known hint, capped output. */
function failed(args: GitArgs, argv: string[], result: GitResult) {
	const raw = failureDetail(result);
	const hint = failureHint(args, result);
	const error = capGitOutput(hint === undefined ? raw : `${raw}\n${hint}`);
	const output = result.stdout.trimEnd();
	const details: GitDetails = {
		action: actionOf(args),
		argv,
		exitCode: result.code,
		error,
		...(hint === undefined ? {} : { hint }),
	};
	if (output !== "") details.output = capGitOutput(output);
	return {
		content: [{ type: "text" as const, text: error }],
		details,
		structuredContent: toGitStructured(details),
		isError: true,
	};
}

/** The model-facing text for one git invocation, and whether it failed. */
export function formatGitResult(result: GitResult): GitOutput {
	const stdout = result.stdout.trimEnd();
	if (result.code !== 0) return { text: capGitOutput(failureDetail(result)), isError: true };
	return { text: stdout === "" ? "(no output)" : capGitOutput(stdout), isError: false };
}
