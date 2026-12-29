/**
 * Shared shapes for the session bus.
 *
 * These describe the files and the tool result only; the file I/O lives in
 * `store/bus.ts` and the lifecycle in `runtime.ts`.
 */

import type { Actor } from "../board/contract.ts";
import type { SessionRecord } from "../session/record.ts";
import type { ClaimRecord } from "../session/pane.ts";
/**
 * The mail shape is the bus's, and two readers outside the bus need it: the message's
 * fields, its guard, and the order a queue is read in live in `extensions/team/session/mail.ts`, so the
 * page and the bus cannot hold two ideas of what a message is.
 */
import type { BusMessage } from "../session/mail.ts";
import type { RosterState } from "../session/roster.ts";
import type { RoleAddress, RoleOutcome } from "../role/role-address.ts";
import type { HumanEntry } from "../human/human-queue.ts";
import type { ClaimConflict, DeliveryFailure } from "../session/client.ts";
import type { SeatFacts } from "../tool/wire.ts";

/**
 * The record's own shapes, and the watch it names, come from the file layer.
 *
 * They moved there with the guard that tests them: `lib/` may not import an extension, and a
 * document's shape and the test that accepts it are one idea. This re-export is the same pattern
 * the line above uses for a message.
 */
export type { ClaimRecord } from "../session/pane.ts";
export type { SessionMode, SessionRecord } from "../session/record.ts";
export type { WatchMode } from "../session/mail.ts";
export type { BusMessage, MessageKind } from "../session/mail.ts";

/**
 * One message file whose recipient no session record holds, and when it landed.
 *
 * The arrival is the file's mtime rather than the sender's `at`, for the reason the queue's order
 * is: the sender's clock is theirs, while the file landed here on the clock every session shares.
 * `message.to` is the id this mail was addressed to, and the inbox it sits in is named after that
 * id, which is the record the bus no longer holds.
 */
export interface UnaccountedMessage {
	message: BusMessage;
	/** When the file landed, by mtime. */
	at: number;
}

/**
 * One read of the mail no record holds: the messages a reader draws, and how many files there are.
 *
 * `count` is every message file in those inboxes, whether or not this build can read it: a file
 * that does not parse counts here and is not among `messages`, so a page's number can exceed what
 * it names. That is the honest number for a reader that draws the rows it can parse and names the
 * difference — the board's Unaccounted tab — because a sweep ends files, not only messages.
 */
export interface UnaccountedPage {
	/** Oldest first; empty when the caller asked for the count alone. */
	messages: UnaccountedMessage[];
	/** Every message file in the inboxes no record holds. */
	count: number;
}

/**
 * The bus's answers are its callers' shapes, and they are declared once, in `lib/`.
 *
 * `ClaimConflict` goes out on `team claim` and `DeliveryFailure` on `team send`, and both are
 * read by a surface that only ever sees the answer — `team`'s result lines, `extensions/team/card/claims.ts`'
 * conflict sentence. A second declaration here would typecheck on both sides and disagree only where
 * a caller reads a field, so this re-exports, as the two blocks above do for a record and a message.
 */
export type { ClaimConflict, DeliveryFailure };

/**
 * One read of a recipient's inbox.
 *
 * The watch and a read ask two questions of the same directory — which mail is new,
 * and which mail is gone — and one readdir answers both, so a queue's health never
 * depends on what a single page happened to cover.
 */
export interface InboxPeek {
	/**
	 * Up to one page of messages the caller has not seen, oldest first inside the page.
	 *
	 * Which page — the newest of the inbox, the one after an id, or the one before it — is
	 * {@link InboxPeek.direction}'s and {@link InboxPeek.cursor}'s to say.
	 */
	mail: BusMessage[];
	/**
	 * Every id whose file is still in the inbox, whether or not this read returned it.
	 *
	 * A file this build cannot read counts: it stays where it is until a sweep is past its TTL,
	 * so its id is never in `mail` while it is still here, and `unreadable` names it.
	 */
	unread: ReadonlySet<string>;
	/**
	 * Files in the inbox this build cannot validate, by name.
	 *
	 * They stay where they are — a newer build may read them — so a reader names them rather
	 * than passing them off as empty inbox space, and the sweep ends them through their mtime,
	 * which is the only age a file without a readable `at` has. The sweep is a joined session's
	 * heartbeat, so a bus nobody joins expires nothing. The list is what this
	 * walk reached: it stops at the page's `limit`, so a refusal behind a full page is named
	 * once the caller pages past the front.
	 */
	unreadable: string[];
	/**
	 * Mail a later call can still show, on the side the page walked: the files *after* the last message
	 * this page returned for a newer page, and the files *before* the first one for an older page — less
	 * the ids the caller already has and the names this page could not read.
	 *
	 * Counted from the walk that built the page rather than from `unread.size` minus what it
	 * returned, because a page is bounded by two things: a burst of long bodies stops the text
	 * before `limit` does, and the count the tail promises is the one a call carrying the page's
	 * cursor reaches. A name the walk never reached still counts: whether it can be read is only
	 * knowable by opening it.
	 */
	remaining: number;
	/** Which way the page walked, so the tail offers the cursor that continues it. */
	direction: Direction;
	/**
	 * Where the walk actually started.
	 *
	 * A word rather than a throw because a cursor the inbox cannot use is a stale position, not a
	 * failure: the caller named an id the mail moved out from under — a person's `x`, the TTL, or an
	 * id that names a copy in another session's inbox — and the page it gets is the one behind its
	 * own. `after` and `before` are the fields the caller named, `resume` the position its own last
	 * page printed, and `newest` the tail of the inbox, which is also the answer when neither
	 * resolves and the page a bare read asks for.
	 */
	cursor: CursorSource;
	/**
	 * The ids a read ended as it told them, when the section clears on read; absent when nothing went,
	 * which is every bus that never states `clearOnRead` and every page that held no note.
	 *
	 * The page still carries them in {@link InboxPeek.mail}: the model read them, and what the files did
	 * is what the tail says and what a continuation cursor must walk around.
	 */
	cleared?: readonly string[];
}

/** Which way a page walks: newer than its cursor, or older than it. */
export type Direction = "newer" | "older";

/** Which cursor a page started from: the field the caller named, its own position, or the newest page. */
export type CursorSource = "after" | "before" | "resume" | "newest";

/**
 * What one page is asked for: its size, the ids the caller already has, and the cursors to try.
 *
 * No cursor at all is the newest page — the tail of the inbox — because that is the page a session
 * that fell behind is asking for. `cursor` is the one the caller named: `after` walks newer from an
 * id, `before` walks older. `resume` is this session's own last position, tried when the named
 * cursor names nothing here, and it carries its field too, so a session that was walking back goes
 * on walking back.
 */
export interface PeekOptions {
	limit: number;
	known?: ReadonlySet<string>;
	cursor?: { field: "after" | "before"; id: string };
	resume?: { field: "after" | "before"; id: string };
}

/**
 * What a prune took: the claims whose owners no longer hold them.
 *
 * An answer rather than a silence because the owner is the one session that cannot see a claim
 * lapse — a peer waits for the path, so it may take it, and nothing tells the session that slept
 * through it. `runtime.ts` says who may be told, in its own inbox.
 */
export interface LapsedClaims {
	/** The claims this prune removed, each as its file held it. */
	claims: ClaimRecord[];
	/**
	 * Records in `sessions/` this build could not read, by file name.
	 *
	 * Reported and left where they are: a newer build wrote them, so deleting one would destroy a
	 * record this reader only failed to understand. Saying the name is what stops it reading as a
	 * session that was never here, and it is the one place in the bus with room to say it.
	 */
	refused: string[];
}

/** One role word's current resolution, as `team status` prints it. */
export interface RoleStanding {
	address: RoleAddress;
	outcome: RoleOutcome;
	/** Resolved recipient ids: session ids, `role:<word>`, or `person`. */
	recipients: string[];
	/** The recipient's display word, when the role resolved to something with one. */
	label?: string;
	/** The resolution in the words a status line prints. */
	text: string;
}

/** What one role-addressed send resolved, carried on the send result. */
export interface RoleSendResolution {
	address: RoleAddress;
	outcome: RoleOutcome;
	recipients: string[];
}

/** What `team status` returns. */
export interface SessionStatus {
	me: { id: string; label: string };
	/** False while this session has only read the bus: it joins by naming itself. */
	onBus: boolean;
	/** Where the three role words resolve now: lead, reviewer, and the human queue. */
	roles?: RoleStanding[];
	/** Person-addressed messages waiting in the shared human queue, oldest arrival first. */
	human?: HumanEntry[];
	/**
	 * The start steps this bus could do without, in the words its board draws — absent when none.
	 *
	 * A start asks the agent directory for this machine's identity and the host for this process's
	 * start token. A board reads neither, so neither may refuse one: what could not be had is named
	 * here rather than raised, and it is the same sentence the footer prints.
	 */
	degraded?: readonly string[];
	/**
	 * The asks this session sent that row's owner has not answered, absent when there are none.
	 *
	 * The other end of the debt `overdue` counts: an ask is one recipient's obligation, so this is the
	 * edge between two sessions rather than a total — which is what a row can act on.
	 */
	sessions: Array<SessionRecord & { unread: number; state: RosterState; owed?: number }>;
	/**
	 * The mail on this bus whose recipient's record is not here, absent when there is none.
	 *
	 * A message names its recipient by session id, and the id outlives the record that lists it — so
	 * the roster, which counts mail per record, has no row to hang this mail on. The board gives it a
	 * tab of its own: each message is a row a person can read and discard, and the count beside them is
	 * the page's own. It is not deleted when the record goes: a session resumed on that id can still
	 * read it, so only a person decides what is evidence no longer.
	 *
	 * The page's `count` is a file count and its `messages` are the ones this read parsed, so the
	 * number can exceed the names — a file a build cannot read is still a file nobody's record holds.
	 * Both come out of the one pass that counts every row's mail, which is why a board can draw the
	 * rows without asking for a second read.
	 */
	unaccounted?: UnaccountedPage;
	claims: ClaimRecord[];
	/**
	 * Files in this session's inbox that this build cannot read, absent when there are none.
	 *
	 * They are counted as unread — the count is names alone — so the one read that can parse them
	 * names them beside it: a number a reader cannot act on is worse than a number and a file name.
	 * Only the status read fills this: the board draws once a second and reads no file to do it.
	 */
	unreadable?: string[];
	/** Present when a join asked for a watch — this run or an earlier one; a restart restores it. */
	watching?: { armed: boolean; wake: boolean };
}

/**
 * One id a discard was given and did not remove, and the reason it stayed.
 *
 * `held` is the guard: a mistaken id must not destroy another session's unread mail, so the file
 * stays where its record's reader can still return it, and the sentence names that reader.
 * `missing` is an id the bus holds no unread file for under any record.
 */
export type KeptMail = { id: string; reason: "held"; holder: string } | { id: string; reason: "missing" };

/**
 * What discarding mail did.
 *
 * An id can appear in both lists: a broadcast is one file per recipient, so discarding it removes
 * this session's copy and the ones no record holds, and leaves the copy another session still has
 * to read.
 */
export interface DiscardResult {
	discarded: string[];
	kept: KeptMail[];
}

/**
 * What the board reads in one poll: the bus as it stands, and this session's
 * unread mail. Peeking never consumes, so the notice and `inbox` are unaffected.
 */
export interface BoardSnapshot {
	status: SessionStatus;
	messages: BusMessage[];
}

/**
 * Structured result carried in the `team` tool's details.
 *
 * Every verb `TEAM_VERBS.fields` names is in the union, because the collapsed line switches on
 * `action`: a verb the type forgot is a verb no case answers, and `state` answered `undefined`
 * there until 2026-12-11, when the frame clipped it into a crash.
 */
export interface TeamToolDetails {
	action:
		| "join"
		| "leave"
		| "name"
		| "claim"
		| "unclaim"
		| "status"
		| "state"
		| "send"
		| "read"
		| "withdraw"
		| "discard";
	/** The serving session, with `join` and `state`: the word a line prints, and the seat it holds. */
	me?: Actor;
	/** With join and name: the word the record holds after the call. */
	name?: string;
	/** With claim: the paths the bus gave this session. */
	claimed?: string[];
	/** With claim: the paths held elsewhere, each spelled `path by owner`. */
	held?: string[];
	/** With leave and unclaim: the paths given back. */
	released?: string[];
	/** With unclaim: the paths a release found not ours. */
	notOwned?: string[];
	status?: SessionStatus;
	/** With state/seat: the seat's four sections' facts, typed across the area seam. */
	facts?: SeatFacts;
	delivered?: string[];
	/** With send: the recipients no message file could be written for. */
	failed?: DeliveryFailure[];
	/** With a role-addressed send: what the role resolved to, and where the message went. */
	resolved?: RoleSendResolution;
	messageId?: string;
	/** With an `ask`: the id the question carries, so a reply can name it. */
	askId?: string;
	messages?: BusMessage[];
	/** Files this build cannot read, named in the text and left on disk. */
	unreadable?: string[];
	/**
	 * With read: the id a newer page continues from, when the inbox holds more past it — the cursor a
	 * second read takes as `after`, so the caller never parses the tail.
	 */
	after?: string;
	/** With read: the id an older page continues from, when the page walked back into history. */
	before?: string;
	/** With discard and withdraw: the ids this call ended. */
	discarded?: string[];
	/** With discard and withdraw: the ids it kept, each with the reason it stayed. */
	kept?: KeptMail[];
	error?: string;
	/** Stable refusal category for the error mirror. */
	code?: string;
}
