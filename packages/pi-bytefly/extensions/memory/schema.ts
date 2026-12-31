/**
 * Parameter schema and validation for the `memory` tool.
 *
 * No I/O and no terminal: only schema construction and pure base helpers. Invalid input throws
 * a model-readable `Error` before any state changes, so the tool can return an error result
 * carrying the unchanged notes instead of half-applying a call.
 */

import { Type, type Static } from "typebox";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { overLimit } from "@gavin-hu/pi-bytefly/lib/base/copy.ts";
import { StringEnum } from "@gavin-hu/pi-bytefly/lib/host/tool-schema.ts";
import {
	MEMORY_ACTIONS,
	MEMORY_KINDS,
	MEMORY_SCOPES,
	type MemoryAction,
	type MemoryKind,
	type MemoryScope,
} from "./types.ts";

/** Maximum length of one note, in characters. */
export const MAX_ENTRY_CHARS = 500;

/** The longest a `key` may be, in characters. */
export const MAX_KEY_CHARS = 40;

/** A key as it is stored: lower-case, hyphenated, at most `MAX_KEY_CHARS`. */
export function slugKey(raw: string): string | undefined {
	const slug = sanitizeLine(raw)
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+/, "")
		.slice(0, MAX_KEY_CHARS)
		.replace(/-+$/, "");
	return slug === "" ? undefined : slug;
}

/** Shortest and longest life a `status` may be given, in days. */
export const MIN_TTL_DAYS = 1;
export const MAX_TTL_DAYS = 365;

export const MemoryParams = Type.Object({
	action: StringEnum(MEMORY_ACTIONS, {
		description: "Add, update, forget or merge notes, or list them.",
	}),
	note: Type.Optional(Type.String({ maxLength: MAX_ENTRY_CHARS, description: "`add`: the note to write." })),
	text: Type.Optional(
		Type.String({
			description: "The id, key or text of the stored note to change; a selector, so it is not capped.",
		}),
	),
	to: Type.Optional(Type.String({ maxLength: MAX_ENTRY_CHARS, description: "The replacement note." })),
	first: Type.Optional(Type.String({ description: "One of the two notes to merge, by id, key or text." })),
	second: Type.Optional(Type.String({ description: "The other note to merge, by id, key or text." })),
	merged: Type.Optional(Type.String({ maxLength: MAX_ENTRY_CHARS, description: "The single note the two become." })),
	key: Type.Optional(
		Type.String({
			maxLength: MAX_KEY_CHARS,
			description: "The belief this note is the current value of; one live value per key.",
		}),
	),
	kind: Type.Optional(
		StringEnum(MEMORY_KINDS, {
			description: '"policy" is never dropped, "fact" is durable (the default), "status" expires.',
		}),
	),
	ttl: Type.Optional(
		Type.Integer({
			minimum: MIN_TTL_DAYS,
			maximum: MAX_TTL_DAYS,
			description: "Days a `status` is recalled for (1-365).",
		}),
	),
	scope: Type.Optional(StringEnum(MEMORY_SCOPES, { description: '"project" (the default) or "global".' })),
});

export type MemoryArgs = Static<typeof MemoryParams>;

/** Structured result returned as `structuredContent`, mirroring `details`. */
export const MemoryResult = Type.Object({
	action: StringEnum(MEMORY_ACTIONS),
	scope: StringEnum(MEMORY_SCOPES),
	project: Type.Array(Type.String()),
	global: Type.Array(Type.String()),
	changed: Type.Boolean(),
	entry: Type.Optional(Type.String()),
	to: Type.Optional(Type.String()),
	second: Type.Optional(Type.String()),
	id: Type.Optional(Type.String()),
	key: Type.Optional(Type.String()),
	kind: Type.Optional(StringEnum(MEMORY_KINDS)),
	expires: Type.Optional(Type.String()),
	existing: Type.Optional(Type.String()),
	superseded: Type.Optional(
		Type.Object({
			id: Type.Optional(Type.String()),
			key: Type.String(),
			text: Type.String(),
			by: Type.Optional(Type.String()),
		}),
	),
	error: Type.Optional(Type.String()),
});

/** Structured result carried in the tool's `details` and `structuredContent`: derived from its schema. */
export type MemoryDetails = Static<typeof MemoryResult>;

function isOneOf<T extends string>(values: readonly T[], value: string): value is T {
	return (values as readonly string[]).includes(value);
}

/** Validate the action, throwing a model-readable error for an unknown value. */
export function normalizeAction(raw: unknown): MemoryAction {
	const value = typeof raw === "string" ? raw.trim().toLowerCase() : "";
	if (isOneOf(MEMORY_ACTIONS, value)) return value;
	throw new Error(`action must be one of ${MEMORY_ACTIONS.join(", ")}.`);
}

/** Validate the scope, defaulting to `project`. */
export function normalizeScope(raw: unknown): MemoryScope {
	if (raw === undefined) return "project";
	const value = typeof raw === "string" ? raw.trim().toLowerCase() : "";
	if (isOneOf(MEMORY_SCOPES, value)) return value;
	throw new Error(`scope must be one of ${MEMORY_SCOPES.join(", ")}.`);
}

/** Validate the kind, leaving it unset when the caller did not name one. */
export function normalizeKind(raw: unknown): MemoryKind | undefined {
	if (raw === undefined) return undefined;
	const value = typeof raw === "string" ? raw.trim().toLowerCase() : "";
	if (isOneOf(MEMORY_KINDS, value)) return value;
	throw new Error(`kind must be one of ${MEMORY_KINDS.join(", ")}.`);
}

/** A key as it is stored: a lower-case slug, short enough to read in a line. */
export function normalizeKey(raw: unknown): string | undefined {
	if (raw === undefined) return undefined;
	if (typeof raw !== "string") throw new Error("key must be a string.");
	const trimmed = sanitizeLine(raw);
	if (trimmed.length > MAX_KEY_CHARS) throw new Error(overLimit("key", trimmed.length, MAX_KEY_CHARS));
	const slug = slugKey(trimmed);
	if (slug === undefined) throw new Error("key must hold at least one letter or digit.");
	return slug;
}

/** How many days a `status` lives, when the caller names one. */
export function normalizeTtl(raw: unknown): number | undefined {
	if (raw === undefined) return undefined;
	if (typeof raw !== "number" || !Number.isInteger(raw)) throw new Error("ttl must be a whole number of days.");
	if (raw < MIN_TTL_DAYS || raw > MAX_TTL_DAYS) {
		throw new Error(`ttl must be between ${MIN_TTL_DAYS} and ${MAX_TTL_DAYS} days; got ${raw}.`);
	}
	return raw;
}

/**
 * Sanitize and validate the text a caller names a stored note by.
 *
 * One-line, like a note: a selector is copied from what a reader sees, and the store is a file
 * a reader edits by hand, so a tab or a wrapped line still matches once `sanitizeLine` collapsed
 * it. No length cap, because a capped name cannot bound a write — it only makes a note past the
 * cap unreachable by the one string that would match it. The role decides: `text` is a note for
 * `add` and a selector for `update` and `forget` (`registerTools` picks), and `merge` names two
 * notes and writes a third.
 */
export function normalizeNoteSelector(raw: unknown, field = "text"): string {
	if (typeof raw !== "string") throw new Error(`${field} is required.`);
	const text = sanitizeLine(raw);
	if (!text) throw new Error(`${field} is required.`);
	return text;
}

/**
 * Sanitize and validate one note to a single terminal-safe line of at most `MAX_ENTRY_CHARS`.
 *
 * The note being written is the capped role; a note being named goes through
 * `normalizeNoteSelector` instead. Control characters (including ESC) become spaces and
 * whitespace runs collapse to one space, matching `goal`'s one-line rule, so a stored note can
 * never inject terminal sequences when it is injected or rendered.
 */
export function normalizeEntryText(raw: unknown, field = "text"): string {
	const text = normalizeNoteSelector(raw, field);
	if (text.length > MAX_ENTRY_CHARS) throw new Error(overLimit(field, text.length, MAX_ENTRY_CHARS));
	return text;
}
