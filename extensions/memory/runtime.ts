/**
 * Session-scoped memory state for the memory extension.
 *
 * Resolves the two store paths once per session, reads the notes, and keeps them
 * in memory so the injected context and the tool read a consistent view. That
 * cache is validated against a per-store file stamp before every read, so an
 * external edit lands without a restart. The project store is loaded and written
 * only while the project is trusted.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { fileStamp, sameStamp, type FileStamp } from "../../lib/core/files.ts";
import { sanitizeLine } from "../../lib/core/text.ts";
import { DEFAULT_MEMORY_CONFIG, type MemoryConfig } from "./config.ts";
import { noteProblemText, type MemoryEntries, scopeLabel } from "./format.ts";
import { findNote, type NoteLine, type NoteProblem, noteProblems, parseNoteLines } from "./record.ts";
import { MAX_ENTRY_CHARS } from "./schema.ts";
import {
	type AddInput,
	appendMemoryNote,
	applyClear,
	applyForget,
	applyMerge,
	applyUpdate,
	mutateMemoryFile,
	readMemoryFile,
	resolveMemoryPaths,
	type MemoryPaths,
} from "./store.ts";
import {
	MEMORY_SCOPES,
	type ChangedBelief,
	type MemoryKind,
	type MemoryNote,
	type MemoryScope,
	type NoteStamp,
	type SupersededNote,
} from "./types.ts";

interface MemoryRefreshResult {
	/** Scopes whose on-disk content differed and was re-read. */
	changed: MemoryScope[];
	/** Joinable read errors; the affected scope kept its previous entries. */
	warning?: string;
}

/** What an `add` did: whether it wrote, the duplicate it found, and the value it replaced. */
interface AddResult {
	changed: boolean;
	existing?: string;
	superseded?: SupersededNote;
	note?: MemoryNote;
}

/** Outcome of a scope move: whether the source lost the note, and a target match. */
export interface MoveResult {
	moved: boolean;
	/** The note the target store already had, when it matched as a near-duplicate. */
	existing?: string;
}

/** What a write carries besides the note: the belief it names, and how long a `status` lives. */
export interface WriteInput {
	text: string;
	key?: string;
	kind?: MemoryKind;
	ttlDays?: number;
}

/** What an `update` changes: the new value, and any field it moves. */
export interface UpdatePatch {
	to: string;
	kind?: MemoryKind;
	ttlDays?: number;
}

/** An expired note with the store it sits in, for a prune that must name both. */
export interface ExpiredNote {
	scope: MemoryScope;
	note: MemoryNote;
}

export interface MemoryRuntime {
	/** Resolve paths and load notes for a session; returns a warning message, if any. */
	load(cwd: string, trusted: boolean): Promise<string | undefined>;
	/** The load this session started, for a reader that must see the notes rather than an empty store. */
	ready(): Promise<void>;
	/** Replace the recall config (loaded per session). */
	setConfig(config: MemoryConfig): void;
	config(): MemoryConfig;
	paths(): MemoryPaths | undefined;
	trusted(): boolean;
	/** Copies of the current notes, refreshed from disk first, safe to hold. */
	entries(): MemoryEntries;
	/**
	 * The notes a write through the tool could not have produced, per store: over the
	 * per-note character cap, each with the line it sits on and its length.
	 */
	problems(): Record<MemoryScope, NoteProblem[]>;
	/** The label this pane's writes carry, or `undefined` when it mints no trailer at all. */
	stampLabel(): string | undefined;
	/** The clock this session reads, so a report's age and a note's expiry agree with a test. */
	now(): number;
	/** Re-read any store whose file changed on disk; never throws. */
	refresh(): MemoryRefreshResult;
	/** Beliefs a peer reasserted since this session last looked; each one is reported once. */
	changedBeliefs(): ChangedBelief[];
	/** Read one store's raw text, for `/memory edit`. */
	raw(scope: MemoryScope): string;
	/** Replace one store's raw text, for `/memory edit`. */
	write(scope: MemoryScope, content: string): Promise<void>;
	/** Add a note, or supersede the value a live key already holds. */
	add(scope: MemoryScope, input: WriteInput): Promise<AddResult>;
	/**
	 * The label this session's writes are stamped with, resolved when the session starts.
	 * A promise, because the bus record is read rather than assumed: a write waits for it and
	 * an unresolved or failing one writes an unattributed note rather than inventing a name.
	 */
	setActor(actor: Promise<string | undefined> | string | undefined): void;
	update(scope: MemoryScope, from: string, patch: UpdatePatch): Promise<MemoryNote | undefined>;
	forget(scope: MemoryScope, entry: string): Promise<boolean>;
	/** Notes in both stores whose `expires` has passed: what `/memory prune` removes. */
	expired(): ExpiredNote[];
	clear(scope: MemoryScope): Promise<boolean>;
	/** File size of each store in bytes; `undefined` when it was not read. */
	sizes(): Record<MemoryScope, number | undefined>;
	/** Merge two notes in `scope` into one, in a single write. */
	merge(scope: MemoryScope, first: string, second: string, merged: string): Promise<MemoryNote | undefined>;
	/**
	 * Move a note from one scope to the other: written to the target first, then
	 * removed from the source, so a failure between the two leaves a duplicate
	 * rather than losing the note.
	 */
	move(from: MemoryScope, to: MemoryScope, entry: string): Promise<MoveResult>;
	/** Drop cached state on shutdown. */
	reset(): void;
}

/** What the runtime needs beyond the host: a clock, so a stamp's moment is a test's to drive. */
export interface MemoryRuntimeOptions {
	now?: () => number;
}

export function createMemoryRuntime(pi: Pick<ExtensionAPI, "exec">, options: MemoryRuntimeOptions = {}): MemoryRuntime {
	const now = options.now ?? Date.now;
	let paths: MemoryPaths | undefined;
	let config: MemoryConfig = DEFAULT_MEMORY_CONFIG;
	let trusted = false;
	let entries: MemoryEntries = { project: [], global: [] };
	let problems: Record<MemoryScope, NoteProblem[]> = { project: [], global: [] };
	let stamps: Record<MemoryScope, FileStamp | undefined> = { project: undefined, global: undefined };
	/** Bumped by `reset`, so a store read that was in flight when the session ended is abandoned. */
	let generation = 0;
	/** The label this session's writes carry; unresolved until `setActor` lands. */
	let actor: Promise<string | undefined> = Promise.resolve(undefined);
	/** The same label once it resolved, for a report that cannot await one. */
	let actorLabel: string | undefined;
	/** The assertion each belief carried when this session last looked, by key. */
	let seen = new Map<string, string>();
	/** Beliefs a peer reasserted, waiting to be named in the next block. */
	let moved: ChangedBelief[] = [];

	const pathFor = (scope: MemoryScope): string => {
		if (!paths) throw new Error("memory is not initialized yet.");
		return scope === "global" ? paths.global : paths.project;
	};

	const requireTrusted = (scope: MemoryScope): void => {
		if (scope === "project" && !trusted) {
			throw new Error(`Project memory is unavailable for an untrusted project; use scope "${scopeLabel("global")}".`);
		}
	};

	const setEntries = (scope: MemoryScope, next: MemoryNote[]): void => {
		entries = { ...entries, [scope]: next };
	};

	/**
	 * What a write says beside the note: who asserted it, and when.
	 *
	 * The label is the session's, not the model's, so a write can be attributed without asking
	 * the caller. The moment is always minted: recall orders by it, and a note's age is what
	 * tells a reader whether a status predates the thing it describes. A label nobody resolved
	 * leaves only the moment, which reads as unattributed.
	 */
	const stamp = async (): Promise<NoteStamp> => {
		const by = sanitizeLine((await actor.catch(() => undefined)) ?? "");
		const at = new Date(now()).toISOString();
		return by === "" ? { at } : { by, at };
	};

	/** The instant a `status` written under this call stops being recalled. */
	const expiresFor = (kind: MemoryKind | undefined, at: string, ttlDays: number | undefined): string | undefined => {
		if (kind !== "status") return undefined;
		const days = ttlDays ?? config.statusTtlDays;
		return new Date(Date.parse(at) + days * 86_400_000).toISOString();
	};

	const stampOf = (scope: MemoryScope): FileStamp | undefined => {
		try {
			return fileStamp(pathFor(scope));
		} catch {
			return undefined;
		}
	};

	/** Adopt freshly read notes and record the stamp they were read at, so a
	 * self-write is not mistaken for an external change. */
	const commit = (scope: MemoryScope, next: MemoryNote[], found?: NoteProblem[]): void => {
		setEntries(scope, next);
		problems = { ...problems, [scope]: found ?? problemsOfFile(scope) };
		stamps = { ...stamps, [scope]: stampOf(scope) };
	};

	/** The over-cap notes in a store as its file now reads; an unreadable one reports none. */
	const problemsOfFile = (scope: MemoryScope): NoteProblem[] => {
		try {
			return noteProblems(parseNoteLines(readMemoryFile(pathFor(scope))), MAX_ENTRY_CHARS);
		} catch {
			return [];
		}
	};

	/**
	 * The over-cap notes as one warning sentence: three named, then a count.
	 *
	 * Three, because the note a person acts on is rare and the sentence is long by design
	 * (it names the line, the length and the two commands that fix it); a store that broke
	 * the cap twenty times still says so without spending the context the cap protects.
	 */
	const problemsWarning = (found: Record<MemoryScope, NoteProblem[]>): string => {
		const sentences: string[] = [];
		for (const scope of MEMORY_SCOPES) {
			for (const problem of found[scope]) sentences.push(noteProblemText(scope, problem, MAX_ENTRY_CHARS));
		}
		if (sentences.length === 0) return "";
		const named = sentences.slice(0, 3);
		if (sentences.length > 3) named.push(`(+${sentences.length - 3} more)`);
		return named.join("; ");
	};

	/**
	 * What each belief in the project store says now, by key.
	 *
	 * The value is the assertion *and* the text it asserts: two writes in one millisecond carry
	 * the same moment, and a belief that changed hands in that millisecond is still a change.
	 */
	const beliefSnapshot = (): Map<string, string> => {
		const snapshot = new Map<string, string>();
		for (const note of entries.project) {
			if (note.key !== undefined) snapshot.set(note.key, `${note.at ?? ""}|${note.text}`);
		}
		return snapshot;
	};

	/**
	 * Record that this session asserted a belief, so its own write is never news to it.
	 *
	 * The value is the assertion **as stored**, read back from what the write committed: the store
	 * mints `at`, and a supersede keeps the label the note already carried, so a mark built from
	 * the composed note can differ from the row by a millisecond or a name — the mismatch that used
	 * to report a pane its own write. Only the project store is tracked, because it is the one panes
	 * share; a loose note has no key to track.
	 */
	const markWritten = (scope: MemoryScope, note: MemoryNote | undefined): void => {
		if (scope !== "project" || note?.key === undefined) return;
		const stored = entries.project.find((candidate) => candidate.key === note.key);
		if (stored?.key !== undefined) seen.set(stored.key, `${stored.at ?? ""}|${stored.text}`);
	};

	const refresh = (): MemoryRefreshResult => {
		const changed: MemoryScope[] = [];
		const warnings: string[] = [];
		if (!paths) return { changed };
		for (const scope of MEMORY_SCOPES) {
			if (scope === "project" && !trusted) {
				// Never cache a stamp for a store we are not allowed to read.
				stamps = { ...stamps, project: undefined };
				continue;
			}
			const stamp = stampOf(scope);
			if (sameStamp(stamp, stamps[scope])) continue;
			try {
				const lines = parseNoteLines(readMemoryFile(pathFor(scope)));
				commit(
					scope,
					lines.map((entry) => entry.note),
					noteProblems(lines, MAX_ENTRY_CHARS),
				);
				changed.push(scope);
			} catch (error) {
				// Keep the last good view and its stamp, so the next read retries.
				warnings.push(error instanceof Error ? error.message : String(error));
			}
		}
		const warning = [warnings.join(" "), problemsWarning(problems)].filter((part) => part !== "").join(" ");
		return warning === "" ? { changed } : { changed, warning };
	};

	/**
	 * The session's store read, started by `load` and awaited by `ready`.
	 *
	 * Kept here rather than in a shared helper: `lib/` would cost every entrypoint a static
	 * module evaluation, and this promise is worth four lines beside the state it guards.
	 */
	let reading: Promise<string | undefined> = Promise.resolve(undefined);

	async function readStores(cwd: string, isTrusted: boolean): Promise<string | undefined> {
		const mine = generation;
		trusted = isTrusted;
		const resolved = await resolveMemoryPaths(pi, cwd);
		// A shutdown reset the view while this read was waiting: nothing from the ended session
		// may land after it, which is why shutdown no longer waits for the read (see index.ts).
		if (mine !== generation) return undefined;
		paths = resolved;
		const warnings: string[] = [];
		const read = (scope: MemoryScope): NoteLine[] => {
			const path = scope === "global" ? resolved.global : resolved.project;
			try {
				return parseNoteLines(readMemoryFile(path));
			} catch (error) {
				warnings.push(error instanceof Error ? error.message : String(error));
				return [];
			}
		};
		const globalLines = read("global");
		const projectLines = trusted ? read("project") : [];
		entries = {
			global: globalLines.map((entry) => entry.note),
			project: projectLines.map((entry) => entry.note),
		};
		problems = {
			global: noteProblems(globalLines, MAX_ENTRY_CHARS),
			project: noteProblems(projectLines, MAX_ENTRY_CHARS),
		};
		stamps = { project: trusted ? stampOf("project") : undefined, global: stampOf("global") };
		// What this session starts from is what it has seen: a peer's later assertion is news.
		seen = beliefSnapshot();
		moved = [];
		const warning = [warnings.join(" "), problemsWarning(problems)].filter((part) => part !== "").join(" ");
		return warning === "" ? undefined : warning;
	}

	return {
		/** Started, not awaited: the first reader waits through `ready`. */
		load: (cwd, isTrusted) => {
			reading = readStores(cwd, isTrusted);
			reading.catch(() => {});
			return reading;
		},
		ready: () => reading.then(() => undefined),
		setActor: (next) => {
			actor = Promise.resolve(next);
			void actor
				.then((value) => {
					const label = sanitizeLine(value ?? "");
					actorLabel = label === "" ? undefined : label;
				})
				.catch(() => undefined);
		},
		setConfig: (next) => {
			config = next;
		},
		config: () => config,
		paths: () => paths,
		sizes: () => {
			// A store we may not read reports no size, the same way `refresh` refuses
			// to cache a stamp for it.
			return {
				project: trusted ? stampOf("project")?.size : undefined,
				global: stampOf("global")?.size,
			};
		},
		trusted: () => trusted,
		now,
		entries: () => {
			refresh();
			// A copy of the array *and* of each note: a caller that edits what it was handed
			// cannot reach the cache, and the trailer is part of what it could edit.
			return {
				project: entries.project.map((note) => ({ ...note })),
				global: entries.global.map((note) => ({ ...note })),
			};
		},
		problems: () => ({ project: [...problems.project], global: [...problems.global] }),
		stampLabel: () => actorLabel,
		refresh,
		changedBeliefs: () => {
			refresh();
			const fresh = beliefSnapshot();
			const me = actorLabel;
			for (const [key, assertion] of fresh) {
				// A belief that appeared is not one that moved: the block already carries its line, so
				// naming it as a peer's reassertion would report the reader's own news back at it.
				if (!seen.has(key)) continue;
				if (seen.get(key) === assertion) continue;
				const note = entries.project.find((candidate) => candidate.key === key);
				if (note === undefined || note.by === me) continue;
				moved.push({
					key,
					...(note.by === undefined ? {} : { by: note.by }),
					...(note.at === undefined ? {} : { at: note.at }),
				});
			}
			seen = fresh;
			const answer = moved;
			moved = [];
			return answer;
		},
		raw: (scope) => readMemoryFile(pathFor(scope)),
		async write(scope, content) {
			requireTrusted(scope);
			await mutateMemoryFile(pathFor(scope), () => ({ content, changed: true }));
			commit(
				scope,
				parseNoteLines(content).map((entry) => entry.note),
			);
		},
		async add(scope, input) {
			requireTrusted(scope);
			const written = await stamp();
			const at = written.at ?? new Date(now()).toISOString();
			const note: AddInput = {
				text: input.text,
				...(input.key === undefined ? {} : { key: input.key }),
				...(input.kind === undefined ? {} : { kind: input.kind }),
			};
			const expires = expiresFor(input.kind ?? "fact", at, input.ttlDays);
			if (expires !== undefined) note.expires = expires;
			const result = await appendMemoryNote(pathFor(scope), note, written);
			commit(scope, result.entries);
			markWritten(scope, result.note);
			return result;
		},
		async forget(scope, entry) {
			requireTrusted(scope);
			const result = await mutateMemoryFile(pathFor(scope), (content) => applyForget(content, entry));
			commit(scope, result.entries);
			return result.changed;
		},
		async update(scope, from, patch) {
			requireTrusted(scope);
			const written = await stamp();
			const at = written.at ?? new Date(now()).toISOString();
			const existing = entries[scope].find((note) => note.key === from || note.id === from || note.text === from);
			const kind = patch.kind ?? existing?.kind;
			const expires = expiresFor(kind, at, patch.ttlDays);
			const result = await mutateMemoryFile(pathFor(scope), (content) =>
				applyUpdate(
					content,
					from,
					{ to: patch.to, ...(kind === undefined ? {} : { kind }), ...(expires === undefined ? {} : { expires }) },
					written,
				),
			);
			commit(scope, result.entries);
			if (result.changed) markWritten(scope, result.note);
			return result.changed ? result.note : undefined;
		},
		async clear(scope) {
			requireTrusted(scope);
			const result = await mutateMemoryFile(pathFor(scope), applyClear);
			commit(scope, result.entries);
			return result.changed;
		},
		async merge(scope, first, second, merged) {
			requireTrusted(scope);
			const written = await stamp();
			const result = await mutateMemoryFile(pathFor(scope), (content) =>
				applyMerge(content, first, second, merged, written),
			);
			commit(scope, result.entries);
			if (result.changed) markWritten(scope, result.note);
			return result.changed ? result.note : undefined;
		},
		expired: () => {
			refresh();
			const at = now();
			const found: ExpiredNote[] = [];
			for (const scope of MEMORY_SCOPES) {
				for (const note of entries[scope]) {
					if (note.expires !== undefined && Date.parse(note.expires) <= at) found.push({ scope, note });
				}
			}
			return found;
		},
		async move(from, to, entry) {
			if (from === to) throw new Error(`The note is already in ${scopeLabel(from)} memory.`);
			// Refuse before any write: an untrusted target, or a note that is not in the
			// source, must leave both stores exactly as they were.
			requireTrusted(to);
			// `entries()` refreshes both stores from disk first, so the check is against
			// what is on disk now, not the cache a previous call left behind.
			const note = findNote(this.entries()[from], entry);
			if (note === undefined) {
				throw new Error(`No ${scopeLabel(from)} memory note matches "${entry}".`);
			}
			// Target first: the one failure possible across two files then leaves the note
			// in both scopes, where `/memory doctor` reports it and `m` merges it, instead of
			// deleting the only copy. The record keeps its key, so the target supersedes the
			// belief it already held and says which value it replaced.
			const added = await this.add(to, {
				text: note.text,
				...(note.key === undefined ? {} : { key: note.key }),
				...(note.kind === undefined ? {} : { kind: note.kind }),
			});
			const selector = note.id ?? note.key ?? note.text;
			const moved = await this.forget(from, selector);
			return added.existing === undefined ? { moved } : { moved, existing: added.existing };
		},
		reset: () => {
			generation += 1;
			paths = undefined;
			config = DEFAULT_MEMORY_CONFIG;
			trusted = false;
			entries = { project: [], global: [] };
			problems = { project: [], global: [] };
			stamps = { project: undefined, global: undefined };
			actor = Promise.resolve(undefined);
			actorLabel = undefined;
			seen = new Map();
			moved = [];
		},
	};
}
