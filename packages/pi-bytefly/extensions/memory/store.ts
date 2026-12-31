/**
 * Markdown storage for the memory extension.
 *
 * Two files, one record per bullet: the global store under the agent directory and the
 * project store under the repository's own state directory. The grammar is `record.ts`;
 * this module owns the paths, the read, the ceilings, and the transforms.
 *
 * Notes are read from bullet lines, and every other line is preserved on write, so the
 * files stay human-editable. Reads are size-capped and refuse a symlinked path; writes are
 * read-modify-write under the host's file-mutation queue and land through the one atomic
 * write in `lib/host/files.ts`, whose temp name is per process and per write.
 */

import { appendFileSync, existsSync, lstatSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import {
	CONFIG_DIR_NAME,
	getAgentDir,
	type ExtensionAPI,
	withFileMutationQueue,
} from "@earendil-works/pi-coding-agent";
import { ensurePrivateDir, FILE_MODE, tightenMode, writeTextAtomic } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import type { StoreRepo } from "@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts";
import { DEFAULT_MEMORY_CONFIG } from "./config.ts";
import { bytes } from "./format.ts";
import {
	duplicateKey,
	expiresAt,
	findNote,
	idsOf,
	isNoteLine,
	mintId,
	newerStoreError,
	noteIsNamed,
	noteLine,
	parseNote,
	parseNoteLines,
	readVersion,
	STORE_HEADER,
} from "./record.ts";
import { noteLabel, type MemoryKind, type MemoryNote, type NoteStamp, type SupersededNote } from "./types.ts";

/**
 * Largest store Pi will write to, in bytes. A write that grows a store past this is refused
 * and a write that shrinks one always lands, so pruning is the way back from any store.
 */
export const MAX_STORE_BYTES = 256 * 1024;

/**
 * Largest file read at all, in bytes: an out-of-memory guard, not a policy.
 *
 * The two ceilings are deliberately different numbers. Conflated, the policy became the
 * guard and a store that reached it could not be read, listed, edited or cleared — while
 * a copy pasted in by hand was what put it there. A store between the two is
 * readable now, which is how one that grew outside Pi comes back.
 */
export const MAX_READ_BYTES = 4 * 1024 * 1024;

/** A note is instruction the session trusts, so the store is the owner's alone. */
const FILE_NAME = "memory.md";

/** A markdown heading, whose body a store wipe removes with the notes it held. */
const HEADING = /^#{1,6}\s/;

/** The version this build writes; a store naming a higher one is refused, never rewritten. */
const WRITE_VERSION = 2;

export interface MemoryPaths {
	/** Project store path: `<agent-dir>/repos/<id>/memory.md`, with the rest of the repository's state. */
	project: string;
	/** Global store path (the agent directory's `memory.md`). */
	global: string;
}

/**
 * The project store as an older build left it: `<checkout>/.pi/memory.md`.
 *
 * Kept for the migration and nothing else. A note is private, but it is still this repository's,
 * and `.pi/` is the repository's to state rather than this package's to fill.
 */
export function legacyProjectMemoryPath(cwd: string, repoRoot?: string): string {
	return join(repoRoot ?? cwd, CONFIG_DIR_NAME, FILE_NAME);
}

/** Global store path under the agent directory. */
function globalMemoryPath(): string {
	return join(getAgentDir(), FILE_NAME);
}

/**
 * Resolve both store paths, anchoring the project store at the checkout the repository
 * states its settings in.
 *
 * The project store is filed under the repository's identity in the agent directory, so a
 * worktree's own `.pi/memory.md` — the spelling an older build read — could never become a second
 * store that dies with the tree, and the worktree is where the work happens. `settingsRootFor`
 * answers the checkout every worktree of the repository shares, from a subdirectory or a linked
 * worktree alike; outside a repository it answers `cwd`.
 */
export async function resolveMemoryPaths(
	pi: Pick<ExtensionAPI, "exec">,
	cwd: string,
	options: { repo?: StoreRepo } = {},
): Promise<MemoryPaths> {
	// Loaded where it is used: the store read is the first thing a session asks for, and the
	// registration path pays nothing for a resolver that reaches `node:crypto`.
	const { settingsRootFor } = await import("@gavin-hu/pi-bytefly/lib/record/store/repo-key.ts");
	const { repoStoreDirFor } = await import("@gavin-hu/pi-bytefly/lib/record/store/store-paths.ts");
	const agentDir = getAgentDir();
	const repo = options.repo;
	const root = repo === undefined ? await settingsRootFor(pi, cwd) : (repo.settingsRoot ?? repo.root);
	// The extension owns which file and the mover owns how it moves: the store an older build kept
	// in the checkout is taken across once, and `rename` is what keeps its `0600` on the way.
	const { dir } = await repoStoreDirFor(
		pi,
		cwd,
		agentDir,
		FILE_NAME,
		() => legacyProjectMemoryPath(cwd, root),
		repo === undefined ? {} : { repo },
	);
	return { project: dir, global: globalMemoryPath() };
}

function isSymlink(path: string): boolean {
	try {
		return lstatSync(path).isSymbolicLink();
	} catch {
		return false;
	}
}

/** Read a store file's raw text; missing is empty, symlink and oversize are refused. */
export function readMemoryFile(path: string): string {
	if (isSymlink(path)) throw new Error(`Refusing to use the symlinked memory file: ${path}`);
	if (!existsSync(path)) return "";
	const size = statSync(path).size;
	if (size > MAX_READ_BYTES) {
		throw new Error(
			`Memory file is ${size} bytes, larger than the ${MAX_READ_BYTES}-byte limit: ${path}. ` +
				"Pi does not write a file this large, so trim or remove it by hand.",
		);
	}
	return readFileSync(path, "utf-8");
}

/** A transform's answer: the store's new text, and what the caller should hear about it. */
export interface FileChange {
	content: string;
	changed: boolean;
	/** The stored note that made `add` a duplicate, when one matched. */
	existing?: string;
	/** The value an `add` replaced, when it landed on a live key. */
	superseded?: SupersededNote;
	/** The record an `add`, `update` or `merge` wrote. */
	note?: MemoryNote;
	/** The bytes an `add` publishes by appending, when the plan is an append at all. */
	appended?: string;
}

/** What `add` writes: the value, the belief it names, and how long a status lives. */
export interface AddInput {
	text: string;
	key?: string;
	kind?: MemoryKind;
	ttlDays?: number;
	statusTtlDays?: number;
}

/** What `update` writes: the new value, and any field the caller moves with it. */
export interface UpdateInput {
	to: string;
	kind?: MemoryKind;
	ttlDays?: number;
	statusTtlDays?: number;
}

/**
 * The expiry a write gives a note, decided in one place from the kind and the fresh record.
 *
 * A status becoming a status (or a new status) takes its ttl, else the configured default. A
 * status that stays a status keeps its existing expiry unless the caller named a ttl; a note
 * that leaves status drops one. No assertion moment means no new expiry can be minted.
 */
function expiryFor(
	target: MemoryNote | undefined,
	kind: MemoryKind,
	at: string | undefined,
	ttlDays: number | undefined,
	statusTtlDays: number,
): string | undefined {
	if (kind !== "status") return undefined;
	if (target?.kind === "status" && ttlDays === undefined) return target.expires;
	if (at === undefined) return target?.kind === "status" ? target.expires : undefined;
	return expiresAt(at, ttlDays ?? statusTtlDays);
}

function endWithNewline(text: string): string {
	const trimmed = text.replace(/\n+$/, "");
	return trimmed ? `${trimmed}\n` : "";
}

/** A heading whose body went with its notes is a heading that no longer says anything. */
function dropEmptyHeadings(lines: readonly string[]): string[] {
	const kept: string[] = [];
	for (const [index, line] of lines.entries()) {
		if (!HEADING.test(line)) {
			kept.push(line);
			continue;
		}
		const body = lines.slice(index + 1).find((next) => HEADING.test(next) || next.trim() !== "");
		if (body !== undefined && !HEADING.test(body)) kept.push(line);
	}
	return kept;
}

/** The store's lines with one line replaced, keeping the file's trailing newline. */
function replaceLine(content: string, line: number, text: string): string {
	const lines = content.split(/\r?\n/);
	lines[line - 1] = text;
	const joined = lines.join("\n");
	return joined.endsWith("\n") ? joined : `${joined}\n`;
}

/** The marker a stored line already uses, so a rewrite leaves a hand-typed list alone. */
function markerOf(line: string): string {
	return /^(\s*[-*]\s+)/.exec(line)?.[1] ?? "- ";
}

/** The line a note sits on, by identity in one parse, and the line's own text. */
interface Placed {
	line: number;
	raw: string;
	note: MemoryNote;
}

function placed(entries: readonly Placed[], note: MemoryNote | undefined): Placed | undefined {
	return entries.find((entry) => entry.note === note);
}

/** A store's text with its header brought to the version this build writes. */
function upgradedHeader(content: string): string {
	const lines = content.split(/\r?\n/);
	const first = lines[0] ?? "";
	if (!/^<!--\s*Pi memory:/.test(first)) return content;
	lines[0] = STORE_HEADER;
	return lines.join("\n");
}

/** One parse of a store, with each note's line and raw text, for a transform that rewrites. */
function readPlaces(content: string): Placed[] {
	const lines = content.split(/\r?\n/);
	const places: Placed[] = [];
	for (const [index, raw] of lines.entries()) {
		const note = parseNote(raw);
		if (note !== undefined) places.push({ line: index + 1, raw, note });
	}
	return places;
}

/**
 * Append a note, or supersede the value a live key already holds.
 *
 * A keyed write that finds its key replaces that record in place: same `id`, same line, the
 * new text, the assertion's stamp, and a renewed expiry for a `status`. Anything else is a
 * create, refused when the same text — or a presentation-only variant of it — is stored, and
 * reported so the caller can point at `update` instead of storing a reworded copy.
 */
export function applyAdd(content: string, input: AddInput, stamp: NoteStamp = {}): FileChange {
	const places = readPlaces(content);
	const notes = places.map((place) => place.note);
	const live = input.key === undefined ? undefined : notes.find((note) => note.key === input.key);
	if (live !== undefined) return supersede(content, places, live, input, stamp);
	const found = notes.find((note) => noteIsNamed(note, input.text));
	if (found !== undefined) return { content, changed: false, existing: noteLabel(found) };
	const near = notes.find((note) => duplicateKey(note.text) === duplicateKey(input.text));
	if (near !== undefined) return { content, changed: false, existing: noteLabel(near) };
	const kind = input.kind ?? "fact";
	const note: MemoryNote = { text: input.text, id: mintId(idsOf(notes)), kind };
	if (input.key !== undefined) note.key = input.key;
	const expires = expiryFor(
		undefined,
		kind,
		stamp.at,
		input.ttlDays,
		input.statusTtlDays ?? DEFAULT_MEMORY_CONFIG.statusTtlDays,
	);
	if (expires !== undefined) note.expires = expires;
	if (stamp.by !== undefined) note.by = stamp.by;
	if (stamp.at !== undefined) note.at = stamp.at;
	const trimmed = content.replace(/\s+$/, "");
	const line = noteLine(note);
	// What the append lands as its own bytes: a rewrite would collapse the blank lines a store
	// already carries, and an append cannot remove a byte it did not write.
	const prefix = content === "" ? `${STORE_HEADER}\n\n` : content.endsWith("\n") ? "" : "\n";
	const appended = `${prefix}${line}\n`;
	return { content: `${trimmed === "" ? "" : content}${appended}`, changed: true, note, appended };
}

/** The in-place half of `applyAdd`: one key, one line, one live value. */
function supersede(
	content: string,
	places: readonly Placed[],
	live: MemoryNote,
	input: AddInput,
	stamp: NoteStamp,
): FileChange {
	const kind = input.kind ?? live.kind ?? "fact";
	const expires = expiryFor(
		live,
		kind,
		stamp.at,
		input.ttlDays,
		input.statusTtlDays ?? DEFAULT_MEMORY_CONFIG.statusTtlDays,
	);
	const note: MemoryNote = { ...live, text: input.text, kind };
	if (expires === undefined) delete note.expires;
	else note.expires = expires;
	if (stamp.by !== undefined) note.by = stamp.by;
	if (stamp.at !== undefined) note.at = stamp.at;
	const superseded: SupersededNote = { key: live.key ?? input.key ?? "", text: live.text };
	if (live.id !== undefined) superseded.id = live.id;
	if (live.by !== undefined) superseded.by = live.by;
	// Content, not the stamp: a call that says the same thing says nothing new, and the age a
	// reader sees is the age of this text. A status still renews, because its expiry moved.
	const same = note.text === live.text && note.kind === live.kind && note.expires === live.expires;
	if (same) return { content, changed: false, existing: noteLabel(live), superseded, note };
	const where = placed(places, live);
	if (where === undefined) return { content, changed: false };
	return {
		content: replaceLine(content, where.line, noteLine(note, markerOf(where.raw))),
		changed: true,
		superseded,
		note,
	};
}

/** Remove every bullet whose note a caller names, by its handle, its key, or its text. */
export function applyForget(content: string, entry: string): FileChange {
	let changed = false;
	const kept = content.split(/\r?\n/).filter((line) => {
		const note = parseNote(line);
		if (note !== undefined && noteIsNamed(note, entry)) {
			changed = true;
			return false;
		}
		return true;
	});
	return changed ? { content: endWithNewline(kept.join("\n")), changed: true } : { content, changed: false };
}

/**
 * Replace the record a caller names with one `to`, where it stands, keeping its handle.
 *
 * A correction does not move: recall orders records by kind and assertion time, so the line's
 * position in the file carries no meaning. The trailer is refreshed — whoever last corrected
 * a note is the one asserting it now — and a `status` keeps or renews its expiry, while a
 * record that leaves `status` drops one.
 */
export function applyUpdate(content: string, from: string, input: UpdateInput, stamp: NoteStamp = {}): FileChange {
	const places = readPlaces(content);
	const target = findNote(
		places.map((place) => place.note),
		from,
	);
	if (target === undefined) return { content, changed: false };
	const kind = input.kind ?? target.kind ?? "fact";
	const expires = expiryFor(
		target,
		kind,
		stamp.at,
		input.ttlDays,
		input.statusTtlDays ?? DEFAULT_MEMORY_CONFIG.statusTtlDays,
	);
	const note: MemoryNote = { ...target, text: input.to, kind };
	if (expires === undefined) delete note.expires;
	else note.expires = expires;
	if (stamp.by !== undefined) note.by = stamp.by;
	if (stamp.at !== undefined) note.at = stamp.at;
	// Content, not the stamp: an update that changes no field changes nothing, and the tool
	// answers "already set" rather than minting an identical line with a fresher moment.
	const same = note.text === target.text && note.kind === target.kind && note.expires === target.expires;
	if (same) return { content, changed: false, existing: noteLabel(target), note };
	const where = placed(places, target);
	if (where === undefined) return { content, changed: false };
	return { content: replaceLine(content, where.line, noteLine(note, markerOf(where.raw))), changed: true, note };
}

/**
 * Merge two notes into one: the first becomes `merged` where it stands and the second goes.
 *
 * One transform, so the caller's write is atomic; a missing note or two identical names
 * changes nothing. The first note's handle and key survive, because the merged belief is the
 * one it named, and the merging session's stamp replaces both.
 */
export function applyMerge(
	content: string,
	first: string,
	second: string,
	merged: string,
	stamp: NoteStamp = {},
): FileChange {
	if (first === second) return { content, changed: false };
	const places = readPlaces(content);
	const notes = places.map((place) => place.note);
	const head = findNote(notes, first);
	const tail = findNote(notes, second);
	// Two names for one note are not two notes: removing the tail after replacing the head
	// would delete the only line the write was supposed to keep.
	if (head === undefined || tail === undefined || head === tail) return { content, changed: false };
	const note: MemoryNote = { ...head, text: merged };
	if (stamp.by !== undefined) note.by = stamp.by;
	if (stamp.at !== undefined) note.at = stamp.at;
	const lines = content.split(/\r?\n/);
	const headPlace = placed(places, head);
	const tailPlace = placed(places, tail);
	if (headPlace === undefined || tailPlace === undefined) return { content, changed: false };
	lines[headPlace.line - 1] = noteLine(note, markerOf(headPlace.raw));
	lines.splice(tailPlace.line - 1, 1);
	const joined = lines.join("\n");
	return { content: joined.endsWith("\n") ? joined : `${joined}\n`, changed: true, note };
}

/**
 * Remove every note bullet, keeping the header and any non-bullet prose; a heading whose body
 * went with its notes goes too. A bullet line is a record by the store's grammar, so a prose
 * bullet list is not a separate kind of prose.
 */
export function applyClear(content: string): FileChange {
	const lines = content.split(/\r?\n/);
	const kept = lines.filter((line) => !isNoteLine(line));
	if (kept.length === lines.length) return { content, changed: false };
	const body = dropEmptyHeadings(kept)
		.join("\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
	return { content: body ? endWithNewline(body) : `${STORE_HEADER}\n`, changed: true };
}

export interface MutationResult {
	entries: MemoryNote[];
	changed: boolean;
	/** The stored note an `add` matched, when the transform reported a duplicate. */
	existing?: string;
	/** The value an `add` replaced, when it landed on a live key. */
	superseded?: SupersededNote;
	/** The record an `add`, `update` or `merge` wrote. */
	note?: MemoryNote;
}

/** The refusal a write gets when it would take a store past its cap. */
function overCapError(path: string, after: number): Error {
	return new Error(
		`The store would reach ${after} bytes, past the ${MAX_STORE_BYTES}-byte cap: ${path}. ` +
			"Prune it first — `clear`, a `forget`, or a hand edit still lands.",
	);
}

function entriesOf(content: string): MemoryNote[] {
	return parseNoteLines(content).map((entry) => entry.note);
}

function mutationResult(entries: MemoryNote[], result: FileChange): MutationResult {
	return {
		entries,
		changed: result.changed,
		...(result.existing === undefined ? {} : { existing: result.existing }),
		...(result.superseded === undefined ? {} : { superseded: result.superseded }),
		...(result.note === undefined ? {} : { note: result.note }),
	};
}

/** Read a store and refuse a version newer than this build before anything touches it. */
function readCheckedFile(path: string): string {
	const content = readMemoryFile(path);
	const version = readVersion(content);
	if (version > WRITE_VERSION) throw newerStoreError(version, path);
	return content;
}

/**
 * Append one note to a store, or land a keyed supersede as one rewrite.
 *
 * An append is one `O_APPEND` write and is the whole publication: no temp, no rename, no
 * read-modify-write of the store's bytes, so a peer appending at the same instant keeps its
 * line and this one keeps ours. The read before it only decides — is this a duplicate, would
 * the *landed* bytes cross the cap, does an empty file need the header — and a decision that
 * raced is a duplicate note rather than a lost one.
 *
 * A keyed write that lands on a live key is not an append: it goes through the atomic rewrite
 * below, where the last assertion wins by design and the store's ceiling is checked on the
 * result.
 */
export async function appendMemoryNote(path: string, input: AddInput, stamp: NoteStamp = {}): Promise<MutationResult> {
	return withFileMutationQueue(path, async () => {
		const content = readCheckedFile(path);
		const planned = applyAdd(content, input, stamp);
		if (!planned.changed) return mutationResult(entriesOf(content), planned);
		const appended = planned.appended;
		if (appended === undefined) {
			const after = bytes(planned.content);
			if (after > MAX_STORE_BYTES) throw overCapError(path, after);
			writeTextAtomic(path, upgradedHeader(planned.content), { mode: FILE_MODE });
		} else {
			// What lands, not what a rewrite would have collapsed: trailing blank lines stay.
			const after = bytes(content) + bytes(appended);
			if (after > MAX_STORE_BYTES) throw overCapError(path, after);
			ensurePrivateDir(dirname(path));
			appendFileSync(path, appended, { encoding: "utf-8", mode: FILE_MODE });
			tightenMode(path);
		}
		// The view is the file, not our read plus our line: a peer that appended between the two
		// is in the store and belongs in this session's list.
		return mutationResult(entriesOf(readMemoryFile(path)), planned);
	});
}

/**
 * Apply a content transform to `path` as one read-modify-write under the host's
 * file-mutation queue, so concurrent writers for the same file serialize.
 *
 * The store's ceiling is checked on the transform's **result**, not on the action: a write
 * that grows the store past `MAX_STORE_BYTES` is refused, and a write that shrinks it lands
 * however large it was, so `forget`, `clear` and a trimming edit are always the way back.
 * The refusal names the file and both sizes, because deciding what to prune is the next act.
 *
 * A store a newer build wrote is refused before anything is transformed, so this build
 * cannot mangle fields it does not understand.
 */
export async function mutateMemoryFile(
	path: string,
	transform: (content: string) => FileChange,
): Promise<MutationResult> {
	return withFileMutationQueue(path, async () => {
		const content = readCheckedFile(path);
		const result = transform(content);
		if (!result.changed) {
			tightenMode(path);
			return mutationResult(entriesOf(result.content), result);
		}
		const before = bytes(content);
		const next = upgradedHeader(result.content);
		const after = bytes(next);
		if (after > MAX_STORE_BYTES && after >= before) throw overCapError(path, after);
		writeTextAtomic(path, next, { mode: FILE_MODE });
		// Both mutation paths return the post-write file view, so a peer append is visible here too.
		return mutationResult(entriesOf(readMemoryFile(path)), result);
	});
}
