/**
 * Shared types for the memory extension.
 *
 * Memory is kept outside the session branch as human-editable markdown, so it
 * survives `/new`, `/resume`, and `/tree`. A note is one bullet line, scoped
 * `global` (every project) or `project` (the current repository), and it carries
 * a handle (`id`), an optional `key` that makes it one live value among many, and
 * a `kind` that decides where recall puts it.
 */

export const MEMORY_SCOPES = ["project", "global"] as const;

export type MemoryScope = (typeof MEMORY_SCOPES)[number];

/** What a call did, used by the result schema, details, and transcript renderer. */
export const MEMORY_ACTIONS = ["add", "update", "forget", "merge", "list"] as const;

export type MemoryAction = (typeof MEMORY_ACTIONS)[number];

/**
 * How much a note is worth when the injection budget runs out.
 *
 * `policy` is a rule that must not be lost to a cap, `fact` is durable knowledge, and
 * `status` is a fact with a shelf life — a state of the tree that expires. Absent reads
 * as `fact`, which is what a note from an older build is.
 */
export const MEMORY_KINDS = ["policy", "fact", "status"] as const;

export type MemoryKind = (typeof MEMORY_KINDS)[number];

/**
 * One note: what it says, which record it is, and who asserted it and when.
 *
 * The **text** is what a reader sees, but it is no longer the note's identity: `id` is
 * minted on the first write and never changes, `key` names the belief a note is the
 * current value of, and `update`/`forget`/`merge` accept any of the three. A line from
 * an older build, or one written by hand, has no `id` until something rewrites it.
 */
export interface MemoryNote {
	text: string;
	/** Six lower-case hex, minted on first write; absent on a line nothing has rewritten. */
	id?: string;
	/** The belief this note is the live value of, one per scope; absent on a loose note. */
	key?: string;
	/** Where recall puts it; absent reads as `fact`. */
	kind?: MemoryKind;
	/** Absolute instant a `status` stops being injected; absent means it does not expire. */
	expires?: string;
	/** The session label that wrote it; absent for a note from before attribution, or by hand. */
	by?: string;
	/** When it was written, ISO-8601; absent with `by`. */
	at?: string;
}

/** What a write knows about the session making it. */
export interface NoteStamp {
	by?: string;
	at?: string;
}

/** `[jack] the note`, or the bare text for one nobody is named on. */
export function noteLabel(note: MemoryNote): string {
	return note.by === undefined ? note.text : `[${note.by}] ${note.text}`;
}

/** Custom-message type for the hidden injected memory context. */
export const MEMORY_CONTEXT_TYPE = "memory-context";

/** A belief a peer reasserted while this session was running: what moved, and who moved it. */
export interface ChangedBelief {
	key: string;
	by?: string;
	at?: string;
}

/** The note a write replaced, when it landed on a key that already held a value. */
export interface SupersededNote {
	id?: string;
	key: string;
	text: string;
	by?: string;
}

/** Notes read from both stores, as runtime and recall pass them around. */
export interface MemoryEntries {
	project: MemoryNote[];
	global: MemoryNote[];
}

/**
 * The fields each action reads.
 *
 * The parameters are one flat object, so every field is published to every action at once and
 * only this table stops one reaching an action that would drop it. `scope` is here for all five
 * because `list` is scoped too — it is the store the listing reads, not only the one a write
 * touches. `lib/stray-fields.ts` words the refusal, and `../action-fields.test.ts` holds the
 * other direction so a published field cannot go unclaimed.
 */
export const ACTION_FIELDS: Record<MemoryAction, readonly string[]> = {
	add: ["scope", "note", "key", "kind", "ttl"],
	update: ["scope", "text", "to", "kind", "ttl"],
	forget: ["scope", "text"],
	merge: ["scope", "first", "second", "merged"],
	list: ["scope"],
};
