/**
 * Parameter schema and validation for the `watch` tool.
 *
 * Validation is pure and runs before any side effect, so a programmatic caller
 * such as `codemode`, which bypasses the TypeBox schema, cannot start a watcher
 * with missing arguments or an invalid regular expression. Failures throw a
 * model-readable `Error`.
 */

import { Type, type Static } from "typebox";
import { optionalString } from "@gavin-hu/pi-bytefly/lib/base/value.ts";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import { assertSafePattern } from "./pattern.ts";
import { readPattern } from "./format.ts";
import { WATCH_ACTIONS, type WatchAction } from "./types.ts";
import { overLimit } from "@gavin-hu/pi-bytefly/lib/base/copy.ts";

/** Longest accepted label. */
export const MAX_LABEL = 120;
/** Longest accepted watcher id. Ids are counters — `w1` — and a token this long is generous. */
export const MAX_ID = 64;
/** Longest accepted pattern or exclude expression. */
export const MAX_PATTERN = 2000;
/** Longest accepted path or command string. */
export const MAX_SOURCE = 4000;
/** Most exclude patterns accepted. */
export const MAX_EXCLUDE = 64;
/** Bounds for `matches`/`logs` line counts. */
export const MIN_LINES = 1;
export const MAX_LINES = 2000;

export const WatchParams = Type.Object({
	action: StringEnum(WATCH_ACTIONS, {
		description: "`add` starts a watcher; `list` and `clear` act on all, the rest by `id`.",
	}),
	id: Type.Optional(
		Type.String({
			maxLength: MAX_ID,
			description: "`status`/`matches`/`logs`/`stop`: required. Watcher id, e.g. `w1`.",
		}),
	),
	path: Type.Optional(
		Type.String({ maxLength: MAX_SOURCE, description: "`add`: file to tail — exactly one of `path` or `command`." }),
	),
	command: Type.Optional(
		Type.String({
			maxLength: MAX_SOURCE,
			description: "`add`: shell command whose output to tail — exactly one of `command` or `path`.",
		}),
	),
	cwd: Type.Optional(
		Type.String({
			maxLength: MAX_SOURCE,
			description: "Working directory for a command source; defaults to the session cwd.",
		}),
	),
	pattern: Type.Optional(
		Type.String({
			maxLength: MAX_PATTERN,
			description: "`add`: required. A line is a match when this regex matches it.",
		}),
	),
	exclude: Type.Optional(
		Type.Array(Type.String({ maxLength: MAX_PATTERN }), {
			maxItems: MAX_EXCLUDE,
			description: "Regular expressions that suppress a match (`add`).",
		}),
	),
	caseSensitive: Type.Optional(
		Type.Boolean({ description: "Match case-sensitively; default false (case-insensitive)." }),
	),
	label: Type.Optional(Type.String({ maxLength: MAX_LABEL, description: "Short display label (`add`)." })),
	wake: Type.Optional(
		Type.Boolean({ description: "Wake the agent with one triggered turn when this watcher matches (`add`)." }),
	),
	fromStart: Type.Optional(
		Type.Boolean({ description: "Scan a file's existing content before following new lines (`add`); default false." }),
	),
	lines: Type.Optional(
		Type.Integer({ minimum: MIN_LINES, maximum: MAX_LINES, description: "Lines to return (`matches`/`logs`)." }),
	),
	all: Type.Optional(Type.Boolean({ description: "With `clear`, also stop and remove running watchers." })),
});

export type WatchArgs = Static<typeof WatchParams>;

/**
 * A validated call: the action plus exactly the fields that action uses.
 *
 * A discriminated union so callers narrow on `action` and never need a
 * non-null assertion for the required fields of a branch.
 */
export type WatchCall =
	| {
			action: "add";
			path?: string;
			command?: string;
			cwd?: string;
			pattern: string;
			exclude?: string[];
			caseSensitive?: boolean;
			label?: string;
			wake?: boolean;
			fromStart?: boolean;
	  }
	| { action: "list" }
	| { action: "status"; id: string }
	| { action: "matches"; id: string; lines?: number }
	| { action: "logs"; id: string; lines?: number }
	| { action: "stop"; id: string }
	| { action: "clear"; id?: string; all?: boolean };

function assertRegex(value: string, field: string): void {
	if (value.length > MAX_PATTERN) throw new Error(overLimit(field, value.length, MAX_PATTERN));
	// The shape a catastrophic pattern is made of is refused before the engine sees it, so the
	// refusal arrives at `add` with the field's name rather than as a frozen session later.
	assertSafePattern(value, field);
	try {
		new RegExp(value);
	} catch (error) {
		throw new Error(`${field} is not a valid regular expression: ${(error as Error).message}`);
	}
}

/** Validate and normalize a raw `watch` call. Throws before any side effect. */
export function normalizeCall(raw: unknown): WatchCall {
	const args = (raw ?? {}) as WatchArgs;
	const action = typeof args.action === "string" ? (args.action as WatchAction) : undefined;
	if (!action || !(WATCH_ACTIONS as readonly string[]).includes(action)) {
		throw new Error(`action must be one of ${WATCH_ACTIONS.join(", ")}.`);
	}

	const id = optionalString(args.id);
	const requireId = (): string => {
		if (!id) throw new Error(`"${action}" requires an id (e.g. "w1").`);
		// The published schema bounds it, and this is the path codemode meets without the schema.
		if (id.length > MAX_ID) throw new Error(overLimit("id", id.length, MAX_ID));
		return id;
	};
	const optionalLines = (): number | undefined => {
		const lines = typeof args.lines === "number" ? Math.round(args.lines) : undefined;
		if (lines !== undefined && (lines < MIN_LINES || lines > MAX_LINES)) {
			throw new Error(`lines must be between ${MIN_LINES} and ${MAX_LINES}.`);
		}
		return lines;
	};

	switch (action) {
		case "add": {
			const path = optionalString(args.path);
			const command = typeof args.command === "string" ? args.command.trim() : "";
			if (path && command) throw new Error('"add" accepts either a path or a command, not both.');
			if (!path && !command) throw new Error('"add" requires a path or a command.');
			if (path && path.length > MAX_SOURCE) throw new Error(overLimit("path", path.length, MAX_SOURCE));
			if (command.length > MAX_SOURCE) throw new Error(overLimit("command", command.length, MAX_SOURCE));

			const rawPattern = typeof args.pattern === "string" ? args.pattern : "";
			if (!rawPattern.trim()) throw new Error('"add" requires a pattern.');
			// Read before the length and compile checks, because `/…/` wraps the expression the
			// checks are about: a literal's flags win over `caseSensitive`, being the more specific
			// statement, and a bare expression keeps the argument's meaning.
			const read = readPattern(rawPattern, "pattern");
			assertRegex(read.pattern, "pattern");
			const caseSensitive =
				read.caseSensitive ?? (typeof args.caseSensitive === "boolean" ? args.caseSensitive : undefined);

			const rawExclude = Array.isArray(args.exclude) ? args.exclude : [];
			if (rawExclude.length > MAX_EXCLUDE) throw new Error(`exclude accepts at most ${MAX_EXCLUDE} patterns.`);
			const exclude: string[] = [];
			for (const entry of rawExclude) {
				const text = typeof entry === "string" ? entry.trim() : "";
				if (!text) continue;
				const item = readPattern(text, "exclude");
				// An exclude's case is the watcher's, and the record has nowhere to keep a second
				// one — so a flag on it would be dropped silently, which is the failure this fixes.
				if (item.caseSensitive !== undefined) {
					throw new Error(
						"exclude has no flags of its own: it follows the watcher's `caseSensitive` — pass `/keep/` or `keep`.",
					);
				}
				assertRegex(item.pattern, "exclude");
				exclude.push(item.pattern);
			}

			const label = optionalString(args.label);
			if (label && label.length > MAX_LABEL) throw new Error(overLimit("label", label.length, MAX_LABEL));
			const cwd = optionalString(args.cwd);
			if (cwd && cwd.length > MAX_SOURCE) throw new Error(overLimit("cwd", cwd.length, MAX_SOURCE));

			return {
				action: "add",
				...(path ? { path } : {}),
				...(command ? { command } : {}),
				...(cwd ? { cwd } : {}),
				pattern: read.pattern,
				...(exclude.length > 0 ? { exclude } : {}),
				...(caseSensitive === undefined ? {} : { caseSensitive }),
				...(label ? { label } : {}),
				...(typeof args.wake === "boolean" ? { wake: args.wake } : {}),
				...(typeof args.fromStart === "boolean" ? { fromStart: args.fromStart } : {}),
			};
		}
		case "list":
			return { action: "list" };
		case "status":
			return { action: "status", id: requireId() };
		case "matches": {
			const lines = optionalLines();
			return { action: "matches", id: requireId(), ...(lines !== undefined ? { lines } : {}) };
		}
		case "logs": {
			const lines = optionalLines();
			return { action: "logs", id: requireId(), ...(lines !== undefined ? { lines } : {}) };
		}
		case "stop":
			return { action: "stop", id: requireId() };
		case "clear":
			return {
				action: "clear",
				...(id ? { id } : {}),
				...(typeof args.all === "boolean" ? { all: args.all } : {}),
			};
	}
}
