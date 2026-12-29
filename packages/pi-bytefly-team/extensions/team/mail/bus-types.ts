/**
 * The bus as its owner and its callers name it: the shapes, and nothing that runs.
 *
 * `runtime.ts` is the lifecycle and the operations; the interfaces that describe them live here,
 * beside the store's shapes in `store/types.ts`, because a shape is read by `commands.ts`, by the
 * request modules, and by a test, and none of them needs the runtime to be loaded to say what the
 * bus answers.
 *
 * Types only: no value, no import that is not a type, and so nothing on the registration
 * graph.
 */

import type { ExtensionContext, SessionShutdownEvent, SessionStartEvent } from "@earendil-works/pi-coding-agent";
import type { SessionDetails } from "../session/details.ts";
import type { HostIdentity } from "../session/hosts.ts";
import type { SessionRecord } from "../session/record.ts";
import type { LivenessFn, StartTokenFn } from "@gavin-hu/pi-bytefly/lib/host/spawn.ts";
import type { RepeatTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import type { ToolFailure, ToolResult } from "@gavin-hu/pi-bytefly/lib/host/tool-result.ts";
import type { SeatReadDetails } from "../tool/wire.ts";
import type { NameAnswer } from "../roster/name.ts";
import type { WatchingState } from "./mail-watch.ts";
import type { BusStore } from "./store/bus.ts";
import type {
	BusMessage,
	ClaimConflict,
	DeliveryFailure,
	DiscardResult,
	InboxPeek,
	RoleSendResolution,
	SessionStatus,
	WatchMode,
} from "./types.ts";

export interface SessionBusOptions {
	now?: () => number;
	/** Test seam: use this bus directory instead of the agent-dir layout. */
	dir?: string;
	/**
	 * Test seam: the store this runtime reads and writes.
	 *
	 * The real one is built from `dir`. A case that needs a failure *inside* a call — the removal in
	 * `leave`, rather than the door — hands a store that delegates to the real one and throws there.
	 */
	store?: BusStore;
	/** Test seam: the process id this runtime registers as, so two can share one session id. */
	pid?: number;
	/** Test seam: whether a pid is running, so a suite never depends on the host's pids. */
	alive?: LivenessFn;
	/** Test seam: the start-time seam the record is stamped with. */
	startTokenFn?: StartTokenFn;
	/**
	 * Test seam: this machine's identity, as `presence/host.json` holds it.
	 *
	 * The product reads it, making it on first use. A caller that names its own `dir` names its host
	 * too; one that names neither writes records and claims an older build would have written.
	 */
	host?: HostIdentity;
	/**
	 * Test seam: read this machine's identity, where the product writes `presence/host.json`.
	 *
	 * A start may not have one — nothing a board reads needs it — and the only way to make that step
	 * fail is to hand the read in, because a caller naming its own `dir` skips the file. What it
	 * returns is what the records and claims of that bus name.
	 */
	readHost?: () => Promise<HostIdentity>;
	/** Test seam: skip git and use this repository identity, saying whether git would have resolved it. */
	repo?: { root: string; key: string; fromGit?: boolean };
	/** Heartbeat interval; 0 disables it (tests). */
	heartbeatMs?: number;
	/** Inbox-watch poll interval; 0 disables it (tests). */
	watchMs?: number;
	/**
	 * Test seam: where the heartbeat's failure and recovery lines go.
	 *
	 * The default is `process.stderr` — the one place a session with no tool call open can read them.
	 */
	stderr?: (line: string) => void;
	/** Test seam: the repeating timer behind the heartbeat and the poll. */
	interval?: RepeatTimer;
	sessionTtlMs?: number;
	/**
	 * Test seam: the message TTL, over the `session-bus` section a start read.
	 *
	 * A suite shortens an age here instead of writing a settings file; a product leaves both unset, so
	 * the section is what decides and the constants are its last fallback.
	 */
	messageTtlMs?: number;
	/** Test seam: the grace mail gets after the record that could read it dies, over the section's. */
	unheldTtlMs?: number;
}

/**
 * What unregistering gave up: the row it removed, and the claims that went back with it.
 *
 * A record rather than a word, because a door reports what happened — `/team leave` names the row it
 * gave up out of this — and a session the bus never recorded answers `removed: false`, the truth a
 * caller reports rather than a failure.
 */
export type Unregistration =
	| { removed: true; record: SessionRecord; released: readonly string[] }
	| { removed: false; released: readonly string[] };

/**
 * The member half: the two writes that put this session on the bus and take it off it.
 *
 * Apart from the channel on purpose. A wake mode is the shape of the channel a task runs on, not a
 * decision inside it, so the half that sets it is handed to the two doors that mean membership —
 * `/team join`'s request and the commands — and never to a tool. A surface that does not receive it
 * cannot register, which is the boundary stated as a type instead of a rule.
 *
 * Keyed by the id the bus holds, never by one a caller supplies: after a `/new` the row keeps the id
 * the previous transcript minted (#915), so `register` answers with the record and the id inside it is
 * the only handle a caller has. `details` is the extensions' half of that record — an opaque block
 * merged by top-level key, which the bus stores and never reads (#1098).
 */
export interface SessionRegistry {
	/**
	 * Register this process: adopt the row this pane owns or mint the one it does not, put `details` on
	 * it, and listen for mail unless `listen` is false. One action, because they are one act — a session
	 * on the bus that will not hear mail is on it, but not on the team. This is the only door that
	 * creates a row.
	 *
	 * A block past the record's size or key limit is refused before anything is written, so the row a
	 * caller reads after the refusal is the row it had before it.
	 */
	register(input: { wake?: boolean; listen?: boolean; details?: SessionDetails }): Promise<SessionRecord>;
	/**
	 * Take this session off the bus without ending the process: the row goes, its claims go, the watch
	 * stops.
	 *
	 * The answer names the row it removed. The start is kept — the store, the record's id, and what a
	 * card names — so a later `register` re-adds the same row under the same id rather than a
	 * stranger's; `stop` stays the host's door and does this at the end of a process.
	 *
	 * Refused only by a bus that does not answer, or by a write that failed — a failed removal leaves the
	 * membership as it was rather than as a row nobody beats. A second pane on the same transcript is not
	 * a conflict: its join takes an id of its own, so a leave here gives up only what this pane minted.
	 */
	unregister(): Promise<Unregistration>;
}

/**
 * What every reader, sender, and watcher may do, and the lifecycle every caller runs.
 *
 * No membership and no claims: `register`/`unregister` are {@link SessionRegistry}'s and
 * `claim`/`release` {@link SessionClaims}'s, so a surface handed this half can neither put a
 * session on the bus nor take a path on it.
 */
export interface SessionChannel {
	/**
	 * Load this session's records: adopt the row this pane owns, and beat it.
	 *
	 * A start creates nothing and removes nothing. The row is looked up by the pane that owns it, not by
	 * the lifecycle reason that produced the start, so a `/new`, a `/reload`, a `/resume` and a fresh
	 * start ask the same question and take the same answer — and a pane that owns no row stays a reader
	 * until a door joins it. The event is optional because a caller that is not the host's lifecycle has
	 * no reason to give one: a join request, a suite, a command.
	 */
	start(ctx: ExtensionContext, event?: SessionStartEvent): Promise<void>;
	/**
	 * Release this session's resources.
	 *
	 * `"new"` and `"reload"` write nothing: the pane goes on serving the same row, from a new transcript
	 * or a re-evaluated runtime, and the start that follows adopts and beats it. Every other reason ends
	 * the pane — a quit, a `/resume` and a `/fork` — and removes the row and the claims it held.
	 */
	stop(event?: SessionShutdownEvent): Promise<void>;
	status(): Promise<SessionStatus>;
	/** The live bus, read only: no record refresh, no prune. */
	snapshot(): Promise<SessionStatus>;
	/** This session's unread mail without consuming it, and the files this build cannot read. */
	peek(): Promise<InboxPeek>;
	/**
	 * The files still in this inbox, as the last poll read them; 0 while the watch is off.
	 *
	 * A turn-start line reads this rather than the inbox: the count is already paid for by the
	 * watch, and a session that is not listening has nothing to say.
	 */
	inboxDepth(): number;
	/**
	 * Discard mail by message id — the door the board's `x` opens on a message row, and `team discard`
	 * opens by naming the ids `status` or `read` printed.
	 *
	 * It reaches this session's own inbox and the inboxes no record holds, never another session's, and
	 * the store refuses an id one of those holds, so a mistaken id costs a sentence rather than somebody's
	 * mail. A pane that has not joined has no inbox here and ends only the copies nobody holds — the Store
	 * tab's rows, which is what makes them reachable from a board read without a membership.
	 */
	discard(ids: readonly string[]): Promise<DiscardResult>;
	/**
	 * End an ask this session sent, on the copies no live record can read.
	 *
	 * A reply is a file in the asker's inbox, so a copy held by a session the bus has pruned can never
	 * be answered — this is the door that ends those, and it is the answer to a `N peer gone` debt. A
	 * copy a live peer holds is left where it is and named in the answer, because that peer may still
	 * read it; an ask another session sent is refused, with nothing removed.
	 */
	withdraw(id: string): Promise<DiscardResult>;
	/**
	 * Remove a record nobody owns: a session whose process is gone.
	 *
	 * No tool action calls this: a record is the evidence of who was here, and a person clears it in a
	 * screen that asks. Guarded by the same rule that made its row `gone` — the process is not running
	 * — and by this session's own id, so the store is never asked to drop a live peer's row or the
	 * caller's. Its claims already lapsed with the prune; its mail is left where it is, which is what
	 * makes it mail no record holds.
	 */
	removeRecord(id: string): Promise<{ label: string }>;
	/** Release a claim by its stored repository-relative path. */
	releaseStored(path: string): Promise<boolean>;
	/**
	 * Set this session's listen mode without joining it.
	 *
	 * The page's door onto the three modes: a session already on the bus changes how mail reaches
	 * it, and a session with no record is refused rather than minted — `join` stays the only door
	 * that creates the row, so a read surface cannot put one on the bus by turning mail on.
	 */
	watchMode(mode: WatchMode): Promise<WatchingState>;
	send(input: {
		to: string;
		text: string;
		kind?: string;
		/** The escalation reason code a send to `person` carries. */
		reason?: unknown;
		/** A name for this message: a resend of the same body folds into the copy still waiting. */
		key?: unknown;
		/** The message or ask this one answers, as one word. */
		replyTo?: unknown;
		/**
		 * What the message is about: the sender's own spelling for it — a card's `#673`, a branch, a
		 * phrase — in one line of at most 64 characters.
		 */
		about?: unknown;
		paths?: unknown;
		/** The ids the reviewer pool skips, so #1801 can pass the card's holder. */
		exclude?: readonly string[];
	}): Promise<{
		delivered: string[];
		failed: DeliveryFailure[];
		messageId: string;
		resolved?: RoleSendResolution;
	}>;
	/**
	 * Show up to `limit` messages without deleting them, marking what it shows as told.
	 *
	 * The one read of the mail there is: the count falls because the mail reached the model, and every
	 * file is kept — a burst a notice only previewed is read again rather than eaten. No cursor is the
	 * newest page: the tail of the inbox, which is what the pending line asks a session to answer and
	 * what a session that fell behind actually needs. `after` walks newer from an id and `before` walks
	 * older from one, so history is reachable from the end a reader is standing at. A value that cannot
	 * be a message id, or one this inbox does not hold, does not refuse the read: the page continues from
	 * the position this session's own last page printed, then from the newest page, and the door words
	 * that — a caller that named a cursor does not have to be right about it.
	 */
	read(limit?: number, after?: string, before?: string): Promise<InboxPeek>;
	/**
	 * The cursor the page a caller printed ended on, so a later cursor it cannot use continues there.
	 *
	 * The formatting side owns this word because the page the store returns is bounded by `limit`
	 * while the text the model saw is bounded by bytes as well: a cursor naming a row the byte budget
	 * cut would skip it. It carries the field too, so a page that walked back goes on walking back.
	 */
	rememberPage(cursor?: { field: "after" | "before"; id: string }): void;
	/** Whether the armed watch asked for a triggered turn; the settle retry reads it. */
	wantsWake(): boolean;
	/** A run began: stamp the record, so a peer reads this session as at work. */
	turnStart(): Promise<void>;
	/** The run settled: take the stamp off, aborted or not. */
	turnSettled(): Promise<void>;
	/** Read the inbox without consuming it, queueing what is new; no-op when unarmed. */
	poll(): Promise<void>;
	/** Mail that arrived and has not been reported yet, oldest first. */
	pending(): BusMessage[];
	/** Drop mail from the pending queue, once reported or consumed. */
	markReported(ids: readonly string[]): void;
	/** Set what to call when new mail arrives and this session asked to be woken. */
	set onWake(callback: (() => void) | undefined);
}

/**
 * The claims half: what a path lock costs, held only by the doors that make one.
 *
 * Apart from the channel for the reason membership is: a claim that exists without a card is a
 * lock nobody can trace to work, so the surface handed to the `session` tool carries neither verb.
 * The board asks these over its own request channels, which is a program's door.
 */
export interface SessionClaims {
	claim(paths: unknown): Promise<{ claimed: string[]; conflicts: ClaimConflict[] }>;
	/** Release this session's own claims. A peer's are freed by its stopping, or by `card release`. */
	release(paths: unknown): Promise<{ released: string[]; notOwned: string[] }>;
}

/** All three halves, as `runtime.ts` answers them: a caller takes the one it is entitled to. */
export interface SessionBus extends SessionChannel, SessionRegistry, SessionClaims {}

/**
 * What the round's tool cannot answer from the bus alone: the seat's read, a name, and what still holds
 * a session on the round.
 *
 * The cards half owns these — only it holds the store, the roster and the lease — so the entry hands
 * the functions in rather than this area importing a sibling's modules, which is the edge the areas
 * forbid. A build with the cards switched off answers each verb with the sentence it owes instead.
 */
export interface TeamDoors {
	/** `state`: the seat's four sections, unfitted, or the refusal that says why there is none. */
	state(ctx: ExtensionContext): Promise<ToolResult<SeatReadDetails> | ToolFailure<SeatReadDetails>>;
	/**
	 * `leave`: what still holds this session on the round — the seat or an open card it owns — as the
	 * one refusal `/team leave` prints, or `undefined` when nothing does. Required, not optional: a
	 * door that forgot it would let the model leave from under a card in its hand.
	 */
	blockers(ctx: ExtensionContext): Promise<string | undefined>;
	/**
	 * `join`/`name`: which word this session is its to take, decided by the list the cards half holds.
	 *
	 * `team.names`, the names live records wear and the names a person retired are one store's
	 * three sets, and the rule over them is `extensions/team/roster/name.ts`'s — the same take `/team join`
	 * runs. The mail half cannot read the store, so the wiring hands this in (`doors.ts`) and the
	 * model's door passes `stated`, which is the one difference between it and a person's.
	 */
	name(ctx: ExtensionContext, wanted?: string): Promise<NameAnswer>;
	/** Runs after a successful send, so a debt dispatch pass can choose a target for a new ask. */
	afterSend?(ctx: ExtensionContext): Promise<void>;
}
