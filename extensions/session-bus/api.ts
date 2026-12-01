/**
 * The bus as its owner and its callers name it: the shapes, and nothing that runs.
 *
 * `runtime.ts` is the lifecycle and the operations, and it was carrying the two interfaces
 * that describe them as well — a hundred lines of declaration over a module already past the
 * line bar. They live here for the same reason the store's shapes live in `types.ts`: a
 * shape is read by `commands.ts`, by the request modules, and by a test, and none of them
 * needs the runtime to be loaded to say what the bus answers.
 *
 * Types only: no value, no import that is not a type, and so nothing on the registration
 * graph.
 */

import type { ExtensionContext, SessionShutdownEvent, SessionStartEvent } from "@earendil-works/pi-coding-agent";
import type { SessionDetails } from "../../lib/session-details.ts";
import type { HostIdentity, SessionRecord } from "../../lib/session-files.ts";
import type { LivenessFn, StartTokenFn } from "../../lib/spawn.ts";
import type { RepeatTimer } from "../../lib/timer.ts";
import type { WatchingState } from "./mail-watch.ts";
import type { WatchMode } from "./types.ts";
import type { BusStore } from "./store.ts";
import type {
	BusMessage,
	ClaimConflict,
	CleanResult,
	DeliveryFailure,
	DropResult,
	ForgetResult,
	InboxPeek,
	SessionStatus,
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
	messageTtlMs?: number;
}

/**
 * What unregistering gave up: the row it removed, and the claims that went back with it.
 *
 * A record rather than a word, because a door reports what happened — `/team exit` names the row it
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
	 * Register this process: mint a row or serve the one it already has, put `details` on it, and listen
	 * for mail unless `listen` is false. One action, because they are one act — a session on the bus
	 * that will not hear mail is on it, but not on the team.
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
	 * Refused when another pane with this session id owns the row — a `/resume` in a second pane
	 * registers one id twice, and the one leaving must not strip the one still working — and a failed
	 * write leaves the session as it was rather than as a row nobody beats.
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
	 * Load this session's records, adopting the row this session already has, or serving the one a
	 * `/new` left behind.
	 *
	 * The event is optional because a caller that is not the host's lifecycle has no reason to
	 * give: a join request, a suite, a command. Without one, nothing is served and a record is
	 * minted, which is what every one of those callers wants.
	 */
	start(ctx: ExtensionContext, event?: SessionStartEvent): Promise<void>;
	/**
	 * Release this session's resources.
	 *
	 * `"new"` and `"reload"` keep the record and its claims, because the process goes on serving them
	 * under a new transcript or a re-evaluated runtime; every other reason ends the session and removes
	 * what it held.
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
	 * Remove unaccounted mail by message id — the one door `/sessions drop` opens.
	 *
	 * No tool action calls this: a person clears evidence, a session does not. The store refuses any
	 * id a record's inbox holds, so a mistaken id costs a sentence rather than somebody's mail.
	 */
	dropUnaccounted(ids: readonly string[]): Promise<DropResult>;
	/**
	 * Clear this session's own inbox of the mail older than `olderThanMs` — the door `clean` opens.
	 *
	 * No tool action calls this: the mail reached this session and went unread, so a person clears
	 * it. It never joins, and it walks one inbox — this one — so a peer's mail is out of reach by
	 * construction rather than by a guard.
	 */
	cleanInbox(olderThanMs: number): Promise<CleanResult>;
	/**
	 * Free the names of records the bus reads as `gone`: their claims go, their inbox stays.
	 *
	 * A person's door — no session's tool call may take a name a person has not released — and the
	 * answer is one line per name: what went, or why it stayed.
	 */
	forget(names: readonly string[]): Promise<ForgetResult>;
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
	}): Promise<{ delivered: string[]; failed: DeliveryFailure[]; messageId: string }>;
	inbox(limit?: number): Promise<BusMessage[]>;
	/**
	 * Show up to `limit` messages without deleting them, marking what it shows as told.
	 *
	 * The door for a burst a notice only previewed: the count falls because the mail reached the
	 * model, and `inbox` stays the one call that removes a body.
	 */
	read(limit?: number): Promise<InboxPeek>;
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
	/** Release this session's own claims. A peer's are freed by its stopping, or by `board reclaim`. */
	release(paths: unknown): Promise<{ released: string[]; notOwned: string[] }>;
}

/** All three halves, as `runtime.ts` answers them: a caller takes the one it is entitled to. */
export interface SessionBus extends SessionChannel, SessionRegistry, SessionClaims {}
