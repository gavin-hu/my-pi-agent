/**
 * Which tool owns a job the shell can also do, in one table.
 *
 * Three facts are read from here and nowhere else, so a tool's preference and the sentence a refusal
 * prints cannot drift apart:
 *
 * - **The rule** a tool's prompt carries. A direct tool's own `promptGuidelines` renders it while the
 *   tool is active; a deferred or codemode tool's guideline is invisible until `tool_search` loads it,
 *   so the tool-guide extension injects the same sentence into the system prompt's rules until the
 *   tool is active (`routeRules`).
 * - **The route** a shell command takes: `git diff` is the `git` tool's `diff` action, `git worktree`
 *   is the `worktree` tool's job, and `codegraph explore` is the `code` tool's `explore` action
 *   (`routeOf`). A call the tool does not own — `git branch` lists while the tool's `branch` creates or
 *   deletes, and `stash` and the rest have no action — has no route and is left to bash. Only rows
 *   with a `program` resolve here (`git` and `codegraph`); the other rows carry a prompt rule only.
 * - **The reminder** appended once per session to a bash result whose command took a route
 *   (`routeNudge`, `routeReminder`). It is advisory and never blocks: the tool lacks verbs a real
 *   workflow needs, so a wall would be the thing people turn off. `routeOf` reads every routed
 *   program, so a `git`, `git worktree` or `codegraph` call can be reminded this way; the rule-only
 *   rows never nudge, and a tool the session cannot reach gets no reminder.
 *
 * The table names tools, and the session filters them (`pi.getAllTools()`): a rule for a tool this
 * session does not offer contributes nothing, which is the property the hand-kept roster never had
 * (`#1611`). Nothing here parses shell text: `routeOf` reads a program name and its words, and the
 * tool-guide extension's own shell walker hands them in.
 *
 * Value-only: constants and pure functions, no Pi and no I/O.
 */

import {
	CODE_TOOL,
	GIT_TOOL,
	JOB_TOOL,
	OPEN_PATH_TOOL,
	PROJECT_TOOL,
	READ_DOC_TOOL,
	TOOL_SEARCH_TOOL,
	WEB_FETCH_TOOL,
	WEB_SEARCH_TOOL,
	WORKTREE_TOOL,
} from "./tool-names.ts";
import { GIT_ACTIONS } from "./policy/verbs.ts";

/** One domain a tool owns, and the shell command whose invocation of it is the tool's. */
interface Route {
	/** The tool that owns the domain. */
	tool: string;
	/** The shell program whose subcommands this route reads, when a shell command can reach it. */
	program?: string;
	/** For a program route: a subcommand the whole route owns (e.g. `git worktree`). */
	subcommand?: string;
	/** For a program route: shell subcommand -> the tool action that answers it, one-to-one. */
	verbs?: Readonly<Record<string, string>>;
	/** The one-line rule the prompt carries, naming the tool and the entry it replaces. */
	rule: string;
}

/** The `git` actions a shell command cannot be routed to one-to-one, with the reason each is left out. */
export const GIT_SHELL_EXCEPTIONS: Readonly<Record<string, string>> = {
	branch:
		"the tool's `branch` creates or deletes one branch; shell `git branch` also lists and takes flags — no one-to-one action",
};

/**
 * The git subcommands the `git` tool owns one-to-one, each mapped to the action that answers it.
 *
 * Derived from the tool's one verb list, minus the stated exception: a new verb cannot be added to
 * the tool and forgotten by the route.
 */
export const GIT_SHELL_VERBS: Readonly<Record<string, string>> = Object.fromEntries(
	GIT_ACTIONS.filter((action) => !(action in GIT_SHELL_EXCEPTIONS)).map((action) => [action, action]),
);

/**
 * The `codegraph` subcommands the `code` tool owns, each mapped to the action that answers it.
 *
 * `query` becomes `search` because the tool's action is named for what a reader asks; every other
 * owned command spells its action. Lifecycle and daemon commands (`init`, `sync`, `index`, `unlock`)
 * and the task-context command are not owned, so they stay in bash.
 */
export const CODEGRAPH_SHELL_VERBS: Readonly<Record<string, string>> = {
	query: "search",
	explore: "explore",
	node: "node",
	files: "files",
	callers: "callers",
	callees: "callees",
	impact: "impact",
	implementations: "implementations",
	affected: "affected",
	cycles: "cycles",
	status: "status",
};

/**
 * Every tool-owned domain, in the order a reader meets them.
 *
 * `worktree` precedes `git` because both are reached by the `git` program and the more specific
 * subcommand answers first. A row without `program` carries a rule only: no shell command form is its
 * subject, so nothing resolves it and no nudge fires for it.
 */
export const ROUTES: readonly Route[] = [
	{
		tool: WORKTREE_TOOL,
		program: "git",
		subcommand: "worktree",
		rule: "Use the `worktree` tool for the session's worktrees instead of `git worktree` in `bash`.",
	},
	{
		tool: GIT_TOOL,
		program: "git",
		verbs: GIT_SHELL_VERBS,
		rule:
			"Use the `git` tool for git status, diff, log, show and its other actions instead of `bash`; " +
			"use `bash` only for subcommands it does not own.",
	},
	{
		tool: CODE_TOOL,
		program: "codegraph",
		verbs: CODEGRAPH_SHELL_VERBS,
		rule:
			"Use the `code` tool for CodeGraph queries (explore, node, search, impact, affected and its other " +
			"actions) instead of `bash`; use `bash` only for commands it does not own.",
	},
	{
		tool: JOB_TOOL,
		rule:
			"Use `job start` for long-running or background commands (builds, test suites, servers) instead of " +
			"backgrounding them in `bash`, so the turn is not blocked.",
	},
	{
		tool: READ_DOC_TOOL,
		rule: "Use `read_doc` for PDF, DOCX, and XLSX instead of `read` or a shell extractor.",
	},
	{
		tool: WEB_FETCH_TOOL,
		rule: "Use `web_fetch` to read a URL's page text instead of a shell downloader, not just a search snippet.",
	},
	{
		tool: WEB_SEARCH_TOOL,
		rule: "Use `web_search` to find current information and pages instead of a shell command.",
	},
	{
		tool: OPEN_PATH_TOOL,
		rule:
			"Use `open_path` when the user asks to open or reveal a file or directory in a native application, " +
			"not a shell launcher.",
	},
];

/**
 * Base tools that carry a rule of their own but take no row here, with the reason stated.
 *
 * A facet's exemptions arrive as its policy contribution (`PolicyContribution.routeExempt`), so base
 * keeps no facet tool name here.
 */
export const ROUTE_EXEMPT: Readonly<Record<string, string>> = {
	[PROJECT_TOOL]:
		"the readiness context names it only when a fact is missing; no shell command or built-in tool does its job, so no rule is injected every turn.",
};

/** One routed shell command: the route that owns it, the shell words it named, and the action. */
export interface RouteMatch {
	route: Route;
	/** The shell subcommand, or the route's `subcommand` for a whole-subcommand row. */
	verb: string;
	/** The tool action that answers it, when the route maps it one-to-one. */
	action?: string;
}

/** Git's global options that take the next word as their value, so a subcommand can sit after them. */
const GIT_VALUE_FLAGS: ReadonlySet<string> = new Set([
	"-C",
	"--git-dir",
	"--work-tree",
	"-c",
	"--config-env",
	"--namespace",
	"--exec-path",
]);

/** The options that spell their value inline (`-Cdir`, `--git-dir=…`), which skip no next word. */
const GIT_INLINE_FLAGS: readonly string[] = [
	"-C",
	"-c",
	"--git-dir=",
	"--work-tree=",
	"--config-env=",
	"--namespace=",
	"--exec-path=",
];

/** The first non-option word in a word list, after any leading options it can follow. */
function firstSubcommand(args: readonly string[]): string | undefined {
	for (const word of args) {
		if (word === "--" || word.startsWith("-")) continue;
		return word;
	}
	return undefined;
}

/**
 * The git subcommand in a word list, after the global options it can follow.
 *
 * `git -C dir diff --stat` names `diff`; `git --no-pager log` names `log`; `git --version` names
 * nothing. The walk stops at the first word that is not an option, the same rule the worktree guard
 * reads so `git log -C` (copy detection) is never mistaken for a global `-C`.
 */
function gitSubcommand(args: readonly string[]): string | undefined {
	for (let index = 0; index < args.length; index += 1) {
		const word = args[index] ?? "";
		if (word === "--") continue;
		if (GIT_VALUE_FLAGS.has(word)) {
			index += 1;
			continue;
		}
		if (
			GIT_INLINE_FLAGS.some((flag) =>
				flag.endsWith("=") ? word.startsWith(flag) : word.startsWith(flag) && word.length > flag.length,
			)
		) {
			continue;
		}
		if (word.startsWith("-")) continue;
		return word;
	}
	return undefined;
}

/**
 * The route a shell program invocation takes, or `undefined` when bash is the right tool for it.
 * Only programs a row names are read: rows without a `program` are rule-only and never resolve a
 * shell command.
 */
export function routeOf(program: string, args: readonly string[]): RouteMatch | undefined {
	const subcommand =
		program === "git" ? gitSubcommand(args) : program === "codegraph" ? firstSubcommand(args) : undefined;
	if (subcommand === undefined) return undefined;
	for (const route of ROUTES) {
		if (route.program !== program) continue;
		if (route.subcommand !== undefined) {
			if (route.subcommand === subcommand) return { route, verb: subcommand };
			continue;
		}
		if (route.verbs === undefined || !Object.prototype.hasOwnProperty.call(route.verbs, subcommand)) continue;
		const action = route.verbs[subcommand];
		if (action !== undefined) return { route, verb: subcommand, action };
	}
	return undefined;
}

/** The one sentence a route's owning tool carries in its prompt. */
export function routeRule(tool: string): string {
	const route = ROUTES.find((row) => row.tool === tool);
	if (route === undefined) throw new Error(`No route row for tool "${tool}": its prompt has no rule to carry.`);
	return route.rule;
}

/** What the route composer reads from the session: every offered tool, the active set, and the loader. */
export interface RouteToolsInfo {
	all: readonly { name: string; exposure?: string }[];
	active: readonly string[];
	hidden?: readonly string[];
	/** Whether `tool_search` is offered, so a deferred tool's rule can say how to load it. */
	toolSearch: boolean;
}

/**
 * The rules the system prompt is missing right now.
 *
 * A direct tool's guideline is rendered by the host while the tool is active, so it is not repeated
 * here — and a direct tool a mode temporarily deactivated gets no rule either, because the mode's own
 * refusal is the answer, not a prompt telling the model to use a tool the mode hides. Only a deferred
 * or codemode tool whose guideline the host cannot render yet contributes, and only when the session
 * actually offers it; an inactive tool with `tool_search` offered says how to load it first.
 */
export function routeRules(info: RouteToolsInfo): string[] {
	const offered = new Map(info.all.map((tool) => [tool.name, tool]));
	const active = new Set(info.active);
	const hidden = new Set(info.hidden ?? []);
	const rendered = new Set<string>();
	const rules: string[] = [];
	for (const route of ROUTES) {
		const tool = offered.get(route.tool);
		if (tool === undefined) continue;
		if (tool.exposure !== "deferred" && tool.exposure !== "codemode") continue;
		if (active.has(route.tool) && !hidden.has(route.tool)) continue;
		if (rendered.has(route.tool)) continue;
		rendered.add(route.tool);
		const load = !active.has(route.tool) && info.toolSearch ? toolSearchHint() : "";
		rules.push(`${route.rule}${load}`);
	}
	return rules;
}

/** The sentence an inactive tool's rule and reminder carry when `tool_search` can load it. */
function toolSearchHint(): string {
	return ` Load it with \`${TOOL_SEARCH_TOOL}\` first.`;
}

/** How the session reaches one route tool: active, loadable through `tool_search`, or absent. */
function routeReachOf(info: RouteToolsInfo, toolName: string): "active" | "loadable" | "absent" {
	const tool = info.all.find((entry) => entry.name === toolName);
	if (tool === undefined || tool.exposure === "hidden") return "absent";
	if (info.active.includes(toolName)) return "active";
	if ((tool.exposure === "deferred" || tool.exposure === "codemode") && info.toolSearch) return "loadable";
	return "absent";
}

/**
 * The reminder appended to a bash result whose command a tool owns, when this session can reach the
 * tool: an absent or deactivated direct tool gets nothing, and a loadable deferred tool carries the
 * same `tool_search` hint as its prompt rule.
 */
export function routeReminder(match: RouteMatch, info: RouteToolsInfo): string | undefined {
	const reach = routeReachOf(info, match.route.tool);
	if (reach === "absent") return undefined;
	const nudge = routeNudge(match);
	return reach === "loadable" ? `${nudge}${toolSearchHint()}` : nudge;
}

/** The reminder sentence for a bash result whose command a tool owns. */
export function routeNudge(match: RouteMatch): string {
	const tool = match.route.tool;
	if (match.action !== undefined) {
		return `Use the \`${tool}\` tool's \`${match.action}\` action for \`${match.route.program} ${match.verb}\` instead of \`bash\`.`;
	}
	return `Use the \`${tool}\` tool instead of \`${match.route.program} ${match.verb}\` in \`bash\`.`;
}
