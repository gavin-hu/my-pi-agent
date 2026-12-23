/**
 * The shared shape of a tool result.
 *
 * Every extension tool returns the same envelope: one text block the model
 * reads, the extension's own `details` for the renderer and the session branch,
 * and — where the tool declares an `outputSchema` — the JSON mirror Pi calls
 * `structuredContent`. A rejected call is that envelope marked `isError`, still
 * carrying the previous state so the model can retry.
 *
 * `textResult` and `failedResult` build the two, so the flag is decided once.
 * What stays with the extension is the text and the mirror: `structuredContent`
 * drops `undefined` field by field and projects nested objects, so it is written
 * per `details` type rather than derived. `toolError` / `errorResult` keep the
 * shorthand the action-and-message tools (`job` and `watch`) share, and take the
 * same optional mirror so a rejected call reaches a codemode caller with the
 * reason in its structured payload rather than only in the model's text.
 *
 * The other half of the same contract is reading a result back off the session
 * branch, which is how one extension reads another's state: `toolResultDetails`
 * is the one scan that decides an entry is a successful tool result for a given
 * tool — not another entry, another tool's result, or a rejected call, which
 * carries the unchanged state beside an `error`, and not a `details` a tampered
 * branch left as something other than a record. [`goal/replay.ts`](./goal/replay.ts)
 * and [`todo/replay.ts`](./todo/replay.ts) replay through it and keep only the
 * value they validate, so neither can grow an arm the other lacks.
 */

import type { JsonValue } from "@earendil-works/pi-ai";

/** Minimal shape of a session entry, used for runtime narrowing. */
export interface BranchEntryLike {
	type?: string;
	customType?: string;
	data?: unknown;
	message?: {
		role?: string;
		toolName?: string;
		details?: unknown;
	};
}

/**
 * The `details` of the branch entry when it is a successful tool result for
 * `toolName`, or `undefined` for anything else: another entry, another tool's
 * result, a rejected call, or `details` that is not a record — a tampered entry
 * is skipped, never thrown on.
 */
export function toolResultDetails(entry: unknown, toolName: string): Record<string, unknown> | undefined {
	const branchEntry = entry as BranchEntryLike;
	if (branchEntry?.type !== "message") return undefined;
	const message = branchEntry.message;
	if (message?.role !== "toolResult" || message.toolName !== toolName) return undefined;
	const details = message.details;
	if (!details || typeof details !== "object") return undefined;
	const record = details as Record<string, unknown>;
	return record.error ? undefined : record;
}

/** One text block in a tool result. */
export interface ToolErrorContent {
	type: "text";
	text: string;
}

/** A tool result: what the model reads, the extension's details, and its JSON mirror. */
export interface ToolResult<Details> {
	content: ToolErrorContent[];
	details: Details;
	structuredContent?: Record<string, JsonValue>;
}

/** A rejected call: the result, marked so the host reports it as an error. */
export interface ToolFailure<Details> extends ToolResult<Details> {
	isError: true;
}

/** The content and details both results share. */
function envelope<Details>(text: string, details: Details): ToolResult<Details> {
	return { content: [{ type: "text", text }], details };
}

/** A successful call. */
export function textResult<Details>(
	text: string,
	details: Details,
	structuredContent?: Record<string, JsonValue>,
): ToolResult<Details> {
	const result = envelope(text, details);
	return structuredContent === undefined ? result : { ...result, structuredContent };
}

/** A rejected call, keeping the state the caller had before it. */
export function failedResult<Details>(
	text: string,
	details: Details,
	structuredContent?: Record<string, JsonValue>,
): ToolFailure<Details> {
	const result = envelope(text, details);
	return structuredContent === undefined
		? { ...result, isError: true }
		: { ...result, structuredContent, isError: true };
}

/** A rejected tool call: the message as content, the extension's details, and the error flag. */
export function toolError<Details extends { action: string; error: string }>(
	message: string,
	details: Details,
	structuredContent?: Record<string, JsonValue>,
): ToolFailure<Details> {
	const result: ToolFailure<Details> = {
		content: [{ type: "text", text: `Error: ${message}` }],
		details,
		isError: true,
	};
	return structuredContent === undefined ? result : { ...result, structuredContent };
}

/** A rejected tool call whose details are only the action and the message. */
export function errorResult<Action extends string>(
	action: Action,
	message: string,
	structuredContent?: Record<string, JsonValue>,
): ToolFailure<{ action: Action; error: string }> {
	return toolError(message, { action, error: message }, structuredContent);
}

/**
 * One JSON-safe copy of a value, or `undefined` for a value JSON cannot carry.
 *
 * `undefined` fields are dropped rather than written as `null`: an absent key is how a
 * `details` record says "not this action's field", and `null` would be a value the schema
 * never promises. Non-finite numbers become `null`, the way `JSON.stringify` writes them.
 */
function jsonValueOf(value: unknown): JsonValue | undefined {
	if (value === null || typeof value === "string" || typeof value === "boolean") return value;
	if (typeof value === "number") return Number.isFinite(value) ? value : null;
	if (Array.isArray(value)) return value.map((entry) => jsonValueOf(entry) ?? null);
	if (typeof value !== "object") return undefined;
	const record: Record<string, JsonValue> = {};
	for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
		const converted = jsonValueOf(entry);
		if (converted !== undefined) record[key] = converted;
	}
	return record;
}

/**
 * The JSON-safe mirror of a result's `details`, for `structuredContent`.
 *
 * Two tools whose state is a board or bus record (`card`, `team`) would otherwise restate
 * every nested shape in a schema that drifts from the store's own; this copies the record
 * once, dropping `undefined` fields so the mirror is a `JsonValue` rather than a cast.
 */
export function mirrorOf(details: unknown): Record<string, JsonValue> {
	const converted = jsonValueOf(details);
	return typeof converted === "object" && converted !== null && !Array.isArray(converted)
		? (converted as Record<string, JsonValue>)
		: {};
}

/**
 * Attach the `details` mirror to a finished result, keeping its error flag and its own type.
 *
 * A rejected call must carry the same facts in `structuredContent` with an `error` string;
 * a refusal built without one in `details` falls back to the result's own text line, so the
 * mirror never disagrees with the flag beside it.
 */
export function mirrorResult<Result extends ToolResult<unknown>>(
	result: Result,
): Result & { structuredContent: Record<string, JsonValue> } {
	const structuredContent = mirrorOf(result.details);
	if ("isError" in result && result.isError === true && structuredContent.error === undefined) {
		const message = result.content
			.map((part) => part.text)
			.join(" ")
			.trim();
		if (message !== "") structuredContent.error = message;
	}
	return { ...result, structuredContent };
}
