/**
 * The `code` tool: eleven read-only queries over the local CodeGraph index.
 *
 * The tool builds argv from typed fields, never a shell; refuses fields an action does
 * not read; manages the checkout-local index through the manager; and mirrors its
 * result into `structuredContent` for scripts. It is deferred and read-only: plan mode
 * admits it through the shared `none` effect class, and read-only delegated children
 * may query an existing index but never build or sync one.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { ENV_GIT_READ_ONLY } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { isPlanModeEnabled } from "@gavin-hu/pi-bytefly/lib/host/mode-state.ts";
import { routeRule } from "@gavin-hu/pi-bytefly/lib/host/routing.ts";
import { strayField } from "@gavin-hu/pi-bytefly/lib/host/stray-fields.ts";
import { CODE_ACTIONS, CODE_TOOL, type CodeAction } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { mirrorOf } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import { startToolProgress } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { loadConfig, type CodeConfig } from "./config.ts";
import { createCodeManager, type CodeManager } from "./manage.ts";
import { renderCodeCall, renderCodeResult } from "./render.ts";
import { codegraphOnPath, createCodeRunner, type CodeResult, type RunCode } from "./runner.ts";
import {
	CODE_FIELDS,
	MAX_AFFECTED_FILES,
	MAX_CODE_DEPTH,
	MAX_CODE_LIMIT,
	MAX_EXPLORE_FILES,
	CodeParams,
	CodeToolResult,
	type CodeArgs,
	type CodeDetails,
	type CodeMaintenance,
} from "./schema.ts";
import { inspectWorkspace } from "./workspace.ts";

/** The sentence every query receives when no runnable codegraph is on PATH. */
export const CODEGRAPH_NOT_INSTALLED =
	"codegraph is not installed or not on PATH — install the CodeGraph CLI, then restart Pi before using the code tool.";

/** Local read queries should answer quickly; cap one so a stuck process cannot hang a turn. */
const QUERY_TIMEOUT_MS = 60_000;

/** Combined stdout/stderr limit for a read query. */
const QUERY_MAX_BUFFER = 1_000_000;

/** Longest model-facing output kept before it is cut; structured `data` stays complete. */
export const MAX_CODE_OUTPUT = 20_000;

/** Actions whose stdout is JSON and goes into `data`. */
const JSON_ACTIONS: ReadonlySet<CodeAction> = new Set([
	"status",
	"search",
	"files",
	"callers",
	"callees",
	"impact",
	"implementations",
	"affected",
	"cycles",
]);

export interface CodeToolDeps {
	/** Test seam: replace the real codegraph process. */
	run?: RunCode;
	/** Test seam: whether codegraph is on PATH. */
	codegraphAvailable?: () => boolean;
	/** Test seam: replace the `bytefly.json` code section loader. */
	config?: (cwd: string) => CodeConfig;
	/** Test seam: clock for the manager's sync interval. */
	now?: () => number;
}

function isCodeAction(value: unknown): value is CodeAction {
	return typeof value === "string" && (CODE_ACTIONS as readonly string[]).includes(value);
}

/** The action a refusal names, kept inside the published enum for an unparsed caller. */
function actionOf(args: Partial<CodeArgs>): CodeAction {
	return isCodeAction(args.action) ? args.action : "status";
}

function cleanText(value: unknown, action: CodeAction, field: string, required: boolean): string | undefined {
	if (value === undefined) {
		if (required) throw new Error(`\`code ${action}\` needs a \`${field}\`.`);
		return undefined;
	}
	if (typeof value !== "string") throw new Error(`\`code ${action}\` \`${field}\` must be a string.`);
	const trimmed = value.trim();
	if (trimmed === "") {
		if (required) throw new Error(`\`code ${action}\` needs a \`${field}\`.`);
		return undefined;
	}
	if (trimmed.startsWith("-")) {
		throw new Error(`\`code ${action}\` \`${field}\` cannot start with "-".`);
	}
	if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
		throw new Error(`\`code ${action}\` \`${field}\` cannot contain control characters.`);
	}
	return trimmed;
}

function intOf(value: unknown, action: CodeAction, field: string, min: number, max: number): number | undefined {
	if (value === undefined) return undefined;
	if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
		throw new Error(`\`code ${action}\` \`${field}\` must be an integer from ${min} to ${max}.`);
	}
	return value;
}

function cleanFiles(value: unknown, action: CodeAction): string[] | undefined {
	if (value === undefined) return undefined;
	if (!Array.isArray(value)) throw new Error(`\`code ${action}\` \`files\` must be an array of paths.`);
	if (value.length > MAX_AFFECTED_FILES) {
		throw new Error(`\`code ${action}\` takes at most ${MAX_AFFECTED_FILES} \`files\`.`);
	}
	const files: string[] = [];
	for (const entry of value) {
		const file = cleanText(entry, action, "files", true);
		if (file !== undefined) files.push(file);
	}
	return files;
}

/** Validate and normalize one call's fields; throws a model-readable Error on a refusal. */
function normalizeArgs(args: CodeArgs): CodeArgs {
	if (!isCodeAction(args.action)) {
		throw new Error(`action must be one of: ${CODE_ACTIONS.join(", ")}.`);
	}
	const action = args.action;
	const query = cleanText(args.query, action, "query", action === "explore" || action === "search");
	const symbol = cleanText(
		args.symbol,
		action,
		"symbol",
		["callers", "callees", "impact", "implementations"].includes(action),
	);
	const file = cleanText(args.file, action, "file", false);
	const files = cleanFiles(args.files, action);
	const kind = cleanText(args.kind, action, "kind", false);
	const pattern = cleanText(args.pattern, action, "pattern", false);
	const filter = cleanText(args.filter, action, "filter", false);
	const limit = intOf(args.limit, action, "limit", 1, MAX_CODE_LIMIT);
	const offset = intOf(args.offset, action, "offset", 1, Number.MAX_SAFE_INTEGER);
	const depth = intOf(args.depth, action, "depth", 1, MAX_CODE_DEPTH);
	const maxFiles = intOf(args.maxFiles, action, "maxFiles", 1, MAX_EXPLORE_FILES);

	if (action === "node" && symbol === undefined && file === undefined) {
		throw new Error("`code node` needs a `symbol` or a `file`.");
	}
	if (action === "node" && file === undefined && (offset !== undefined || limit !== undefined)) {
		throw new Error("`code node` `offset` and `limit` apply to file mode (`file`).");
	}
	if (action === "affected" && (files === undefined || files.length === 0)) {
		throw new Error("`code affected` needs the changed source `files`.");
	}

	const normalized: CodeArgs = { action };
	if (query !== undefined) normalized.query = query;
	if (symbol !== undefined) normalized.symbol = symbol;
	if (file !== undefined) normalized.file = file;
	if (files !== undefined) normalized.files = files;
	if (kind !== undefined) normalized.kind = kind;
	if (limit !== undefined) normalized.limit = limit;
	if (offset !== undefined) normalized.offset = offset;
	if (depth !== undefined) normalized.depth = depth;
	if (maxFiles !== undefined) normalized.maxFiles = maxFiles;
	if (pattern !== undefined) normalized.pattern = pattern;
	if (filter !== undefined) normalized.filter = filter;
	return normalized;
}

/** Validate a call's fields without building argv. */
export function validateCodeArgs(args: CodeArgs): void {
	normalizeArgs(args);
}

/**
 * The exact `codegraph` argv for one tool call.
 *
 * Every token is built here from a typed field. The effective root is passed explicitly:
 * `--path` for commands that take it, and the positional path for `status`/`cycles`.
 */
export function codeArgv(args: CodeArgs, root: string): string[] {
	const a = normalizeArgs(args);
	switch (a.action) {
		case "explore":
			return [
				"explore",
				a.query ?? "",
				"--path",
				root,
				...(a.maxFiles === undefined ? [] : ["--max-files", String(a.maxFiles)]),
			];
		case "node": {
			const argv = ["node"];
			if (a.symbol !== undefined) argv.push(a.symbol);
			argv.push("--path", root);
			if (a.file !== undefined) argv.push("--file", a.file);
			if (a.offset !== undefined) argv.push("--offset", String(a.offset));
			if (a.limit !== undefined) argv.push("--limit", String(a.limit));
			return argv;
		}
		case "search":
			return [
				"query",
				a.query ?? "",
				"--path",
				root,
				"--json",
				...(a.kind === undefined ? [] : ["--kind", a.kind]),
				...(a.limit === undefined ? [] : ["--limit", String(a.limit)]),
			];
		case "files":
			return [
				"files",
				"--path",
				root,
				"--json",
				...(a.filter === undefined ? [] : ["--filter", a.filter]),
				...(a.pattern === undefined ? [] : ["--pattern", a.pattern]),
			];
		case "callers":
		case "callees":
			return [
				a.action,
				a.symbol ?? "",
				"--path",
				root,
				"--json",
				...(a.file === undefined ? [] : ["--file", a.file]),
				...(a.limit === undefined ? [] : ["--limit", String(a.limit)]),
			];
		case "impact":
			return [
				"impact",
				a.symbol ?? "",
				"--path",
				root,
				"--json",
				...(a.file === undefined ? [] : ["--file", a.file]),
				...(a.depth === undefined ? [] : ["--depth", String(a.depth)]),
			];
		case "implementations":
			return [
				"implementations",
				a.symbol ?? "",
				"--path",
				root,
				"--json",
				...(a.file === undefined ? [] : ["--file", a.file]),
				...(a.depth === undefined ? [] : ["--depth", String(a.depth)]),
			];
		case "affected":
			return [
				"affected",
				"--path",
				root,
				"--json",
				...(a.depth === undefined ? [] : ["--depth", String(a.depth)]),
				...(a.filter === undefined ? [] : ["--filter", a.filter]),
				...(a.files === undefined || a.files.length === 0 ? [] : ["--", ...a.files]),
			];
		case "cycles":
			return ["cycles", "--json", root];
		case "status":
			return ["status", "--json", root];
	}
}

/** Cap model-facing output, marking where it was cut. */
function capOutput(text: string): string {
	return text.length > MAX_CODE_OUTPUT ? `${text.slice(0, MAX_CODE_OUTPUT)}\n… output truncated` : text;
}

function failureDetail(result: CodeResult): string {
	return result.stderr.trim() || result.stdout.trim() || `codegraph exited with code ${result.code}`;
}

function warningOf(result: CodeResult): string | undefined {
	const warning = result.stderr.trim();
	return warning === "" ? undefined : capOutput(warning);
}

function detailsOf(
	action: CodeAction,
	argv: string[],
	result: CodeResult,
	maintenance: CodeMaintenance | undefined,
): CodeDetails {
	const stdout = result.stdout.trimEnd();
	let parsedData: unknown;
	let jsonParsed = false;
	if (JSON_ACTIONS.has(action) && stdout.trim() !== "") {
		try {
			parsedData = JSON.parse(stdout) as unknown;
			jsonParsed = true;
		} catch {
			jsonParsed = false;
		}
	}
	const details: CodeDetails = { action, argv, exitCode: result.code };
	if (maintenance !== undefined) details.maintenance = maintenance;
	const cyclesData = action === "cycles" && result.code === 1 && jsonParsed;
	if (result.code === 0 || cyclesData) {
		if (stdout !== "") details.output = capOutput(stdout);
		if (jsonParsed) details.data = parsedData;
		const warning = warningOf(result);
		if (warning !== undefined) details.warning = warning;
		return details;
	}
	if (stdout !== "") details.output = capOutput(stdout);
	if (jsonParsed) details.data = parsedData;
	details.error = capOutput(failureDetail(result));
	return details;
}

function modelText(details: CodeDetails): string {
	const parts: string[] = [];
	if (details.maintenance?.warning !== undefined && details.maintenance.warning !== "") {
		parts.push(details.maintenance.warning);
	}
	if (details.warning !== undefined && details.warning !== "") {
		parts.push(details.warning);
	}
	if (details.error !== undefined) {
		parts.push(details.error);
		return parts.join("\n\n");
	}
	parts.push(details.output !== undefined && details.output !== "" ? details.output : "(no output)");
	return parts.join("\n\n");
}

/** One refusal or failure result: the action stays in the schema and the reason is mirrored. */
function refused(
	args: Partial<CodeArgs>,
	text: string,
	maintenance?: CodeMaintenance,
	argv: string[] = [],
	exitCode = 1,
): {
	content: { type: "text"; text: string }[];
	details: CodeDetails;
	structuredContent: Record<string, import("@earendil-works/pi-ai").JsonValue>;
	isError: true;
} {
	const details: CodeDetails = {
		action: actionOf(args),
		argv,
		exitCode,
		error: text,
		...(maintenance === undefined ? {} : { maintenance }),
	};
	return {
		content: [{ type: "text", text }],
		details,
		structuredContent: mirrorOf(details),
		isError: true,
	};
}

function planModeAt(ctx: ExtensionContext): boolean {
	const session = ctx.sessionManager as { getBranch?: () => unknown } | undefined;
	if (session === undefined || typeof session.getBranch !== "function") return false;
	try {
		const branch = session.getBranch();
		return Array.isArray(branch) && isPlanModeEnabled(branch as readonly unknown[]);
	} catch {
		return false;
	}
}

const CODE_DESCRIPTION =
	"Code intelligence without a shell: query the local CodeGraph index for symbols, source, call paths, " +
	"impact and affected tests. Actions: explore, node, search, files, callers, callees, impact, " +
	"implementations, affected, cycles, status. Read-only; the extension manages a checkout-local " +
	"CodeGraph index through the bytefly.json code section.";

const CODE_SNIPPET = "Query the local CodeGraph index for symbols, call paths, impact and affected tests.";

const CODE_GUIDELINES = [
	routeRule(CODE_TOOL),
	"Use `code` for structural questions (symbols, source, call paths, impact, affected tests, cycles); use `read`/`grep`/`find` for exact text and files the index lacks, and `git`/`worktree` for history and checkout.",
	"Index maintenance is internal: `code.autoIndex` gates a missing index (`ask` by default), existing indexes sync before queries when stale, and `status` reports mismatch and staleness without changing the index.",
	"The CodeGraph index is checkout-local: in a linked worktree the tool uses only that worktree's index, never the main checkout's.",
];

/**
 * Register the deferred read-only `code` tool and return the session's index manager
 * so the entrypoint can mark roots dirty and reset on session boundaries.
 */
export function registerCodeTool(pi: ExtensionAPI, deps: CodeToolDeps = {}): CodeManager {
	const run = deps.run ?? createCodeRunner(pi);
	const manager = createCodeManager({ run, ...(deps.now === undefined ? {} : { now: deps.now }) });
	pi.registerTool({
		name: CODE_TOOL,
		label: "Code graph",
		description: CODE_DESCRIPTION,
		promptSnippet: CODE_SNIPPET,
		promptGuidelines: CODE_GUIDELINES,
		parameters: CodeParams,
		outputSchema: CodeToolResult,
		exposure: "deferred",
		annotations: { readOnlyHint: true, openWorldHint: false },

		async execute(_toolCallId, params, signal, onUpdate, ctx) {
			const args = (params ?? {}) as CodeArgs;
			if (!isCodeAction(args.action)) {
				return refused(args, `action must be one of: ${CODE_ACTIONS.join(", ")}.`);
			}
			const stray = strayField(args.action, args as unknown as Record<string, unknown>, CODE_FIELDS);
			if (stray !== undefined) return refused(args, stray);
			try {
				validateCodeArgs(args);
			} catch (error) {
				return refused(args, messageOf(error));
			}
			if (!(deps.codegraphAvailable ?? codegraphOnPath)()) {
				return refused(args, CODEGRAPH_NOT_INSTALLED);
			}
			const config = (deps.config ?? loadConfig)(ctx.cwd);
			const planMode = planModeAt(ctx);
			const readOnly = process.env[ENV_GIT_READ_ONLY] === "1";
			startToolProgress(onUpdate);

			let root: string;
			let maintenance: CodeMaintenance | undefined;
			if (args.action === "status") {
				root = inspectWorkspace(ctx.cwd).queryRoot;
			} else {
				const prepared = await manager.prepare({
					cwd: ctx.cwd,
					action: args.action,
					config,
					planMode,
					readOnly,
					hasUI: ctx.hasUI === true,
					...(ctx.ui !== undefined && typeof ctx.ui.confirm === "function"
						? { confirm: (title: string, body: string) => ctx.ui.confirm(title, body) }
						: {}),
					...(signal === undefined ? {} : { signal }),
				});
				if (!prepared.ok) return refused(args, prepared.error, prepared.maintenance);
				root = prepared.root;
				maintenance = prepared.maintenance;
			}

			let argv: string[];
			try {
				argv = codeArgv(args, root);
			} catch (error) {
				return refused(args, messageOf(error), maintenance);
			}
			let result: CodeResult;
			try {
				result = await run(argv, {
					cwd: root,
					timeoutMs: QUERY_TIMEOUT_MS,
					maxBuffer: QUERY_MAX_BUFFER,
					...(signal === undefined ? {} : { signal }),
				});
			} catch (error) {
				return refused(args, messageOf(error), maintenance, argv, 1);
			}
			const details = detailsOf(args.action, argv, result, maintenance);
			const text = modelText(details);
			return {
				content: [{ type: "text" as const, text }],
				details,
				structuredContent: mirrorOf(details),
				...(details.error === undefined ? {} : { isError: true as const }),
			};
		},

		renderCall(args, theme, context) {
			return renderCodeCall(args as Partial<CodeArgs>, theme, context);
		},

		renderResult(result, options, theme, context) {
			return renderCodeResult(result, options, theme, context);
		},
	});
	return manager;
}
