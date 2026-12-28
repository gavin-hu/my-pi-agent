/**
 * The `code` tool's parameters, action-field table and output schema.
 *
 * Every action is a read of the local CodeGraph index. The schema publishes one flat
 * object and `CODE_FIELDS` says which fields each action reads, so the stray-field guard
 * refuses a field that reaches an action which would ignore it.
 */

import { Type, type Static } from "typebox";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import { CODE_ACTIONS, type CodeAction } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";

/** A string field that cannot start with an option marker or carry control characters. */
const SAFE_TEXT_PATTERN = "^[^-\\u0000-\\u001f][^\\u0000-\\u001f]*$";

/** Longest query/symbol text accepted. */
export const MAX_CODE_TEXT = 1024;

/** Longest path-like field accepted. */
export const MAX_CODE_PATH = 1024;

/** Most files one `affected` call names. */
export const MAX_AFFECTED_FILES = 20;

/** Highest result/line limit accepted. */
export const MAX_CODE_LIMIT = 500;

/** Highest traversal depth accepted. */
export const MAX_CODE_DEPTH = 10;

/** Most source files `explore` may include. */
export const MAX_EXPLORE_FILES = 50;

export const CodeParams = Type.Object({
	action: StringEnum(CODE_ACTIONS, {
		description: "Which CodeGraph query to run.",
	}),
	query: Type.Optional(
		Type.String({
			pattern: SAFE_TEXT_PATTERN,
			maxLength: MAX_CODE_TEXT,
			description: "`explore`, `search`: the area or symbol words to look up; no leading `-`.",
		}),
	),
	symbol: Type.Optional(
		Type.String({
			pattern: SAFE_TEXT_PATTERN,
			maxLength: MAX_CODE_TEXT,
			description: "`node`, `callers`, `callees`, `impact`, `implementations`: the symbol name; no leading `-`.",
		}),
	),
	file: Type.Optional(
		Type.String({
			pattern: SAFE_TEXT_PATTERN,
			maxLength: MAX_CODE_PATH,
			description:
				"`node`: a file for line-numbered file mode (optionally with `symbol`); `callers`, `callees`, `impact`, `implementations`: narrow definitions by file path or suffix; no leading `-`.",
		}),
	),
	files: Type.Optional(
		Type.Array(Type.String({ pattern: SAFE_TEXT_PATTERN, maxLength: MAX_CODE_PATH }), {
			maxItems: MAX_AFFECTED_FILES,
			description: "`affected`: changed source files (paths); no leading `-`.",
		}),
	),
	kind: Type.Optional(
		Type.String({
			pattern: SAFE_TEXT_PATTERN,
			maxLength: 64,
			description: "`search`: filter by node kind (function, class, etc.); no leading `-`.",
		}),
	),
	limit: Type.Optional(
		Type.Integer({
			minimum: 1,
			maximum: MAX_CODE_LIMIT,
			description: "`search`, `callers`, `callees`: maximum results; `node` (file mode): maximum lines; 1-500.",
		}),
	),
	offset: Type.Optional(Type.Integer({ minimum: 1, description: "`node` (file mode): 1-based starting line." })),
	depth: Type.Optional(
		Type.Integer({
			minimum: 1,
			maximum: MAX_CODE_DEPTH,
			description: "`impact`, `implementations`, `affected`: traversal depth, 1-10.",
		}),
	),
	maxFiles: Type.Optional(
		Type.Integer({
			minimum: 1,
			maximum: MAX_EXPLORE_FILES,
			description: "`explore`: maximum number of files to include source from, 1-50.",
		}),
	),
	pattern: Type.Optional(
		Type.String({
			pattern: SAFE_TEXT_PATTERN,
			maxLength: MAX_CODE_PATH,
			description: "`files`: glob pattern to filter indexed files; no leading `-`.",
		}),
	),
	filter: Type.Optional(
		Type.String({
			pattern: SAFE_TEXT_PATTERN,
			maxLength: MAX_CODE_PATH,
			description: "`files`: directory filter; `affected`: glob for files that count as tests; no leading `-`.",
		}),
	),
});

export type CodeArgs = Static<typeof CodeParams>;

/** The fields each action reads; shared with the stray-field guard and the action-field test. */
export const CODE_FIELDS: Record<CodeAction, readonly string[]> = {
	explore: ["query", "maxFiles"],
	node: ["symbol", "file", "offset", "limit"],
	search: ["query", "kind", "limit"],
	files: ["filter", "pattern"],
	callers: ["symbol", "file", "limit"],
	callees: ["symbol", "file", "limit"],
	impact: ["symbol", "file", "depth"],
	implementations: ["symbol", "file", "depth"],
	affected: ["files", "depth", "filter"],
	cycles: [],
	status: [],
};

/** What the index manager reports about index maintenance for one query. */
export interface CodeMaintenance {
	/** Whether the manager built a missing index before the query. */
	indexed?: boolean;
	/** Whether the manager synced an existing index before the query. */
	synced?: boolean;
	/** A bounded warning when maintenance was skipped or a best-effort sync failed. */
	warning?: string;
}

/** The `code` tool's details; `structuredContent` mirrors this shape. */
export interface CodeDetails {
	action: CodeAction;
	argv: string[];
	exitCode: number;
	/** Capped raw output from codegraph (stdout on success; stdout on failure when present). */
	output?: string;
	/** Parsed JSON for the JSON-capable actions. */
	data?: unknown;
	/** Bounded stderr warnings from a successful call (for example truncation or staleness). */
	warning?: string;
	/** The refusal or codegraph's failure detail; present when the call failed. */
	error?: string;
	/** What internal index management did, when it ran or was skipped with a warning. */
	maintenance?: CodeMaintenance;
}

/** Structured result returned as `structuredContent`, mirroring `details`. */
export const CodeToolResult = Type.Object({
	action: StringEnum(CODE_ACTIONS),
	argv: Type.Array(Type.String()),
	exitCode: Type.Integer(),
	output: Type.Optional(Type.String()),
	data: Type.Optional(Type.Unknown()),
	warning: Type.Optional(Type.String()),
	error: Type.Optional(Type.String()),
	maintenance: Type.Optional(
		Type.Object({
			indexed: Type.Optional(Type.Boolean()),
			synced: Type.Optional(Type.Boolean()),
			warning: Type.Optional(Type.String()),
		}),
	),
});
