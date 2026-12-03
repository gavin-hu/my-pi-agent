/**
 * What a document on the bus may be: a session's record, a claim, and the guards a reader holds a
 * file to.
 *
 * The record is untrusted when it comes back off disk — half-written by a process that died, edited
 * by hand, or left by an older version — so `parseSessionRecord` is the shape every read is held to
 * and `roster.ts`'s reader maps an older shape onto this one. Required and optional are a
 * distinction with a consequence: the required fields are what make a file a record at all, and
 * everything optional is read field by field (`watchingOf`, `seenOf`), never as a reason to drop
 * the record.
 *
 * Value-only: a parser answers a record or `undefined`, and no reader here opens a file.
 */

import { MAX_DETAIL_KEYS, type SessionDetails } from "./details.ts";
import { isWatchMode, watchingOf, type WatchMode } from "./mail.ts";

/** The mode a session was started in, as the protocol's own one list. */
export type SessionMode = "tui" | "rpc" | "json" | "print" | "unknown";

/**
 * One registered Pi session, as the file layer reads and writes it.
 *
 * It lives here rather than in the bus because the **guard** has to: `lib/` may not import an
 * extension, and a document's shape and the test that accepts it are one idea. `types.ts`
 * re-exports it, the way it already re-exports `BusMessage` from `session-mail.ts`.
 *
 * Required and optional are a distinction with a consequence: the required fields are what make a
 * file a record at all, and one missing means this build did not write it. Everything optional is
 * read field by field (`watchingOf`, `seenOf`), never as a reason to drop the record.
 */
export interface SessionRecord {
	id: string;
	label: string;
	pid: number;
	/**
	 * The machine that wrote this record.
	 *
	 * A bus directory can live where a sync client replicates it, so a record read here may be the
	 * other machine's: this is what tells them apart, and what stops a stranger's pid being read as
	 * a local process. Absent is a record an older build wrote, which is always this machine's.
	 */
	host?: string;
	/**
	 * That process's start time, when the host can name one.
	 *
	 * It is what tells the record's process apart from an unrelated one that has since been given
	 * the same pid, so `gone` does not have to wait for the heartbeat to age. Absent on a platform
	 * without `ps`, and on a record written before this existed.
	 */
	startToken?: string;
	/** Working directory of the session; the worktree root when there is one. */
	cwd: string;
	/** Repository root the session belongs to, for relative claims. */
	repoRoot: string;
	/** The mode the session was started in. */
	mode: SessionMode;
	startedAt: number;
	lastSeen: number;
	/**
	 * When this session began the turn it is in, absent outside one.
	 *
	 * The heartbeat says whether a session is there; this says whether it is busy, which is the
	 * other half of a teammate's row. Written on both edges of a run rather than on the heartbeat,
	 * so it does not lag the turn it describes — and read only beside a fresh heartbeat, because a
	 * process that died mid-turn left the stamp behind.
	 */
	turnAt?: number;
	/** The watch this session asked for, in one word — the statement, written on every join. */
	watch?: WatchMode;
	/**
	 * The same mode as the pair a peer reads, derived on every write.
	 *
	 * `armed: false` means the session is on the bus but no watch will wake it, which is the honest
	 * answer for a peer deciding whether mail will reach it; absent is only a record written before
	 * this field existed. It is a rendering of `watch`, not a second fact, and the readers outside
	 * the extension take this shape.
	 */
	watching?: { armed: boolean; wake: boolean };
	/**
	 * The mail this session has been told about, by id — what a peer's unread count subtracts.
	 *
	 * A count of `N unread` is the mail a session has *not* been told about, so an announcement
	 * advances this and the number falls with no delete: `inbox` keeps sole ownership of removing
	 * a body. Pruned against the inbox on every poll, and on the heartbeat whether or not the watch
	 * is armed, so an id can outlive its file by one tick and no longer.
	 */
	seenMail?: string[];
	/** The extensions' half: one key per owner, stored here and never read here (#1098). */
	details?: SessionDetails;
}

/**
 * Who owns a record: the process that wrote it.
 *
 * A record belongs to a *pane* — one Pi process in one terminal — not to the transcript it was
 * filed under. The transcript is replaced inside a process by a `/new`, the extension runtime is
 * replaced inside it by a `/reload`, and neither is a different pane: the row's id, its name, its
 * claims and its inbox stay that process's. Only a process's death ends it.
 *
 * The three fields are the row's own, so a record already on disk needs no migration to answer
 * this: `pid` is required, and `host` and `startToken` are read when the build that wrote them
 * could name one. The bus writes them at a join and judges every later start by them.
 */
export interface Pane {
	pid: number;
	/** The machine that wrote the row; absent is a build that had one notion of "here". */
	host?: string;
	/** The process's start time, when the platform can answer it: the one fact a reused pid cannot fake. */
	startToken?: string;
}

/** The pane a record names as its own. */
export function paneOf(record: Pick<SessionRecord, "pid" | "host" | "startToken">): Pane {
	return {
		pid: record.pid,
		...(record.host === undefined ? {} : { host: record.host }),
		...(record.startToken === undefined ? {} : { startToken: record.startToken }),
	};
}

/**
 * Whether two panes are the same process — the question a start asks of a row before it adopts one.
 *
 * Three facts, and the two optional ones are evidence only where both sides can answer: a machine
 * names both rows it wrote, and a platform that cannot read a start time leaves it out. A side
 * with no evidence is not a difference, so an absent `host` or `startToken` is skipped rather than
 * failed — the pid still has to match, which is the same trust `unregister` puts in a row it is
 * about to remove. A host or a token that *is* present on both sides and differs is decisive: that
 * row is another process's, and adopting it would hand one pane another's mail, claims and card.
 */
export function samePane(left: Pane, right: Pane): boolean {
	if (left.pid !== right.pid) return false;
	if (left.host !== undefined && right.host !== undefined && left.host !== right.host) return false;
	return left.startToken === undefined || right.startToken === undefined || left.startToken === right.startToken;
}

/** One path claimed by one session. */
export interface ClaimRecord {
	path: string;
	owner: string;
	ownerLabel: string;
	at: number;
	/** The machine that made it, and what tells a foreign claim from one to hold someone to. */
	host?: string;
}

/**
 * One record, parsed: the required fields, then every optional one it can actually read.
 *
 * The required list is {@link SessionRecord}'s own non-optional fields — **not** a copy of what a
 * writer happens to emit. One writer has existed since #992, and it fixes *who* writes the file;
 * this says what a record has to carry to be one. That is why a field becoming required in
 * `SessionRecord` is a decision about every record already on disk: an older record without it
 * stops being a session here, and a session stops drawing on the page.
 *
 * An optional field of the wrong shape is **dropped**, never a reason to refuse the record. It is
 * dropped here rather than at each reader because a caller that had to remember would be a second
 * reader by another name — the two-policies failure this file exists to end. A returned record is
 * therefore well-typed whoever reads it.
 */
export function parseSessionRecord(value: unknown): SessionRecord | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const entry = value as Record<string, unknown>;
	const { id, label, pid, cwd, repoRoot, mode, startedAt, lastSeen } = entry;
	if (
		typeof id !== "string" ||
		typeof label !== "string" ||
		typeof pid !== "number" ||
		typeof cwd !== "string" ||
		typeof repoRoot !== "string" ||
		typeof mode !== "string" ||
		typeof startedAt !== "number" ||
		typeof lastSeen !== "number"
	) {
		return undefined;
	}
	const host = typeof entry.host === "string" ? entry.host : undefined;
	const startToken = typeof entry.startToken === "string" ? entry.startToken : undefined;
	const turnAt = typeof entry.turnAt === "number" && Number.isFinite(entry.turnAt) ? entry.turnAt : undefined;
	const watching = watchingOf(entry.watching);
	const seenMail = seenOf(entry.seenMail);
	// The extensions' block: a plain object of one key to MAX_DETAIL_KEYS, or no block at all. Its
	// contents are its owner's to read, so nothing here asks what a value means (#1098).
	const raw = entry.details;
	const block =
		typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : undefined;
	const keys = block === undefined ? [] : Object.keys(block);
	const details = keys.length > 0 && keys.length <= MAX_DETAIL_KEYS ? block : undefined;
	const watch = isWatchMode(entry.watch) ? entry.watch : undefined;
	return {
		id,
		label,
		pid,
		cwd,
		repoRoot,
		mode: mode as SessionMode,
		startedAt,
		lastSeen,
		...(host === undefined ? {} : { host }),
		...(startToken === undefined ? {} : { startToken }),
		...(turnAt === undefined ? {} : { turnAt }),
		...(watch === undefined ? {} : { watch }),
		...(watching === undefined ? {} : { watching }),
		...(seenMail === undefined ? {} : { seenMail }),
		...(details === undefined ? {} : { details }),
	};
}

/** One claim, parsed the same way: four fields required, the machine dropped when it is not one. */
export function parseClaimRecord(value: unknown): ClaimRecord | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const entry = value as Record<string, unknown>;
	const { path, owner, ownerLabel, at } = entry;
	if (
		typeof path !== "string" ||
		typeof owner !== "string" ||
		typeof ownerLabel !== "string" ||
		typeof at !== "number"
	) {
		return undefined;
	}
	return { path, owner, ownerLabel, at, ...(typeof entry.host === "string" ? { host: entry.host } : {}) };
}

/**
 * Claims as a reader draws them: each ownerLabel is the label its owner's record holds now,
 * falling back to the one the claim captured when no record names that id — the offline reader's
 * only name, which is why the file keeps it.
 */
export function claimsWithLiveLabels<T extends { owner: string; ownerLabel: string }>(
	claims: readonly T[],
	records: readonly Pick<SessionRecord, "id" | "label">[],
): T[] {
	const labels = new Map(records.map((record) => [record.id, record.label]));
	return claims.map((claim) => {
		const label = labels.get(claim.owner);
		return label === undefined || label === claim.ownerLabel ? claim : { ...claim, ownerLabel: label };
	});
}

/**
 * The mail ids a record says its session was told about, read only when they are ids.
 *
 * A malformed cursor costs the cursor and not the row, the rule {@link watchingOf} follows.
 */
export function seenOf(value: unknown): string[] | undefined {
	if (!Array.isArray(value)) return undefined;
	return value.every((id): id is string => typeof id === "string") ? value : undefined;
}
