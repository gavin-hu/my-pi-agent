/**
 * The bus store's ports: the store, and the two families the store composes.
 *
 * Each implementation module imports this leaf and the store imports the types back; keeping
 * these interfaces here lets the three depend on the contract without guarding each other.
 */

import type { HostIdentity, HostRecord } from "../../session/hosts.ts";
import type { BusMessage } from "../../session/mail.ts";
import type {
	ClaimConflict,
	ClaimRecord,
	DeliveryFailure,
	DiscardResult,
	InboxPeek,
	LapsedClaims,
	PeekOptions,
	SessionRecord,
} from "../types.ts";

/** The record layer's one thunk, which `store.ts` owns: implementations defer no module of their own. */
export type RecordTypes = () => Promise<typeof import("../../session/records.ts")>;

export interface BusStore {
	readonly dir: string;
	ensure(): Promise<void>;
	/**
	 * Write a session's row, creating it.
	 *
	 * The join is this call's one caller (`register`): a row's existence *is* a membership, so every
	 * other write replaces one the bus already holds ({@link replaceSession}).
	 */
	writeSession(record: SessionRecord): Promise<void>;
	/**
	 * Replace a row the bus already holds, and answer whether it still held one.
	 *
	 * The beat's write, and every door's: a row a peer's prune took is a membership that ended, and its
	 * claims and its inbox's grace went with it — so a write in flight must not put the row back
	 * without them. One `stat` is the presence read, and a create is `writeSession`'s.
	 */
	replaceSession(record: SessionRecord): Promise<boolean>;
	sessions(): Promise<SessionRecord[]>;
	/** One session's record, or undefined when it is not on disk. */
	session(id: string): Promise<SessionRecord | undefined>;
	removeSession(id: string): Promise<void>;
	writeMessage(target: string, message: BusMessage): Promise<void>;
	/**
	 * Write one message for each recipient, and answer with those written and those a
	 * file could not be made for.
	 *
	 * A send is one file per inbox, not one transaction over several, so a failure part-way
	 * through leaves the recipients before it holding the message. Nothing here can make the
	 * set atomic — splitting the report from the write is the point — so the caller decides
	 * what a partial delivery means.
	 */
	writeTo(
		recipients: readonly { id: string; label: string }[],
		fields: Omit<BusMessage, "to" | "toLabel">,
	): Promise<{ delivered: string[]; failed: DeliveryFailure[] }>;
	/**
	 * Read up to `limit` messages from a recipient's inbox, skipping the ids the caller already has and
	 * keeping every file, with every id still unread.
	 *
	 * `after` names the message the last page ended on, so a backlog is reachable a page at a time. A
	 * cursor the inbox does not hold is not refused: `resumeFrom` is tried next, and the answer says which.
	 */
	peek(id: string, options: PeekOptions): Promise<InboxPeek>;
	/**
	 * Remove the mail `ids` name from this session's inbox and the inboxes no record holds, and name
	 * what stayed: another record's copy stays where its reader can return it.
	 */
	discard(input: { ids: readonly string[]; own?: string }): Promise<DiscardResult>;
	/** End the copies of an ask this session sent that no live record can read; the rest are named. */
	withdrawAsk(input: { id: string; from: string; live: ReadonlySet<string> }): Promise<DiscardResult>;
	claims(): Promise<ClaimRecord[]>;
	/** Every machine that has written here, this one included. */
	hosts(): Promise<HostRecord[]>;
	/**
	 * Refresh this machine's own entry, creating it once.
	 *
	 * `publishNew` is the create, so two sessions starting at once agree on one file; after that the
	 * write is an ordinary atomic replacement of a file only this machine writes.
	 */
	writeHost(identity: HostIdentity, at: number): Promise<void>;
	claimAll(
		paths: readonly string[],
		owner: string,
		ownerLabel: string,
		at: number,
		/** Test seams: see {@link ClaimSeams}. */
		seams?: ClaimSeams,
	): Promise<{ claimed: string[]; conflicts: ClaimConflict[] }>;
	release(path: string, owner: string): Promise<boolean>;
	releaseAll(owner: string): Promise<string[]>;
	/**
	 * Move one owner's claims to another, without a moment when a path is unowned (#835).
	 *
	 * `release` then `claim` is two passes with a gap, and a third claimer wins it. Each path is
	 * replaced in one step ({@link replaceJson}), and a path this owner does not hold comes back in
	 * `notHeld` — a transfer moves claims that exist, never one nobody made.
	 */
	transfer(
		paths: readonly string[],
		from: string,
		to: string,
		toLabel: string,
		at: number,
		/** Test seams: see {@link ClaimSeams}. */
		seams?: ClaimSeams,
	): Promise<{ moved: string[]; notHeld: string[] }>;
	/**
	 * Remove the records the TTL has taken and the temp files a crashed writer left, and answer the claims
	 * it took. Cheap by design — two small directory reads — because an action runs it; the mail a death
	 * leaves behind is the sweep's.
	 */
	pruneRecords(input: {
		now: number;
		/** The sessions known to be live when the caller read the bus. */
		activeIds: ReadonlySet<string>;
		/**
		 * Records whose process the caller found gone: they keep their row until their
		 * heartbeat ages out, and own no path and no mail in the meantime.
		 */
		goneIds?: ReadonlySet<string>;
		sessionTtlMs: number;
	}): Promise<LapsedClaims>;
	/**
	 * Remove the mail past its TTL from this session's inbox and from every inbox no record holds.
	 *
	 * The one call here whose cost grows with the mail on the bus, so it is spent on a clock: the heartbeat
	 * calls it every ten seconds with its own inbox, {@link sweepStanding} a minute apart with no `own` at
	 * all, and an inbox a live record holds is that session's to sweep — the ledger's "unheld" rule, so no
	 * session walks a peer's mail while mail nobody owns finds its way out.
	 */
	pruneMail(input: { now: number; ttl?: MailTtl; own?: string }): Promise<void>;
	/**
	 * The standing walk: {@link pruneMail} with no `own`, at most once a minute, from the door a pane that
	 * never joined passes: mail whose reader is gone ages out on a bus nobody is beating.
	 */
	sweepStanding(input: { now: number; ttl?: MailTtl }): Promise<void>;
	/** End the notes a read told, when the section clears on read: `mail-store.ts` decides which kinds. */
	clearTold(input: { ids: readonly string[]; own: string }): Promise<readonly string[]>;
}

/**
 * The two ages a sweep spends, in milliseconds: the message TTL, and the grace mail gets after the
 * record that could read it dies.
 *
 * Both optional, because a caller states only what it overrides: the store fills the rest from the
 * section a start read, and the constants are the last answer — so the order is stated once, in the
 * sweep that spends them.
 */
export interface MailTtl {
	messageTtlMs?: number;
	unheldTtlMs?: number;
}

/** The seam a claim batch offers a suite: where inside the batch a rival can be put. */
export interface ClaimSeams {
	/**
	 * Runs once, after the pre-check and before the first publish.
	 *
	 * The one place a suite can put a rival batch in the window the pre-check cannot see: a batch
	 * that is still checking has published nothing, so nothing tells the rival to stop.
	 */
	afterCheck?: () => Promise<void>;
	/** Runs after each path is published: the window between two creates of one batch. */
	afterClaim?: (path: string) => Promise<void>;
	/** Runs after each path a {@link BusStore.transfer} moved: the window between two moves. */
	afterMove?: (path: string) => Promise<void>;
}

/** The half of the store that owns the inboxes. */
export type MailStore = Pick<BusStore, "peek"> & {
	/**
	 * End the mail past its TTL, in this session's inbox and in the ones no record holds — with the
	 * held inboxes given, because the records are the store's to read and this module never loads it.
	 *
	 * Two ages and two instants: a message ends a `ttl.messageTtlMs` after it landed, and — in an inbox
	 * whose record has died — a note ends `ttl.unheldTtlMs` after that death, which the caller reads
	 * from the inbox's marker.
	 *
	 * `own` is the inbox this session reads, absent for a pane that never joined: that caller is on no
	 * record's behalf, so the copies nobody holds are the whole of what its walk may end.
	 */
	pruneMail(
		input: { now: number; ttl: { messageTtlMs: number; unheldTtlMs: number }; own?: string },
		held: ReadonlySet<string>,
	): Promise<void>;
	/**
	 * Remove the mail `ids` name from this session's inbox and from the inboxes no record holds — with
	 * the holders given, because the records are the store's to read and this module never loads
	 * `store.ts`.
	 *
	 * `own` is the inbox this session reads, absent for a pane that has only read the bus: it has no
	 * mail of its own to clear, and the copies nobody holds are not a member's to be unable to end.
	 */
	discard(input: { ids: readonly string[]; own?: string }, held: ReadonlyMap<string, string>): Promise<DiscardResult>;
	/**
	 * End the notes a read told: a `message` and an `event` in this inbox, and nothing else.
	 *
	 * An `ask` is a debt a peer still expects an answer to and a `handoff` is work, so both outlive the
	 * read — the rule `expired` applies to the grace, applied here to a clearing. A file this build cannot
	 * parse is left for the same reason `walk` names it rather than eating it. `own` is the reader's own
	 * inbox, so no peer's copy is reachable, and the ids it answers are the ones it ended.
	 */
	clear(input: { ids: readonly string[]; own: string }): Promise<readonly string[]>;
	/**
	 * End the copies of one ask that no live record can read: the sender's own door.
	 *
	 * A reply is a file in the asker's inbox, so a copy held by a session the bus has pruned can never
	 * be answered — that is the copy this takes. A copy a live record holds is left exactly where it is
	 * and handed back with its holder's label, because that session may still read it. The asker is
	 * checked here, on the file, rather than by the caller: a copy this session did not send is refused
	 * before anything is removed, and the refusal is the sentence.
	 */
	withdrawAsk(
		input: { id: string; from: string; live: ReadonlySet<string> },
		held: ReadonlyMap<string, string>,
	): Promise<DiscardResult>;
};

/** The half of the store that owns the claims. */
export interface ClaimsStore {
	/** Every claim on this bus, in path order. */
	claims(): Promise<ClaimRecord[]>;
	/** Claim every path for one owner, or nothing, and name the conflicts that stopped it. */
	claimAll(
		paths: readonly string[],
		owner: string,
		ownerLabel: string,
		at: number,
		/** Test seams: see {@link ClaimSeams}. */
		seams?: ClaimSeams,
	): Promise<{ claimed: string[]; conflicts: ClaimConflict[] }>;
	/** Release one path this owner holds, and answer whether it was its to release. */
	release(path: string, owner: string): Promise<boolean>;
	/** Release every path one owner holds, and answer which those were. */
	releaseAll(owner: string): Promise<string[]>;
}
