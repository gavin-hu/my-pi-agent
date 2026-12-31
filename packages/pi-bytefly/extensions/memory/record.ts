/**
 * The memory record grammar: one bullet, and the fields a machine reads off its tail.
 *
 * The note's text comes first, because a person reads the file; every machine field rides
 * one trailing comment, because a field is metadata and never part of the note. A line
 * written before this grammar carries only `by`/`at`, or nothing at all — it parses, and an
 * `id` is minted the first time something rewrites it.
 */

import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { MEMORY_KINDS, noteLabel, type MemoryKind, type MemoryNote } from "./types.ts";

/** The header a store written by this build carries; `readVersion` reads the `v2` off it. */
export const STORE_HEADER = "<!-- Pi memory v2: one record per bullet; written by the memory tool and /memory -->";

/** A header that names its version, so a newer store is refused rather than mangled. */
const VERSIONED_HEADER = /^<!--\s*Pi memory v(\d+):/;

/** A bullet line, as a note's text with its marker stripped. */
const BULLET = /^\s*[-*]\s+(.+?)\s*$/;

/** A bullet line as its marker, note, and trailing whitespace. */
const BULLET_PARTS = /^(\s*[-*]\s+)(.+?)(\s*)$/;

/** The comment opener: four characters a trailer starts with, and a note's own prose may quote too. */
const OPEN = "<!--";

/** One trailing comment, anchored at the line's end so a `>` inside a field cannot close it early. */
const TRAILER = /^<!--\s*([^>]*?)\s*-->\s*$/;

/** The one field-name table the writer and the reader both spell their metadata from. */
const FIELD_NAMES = { id: "id", key: "key", kind: "kind", expires: "expires", by: "by", at: "at" } as const;

function fieldOf(name: string, value: string): RegExp {
	return new RegExp(`(?:^|\\s)${name}:\\s*${value}(?=\\s|$)`);
}

/** A trailer only counts when it opens with a field this grammar writes, as `noteLine` writes them. */
const TRAILER_START = new RegExp(`^(?:${Object.values(FIELD_NAMES).join("|")}):`);

const FIELD_ID = fieldOf(FIELD_NAMES.id, "([0-9a-f]{6})");
const FIELD_KEY = fieldOf(FIELD_NAMES.key, "([a-z0-9][a-z0-9-]*)");
const FIELD_KIND = fieldOf(FIELD_NAMES.kind, `(${MEMORY_KINDS.join("|")})`);
const FIELD_EXPIRES = fieldOf(FIELD_NAMES.expires, "(\\S+?)");
const FIELD_AT = fieldOf(FIELD_NAMES.at, "(\\S+?)");
const FIELD_AUTHOR = new RegExp(`(?:^|\\s)${FIELD_NAMES.by}:\\s*(.+?)\\s*@\\s*(\\S+)\\s*$`);

/** A note with the line it was written on, 1-based, as a reader of the file counts. */
export interface NoteLine {
	line: number;
	note: MemoryNote;
}

/** A note the tool would have refused to write, with where in the file it sits. */
export interface NoteProblem {
	/** 1-based line in the store's file. */
	line: number;
	/** Characters in the note's text — the unit the per-note cap speaks. */
	length: number;
	note: MemoryNote;
}

/** A trailer's fields and where its comment starts, or `undefined` when it is prose. */
interface Trailer {
	index: number;
	fields: Partial<MemoryNote>;
}

/**
 * The trailer a note's line carries, or `undefined` when it carries none.
 *
 * The **last** comment whose body leads with a field wins, and every comment before it is the
 * note's own text: the writer appends its trailer last (`noteLine`), so reading from the right is
 * that guarantee read back, and a note that quotes an unclosed opener — one about this store's own
 * grammar does — still keeps its fields. A candidate this function goes on to reject is not retried
 * further left: a malformed last comment means the line carries no trailer at all, and walking left
 * from it would let a note's prose claim metadata.
 */
function parseTrailer(body: string): Trailer | undefined {
	for (let index = body.lastIndexOf(OPEN); index >= 0; index = index === 0 ? -1 : body.lastIndexOf(OPEN, index - 1)) {
		const trailer = TRAILER.exec(body.slice(index));
		if (trailer === null || !TRAILER_START.test(trailer[1])) continue;
		const fields = trailer[1];
		const author = FIELD_AUTHOR.exec(fields);
		// A `by:` trailer without a label is not one: the note reads as text and keeps its words.
		if (fields.startsWith(`${FIELD_NAMES.by}:`) && (author === null || sanitizeLine(author[1]) === ""))
			return undefined;
		const note: Partial<MemoryNote> = {};
		const id = FIELD_ID.exec(fields)?.[1];
		const key = FIELD_KEY.exec(fields)?.[1];
		const kind = FIELD_KIND.exec(fields)?.[1] as MemoryKind | undefined;
		const expires = FIELD_EXPIRES.exec(fields)?.[1];
		const at = FIELD_AT.exec(fields)?.[1];
		if (id !== undefined) note.id = id;
		if (key !== undefined) note.key = key;
		if (kind !== undefined) note.kind = kind;
		if (expires !== undefined) note.expires = expires;
		if (at !== undefined) note.at = at;
		if (author !== null) {
			note.by = sanitizeLine(author[1]);
			note.at = author[2];
		}
		return { index, fields: note };
	}
	return undefined;
}

/** One bullet line as a note, or `undefined` when the line is not a bullet with text. */
export function parseNote(line: string): MemoryNote | undefined {
	const match = BULLET_PARTS.exec(line);
	if (!match) return undefined;
	const body = match[2];
	const trailer = parseTrailer(body);
	const text = sanitizeLine(body.slice(0, trailer?.index ?? body.length));
	if (text === "") return undefined;
	return { text, ...trailer?.fields };
}

/** UTF-8 bytes, which is the unit every cap and byte count in the extension speaks. */
export function bytes(text: string): number {
	return new TextEncoder().encode(text).byteLength;
}

/**
 * Truncation in code points and nothing else in the pure text path.
 *
 * Not `clip` from the TUI kit: that one carries terminal styling, and an escape code in a
 * header has no renderer to interpret it — the injected text would carry `\u001b[0m` into a
 * line a reader is meant to read.
 */
export function plainClip(text: string, width: number): string {
	const glyphs = [...text];
	return glyphs.length <= width ? text : `${glyphs.slice(0, width - 1).join("")}…`;
}

/** Every note in a store's text, in file order, with the line each came from. */
export function parseNoteLines(content: string): NoteLine[] {
	const notes: NoteLine[] = [];
	for (const [index, line] of content.split(/\r?\n/).entries()) {
		const note = parseNote(line);
		if (note !== undefined) notes.push({ line: index + 1, note });
	}
	return notes;
}

/** The notes a write through the tool could not have produced: over the per-note cap. */
export function noteProblems(lines: readonly NoteLine[], cap: number): NoteProblem[] {
	const problems: NoteProblem[] = [];
	for (const entry of lines) {
		const length = entry.note.text.length;
		if (length > cap) problems.push({ line: entry.line, length, note: entry.note });
	}
	return problems;
}

/** The field order `noteLine` writes, named from the same table `parseTrailer` reads. */
const TRAILER_WRITERS: readonly { name: string; write: (note: MemoryNote) => string | undefined }[] = [
	{ name: FIELD_NAMES.id, write: (note) => note.id },
	{ name: FIELD_NAMES.key, write: (note) => note.key },
	{ name: FIELD_NAMES.kind, write: (note) => note.kind },
	{ name: FIELD_NAMES.expires, write: (note) => note.expires },
	{
		name: FIELD_NAMES.by,
		write: (note) => (note.by !== undefined && note.at !== undefined ? `${note.by} @ ${note.at}` : undefined),
	},
	{
		name: FIELD_NAMES.at,
		write: (note) => (note.by === undefined && note.at !== undefined ? note.at : undefined),
	},
];

/** The bullet a note is written as, with the fields it carries in one trailer. */
export function noteLine(note: MemoryNote, marker = "- "): string {
	const fields: string[] = [];
	for (const field of TRAILER_WRITERS) {
		const value = field.write(note);
		if (value !== undefined) fields.push(`${field.name}: ${value}`);
	}
	const trailer = fields.length === 0 ? "" : ` <!-- ${fields.join(" ")} -->`;
	return `${marker}${note.text}${trailer}`;
}

/** Whether a line is a note the store owns, for a transform that keeps prose. */
export function isNoteLine(line: string): boolean {
	return BULLET.test(line);
}

/**
 * Comparison key for near-duplicate detection: case-folded, whitespace-collapsed
 * (via `sanitizeLine`), and with trailing sentence punctuation removed.
 * Deliberately conservative: it folds only presentation differences (case, runs
 * of whitespace, a trailing `.`/`!`/`?`/`,`/`;`/`:`), never word order, stemming,
 * or internal punctuation, so two distinct facts are never merged.
 */
export function duplicateKey(text: string): string {
	return sanitizeLine(text)
		.toLowerCase()
		.replace(/[.!?,;:]+$/, "")
		.trim();
}

/** A fresh handle: six lower-case hex, checked against what the store already holds. */
export function mintId(taken: ReadonlySet<string>): string {
	for (let attempt = 0; attempt < 64; attempt += 1) {
		const bytes = crypto.getRandomValues(new Uint8Array(3));
		const id = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
		if (!taken.has(id)) return id;
	}
	throw new Error("Could not mint a free memory id: the store holds every one this build can make.");
}

/** The ids a store already uses, for `mintId`. */
export function idsOf(notes: readonly MemoryNote[]): Set<string> {
	const ids = new Set<string>();
	for (const note of notes) if (note.id !== undefined) ids.add(note.id);
	return ids;
}

/** Where a note sits in recall; a note from an older build is a fact. */
export function kindOf(note: MemoryNote): MemoryKind {
	return note.kind ?? "fact";
}

/** `[a1b2c3] the note` when it has a handle, else the bare text. */
export function noteHandle(note: MemoryNote): string {
	return note.id === undefined ? note.text : `[${note.id}] ${note.text}`;
}

/**
 * The note a caller named, by handle first, then by the belief it values, then by its text.
 *
 * The order is the grammar's, not a guess: an `id` is unique by construction, a `key` is
 * unique per scope, and a text is neither — so a store that happens to hold a note reading
 * `bar-margin` answers with the note whose *key* is `bar-margin`.
 */
export function findNote(notes: readonly MemoryNote[], named: string): MemoryNote | undefined {
	return (
		notes.find((note) => note.id !== undefined && note.id === named) ??
		notes.find((note) => note.key !== undefined && note.key === named) ??
		notes.find((note) => noteIsNamed(note, named))
	);
}

/** Whether one stored note answers to a name, by any of the three handles it has. */
export function noteIsNamed(note: MemoryNote, named: string): boolean {
	return note.id === named || note.key === named || note.text === named || noteLabel(note) === named;
}

/** The version a store's text declares: 2 for this grammar, 1 for anything older or unheadered. */
export function readVersion(content: string): number {
	const first = content.split(/\r?\n/, 1)[0] ?? "";
	const versioned = VERSIONED_HEADER.exec(first);
	return versioned === null ? 1 : Number(versioned[1]);
}

/** The refusal a write gets from a store a newer build wrote. */
export function newerStoreError(version: number, path: string): Error {
	return new Error(
		`Memory store is version ${version}, which this build does not write: ${path}. ` +
			"Upgrade Pi, or edit the file to a version this build understands.",
	);
}

/** The instant a `status` written at `at` stops being recalled. */
export function expiresAt(at: string, ttlDays: number): string {
	const start = Date.parse(at);
	if (!Number.isFinite(start)) throw new Error(`Cannot set an expiry from "${at}": it is not an instant.`);
	return new Date(start + ttlDays * 86_400_000).toISOString();
}

/** Whether a `status` is past the instant it stops being recalled. */
export function isExpired(note: MemoryNote, now: number): boolean {
	if (note.expires === undefined) return false;
	const end = Date.parse(note.expires);
	return Number.isFinite(end) && end <= now;
}

/** Whole days until a `status` expires, rounded up; `undefined` when it never does. */
export function daysUntil(note: MemoryNote, now: number): number | undefined {
	if (note.expires === undefined) return undefined;
	const end = Date.parse(note.expires);
	if (!Number.isFinite(end)) return undefined;
	return Math.ceil((end - now) / 86_400_000);
}

/**
 * How long ago a note was asserted, in the shortest unit that reads right: `3m`, `5h`,
 * `9d`, `6w`, `4mo`, `2y`. A moment from the future has no age.
 */
export function ageOf(note: MemoryNote, now: number): string | undefined {
	if (note.at === undefined) return undefined;
	const wrote = Date.parse(note.at);
	if (!Number.isFinite(wrote) || wrote > now) return undefined;
	const minutes = Math.floor((now - wrote) / 60_000);
	if (minutes < 60) return `${Math.max(minutes, 1)}m`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours}h`;
	const days = Math.floor(hours / 24);
	if (days < 14) return `${days}d`;
	const weeks = Math.floor(days / 7);
	if (weeks < 9) return `${weeks}w`;
	const months = Math.floor(days / 30);
	if (months < 24) return `${months}mo`;
	return `${Math.floor(days / 365)}y`;
}

