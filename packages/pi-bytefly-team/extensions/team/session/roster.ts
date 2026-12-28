/**
 * Who is on this repository's session bus, read as data.
 *
 * The Team tab lists teammates, and `session-bus` owns those records. Neither extension may import the
 * other, and the board must keep working when the bus is not loaded — so the records are read where
 * the bus already put them, `<agent-dir>/repos/<repo-id>/session-bus/`, as files rather than through
 * its code. The directory names, the record fields this reader trusts, and the liveness rule live here
 * once, and `session-bus` imports them, so a layout change cannot land in one copy and not the other.
 * The layout is loaded by the read that spells a path rather than at import: `board`, `team` and `job`
 * each pay this module's static imports, and none of them needs a path before a call.
 *
 * The rule answers three things, not two: a record whose process is gone is `gone` at once, rather than
 * aging into `quiet` while the paths it claimed stay held. It is this *machine's* rule, though: a bus
 * directory can be replicated, so a record names the host that wrote it, and `recordFacts` settles whether
 * this machine may judge its pid at all before the rule sees it — a stranger's pid is a local process by
 * coincidence, and its heartbeat is the only evidence there is. `readTeam` draws those machines from
 * `hosts/` beside the records, so one pass answers who is here and which machines they are on.
 *
 * A missing directory is an answer, not an error: no session ever joined, which reads differently from an
 * empty bus.
 *
 * Pure I/O, no state: one read answers one caller, nothing is cached — a heartbeat is ten seconds old at
 * most — and the caller polls on its own clock.
 *
 * The addressing and presence rules built over these rows — `presenceOf`, `peerOf`, `lookupPeer`,
 * `sessionRow` — live in the team extension's `roster/who.ts` since #1825; this module keeps the rows
 * and the rule that judges one.
 */

import type { SessionDetails } from "./details.ts";
import { isPidAlive, type LivenessFn, type StartTokenFn, startTokenOf } from "@gavin-hu/pi-bytefly/lib/host/spawn.ts";

/** How long a record's heartbeat stays believable: the rule the bus prunes by. */
export const SESSION_TTL_MS = 10 * 60_000;

/** One session as the page shows it. The rest of the record stays on disk. */
export interface RosterSession {
	id: string;
	label: string;
	mode: string;
	/** When it first registered: the clock two claims on one name are settled by (`team-name.ts`). */
	startedAt?: number;
	/** When the session last proved it was alive. */
	lastSeen: number;
	/**
	 * The machine that wrote the record, when the record named one.
	 *
	 * A record with no host was written by a build that had one notion of "here", so this machine
	 * wrote it; every record this build writes carries {@link host}, which is what lets a replicated
	 * store tell its own sessions from the other machine's.
	 */
	host?: string;
	/**
	 * Whether that machine is a different one, decided by the read that knows its own.
	 *
	 * `true` is a record this machine must not judge by pid: a stranger's pid names a local process
	 * that has nothing to do with the session, so the heartbeat is the only evidence there is.
	 * Absent is this machine's record — which is also every record an older build wrote.
	 */
	foreign?: true;
	/** Messages waiting in its inbox that the record does not say it was told about. */
	mail: number;
	/**
	 * The asks in that inbox past the bound that nothing on the bus answers: a count, and the oldest
	 * one's age worded here, where the clock that reads it is. `gone` is the part whose asker holds no
	 * record any more — nobody can read the answer — so it is named rather than owed. Absent when there
	 * are none, and absent from `gone` when every ask could still be answered.
	 */
	overdue?: { count: number; age: string; gone?: number };
	/** Message files in its inbox this build cannot parse; absent when there are none. Not part of
	 * `mail`, since nobody can open one, but carried because silence about it is what made the page
	 * disagree with `team status`. */
	refused?: readonly string[];
	/**
	 * The process that owns the record, when the record names one.
	 *
	 * Absent is "cannot tell": a record written before this existed, or by a mode that
	 * is not a local process, is judged by its heartbeat alone rather than being called
	 * dead on no evidence.
	 */
	pid?: number;
	/** That process's start time, as the bus wrote it, when the record carries it. */
	startToken?: string;
	/**
	 * When the session began the turn it is in, absent outside one.
	 *
	 * Only a stamp beside a fresh heartbeat is a session at work: the field is what the bus
	 * wrote on `agent_start`, and a process that died mid-turn left it behind.
	 */
	turnAt?: number;
	/**
	 * Whether the session is listening for mail, when its record says.
	 *
	 * `armed: false` is a session on the bus that no wake will reach; absent is only a record
	 * written before the field existed, so a reader never claims a peer will be reached.
	 */
	watching?: { armed: boolean; wake: boolean };
	/** The extensions' half, opaque here: each key's owner is its only reader (#1098, #1099). */
	details?: SessionDetails;
}

/** What a record's heartbeat and its process say together. */
export type RosterState = "live" | "quiet" | "gone";

/** One record as addressing reads it: the identity, the name, and the two facts a result prints. */
export interface PeerRow {
	/** What mail is addressed with, and what a card records as the holder. */
	id: string;
	/** The name a person, a result, and a card's owner all use. */
	label: string;
	/**
	 * What its heartbeat and process say; absent when the caller cannot tell, which is not a death.
	 *
	 * `session-bus` answers it over its own records; `lib/session-tool.ts` reads the bus's own answer
	 * out of the status payload, where it has already been judged.
	 */
	state?: RosterState;
	/**
	 * Whether its watch will report mail at its next turn; absent when the record does not say.
	 *
	 * The bus's field is `watching.armed`, and `listening` is the word a result prints: the one
	 * bridge from the one to the other is {@link peerRowOf}, so a caller never flattens it itself.
	 */
	listening?: boolean;
}

/**
 * What a record's heartbeat and its process say together.
 *
 * The fields the rule reads, rather than the whole roster row: `session-bus` judges its
 * own records by the same rule without carrying a `mail` count it never shows.
 */
export type RosterFacts = Pick<RosterSession, "lastSeen" | "pid" | "startToken" | "foreign">;

/**
 * The host facts {@link rosterStateOf} reads, injectable so every branch is testable.
 *
 * The token spawns a process, so it is asked for only where liveness cannot decide.
 */
export interface RosterSeams {
	alive?: LivenessFn;
	token?: StartTokenFn;
}

/**
 * What one record says about its session: alive, aged out, or attached to nothing.
 *
 * Three answers, in the order they are decided:
 *
 * - `gone` — the record names a process and that process is not running. A heartbeat
 *   written ten seconds before a crash is not evidence the process exists, so death
 *   outranks a fresh one.
 * - `live` — the heartbeat is fresh. When the pid is alive too, the start token has not
 *   been asked for yet: a session that wrote ten seconds ago is not the interesting
 *   case for pid reuse, and `ps` costs a process.
 * - `quiet` — the heartbeat has aged. If the pid is alive but its start time is not the
 *   one the record wrote, the process is somebody else's and the session is `gone`
 *   after all; a platform that cannot answer the start time leaves it at `quiet`.
 *
 * Both process branches are skipped on a record another machine wrote ({@link RosterFacts.foreign}):
 * its pid is a local process by coincidence, and its start time is another machine's clock. The
 * heartbeat is then the whole rule, which is why a foreign session reads `quiet` and never `gone`
 * — "cannot tell" is not a death.
 */
export function rosterStateOf(
	session: RosterFacts,
	now: number,
	ttlMs = SESSION_TTL_MS,
	seams: RosterSeams = {},
): RosterState {
	const alive = seams.alive ?? isPidAlive;
	// The one gate both pid branches pass: a stranger's process is not this record's evidence.
	const own = session.foreign !== true;
	if (own && session.pid !== undefined && !alive(session.pid)) return "gone";
	if (now - session.lastSeen <= ttlMs) return "live";
	if (own && session.pid !== undefined && session.startToken !== undefined) {
		const current = (seams.token ?? startTokenOf)(session.pid);
		if (current !== undefined && current !== session.startToken) return "gone";
	}
	return "quiet";
}

/**
 * One record's facts, with the one decision its reader is the only one able to make.
 *
 * A record names the machine that wrote it; whether that machine is *this* one is a fact only a
 * caller with its own identity can settle. Deciding it at the read is what keeps
 * {@link rosterStateOf} from judging a stranger's pid: the seam it applies is `foreign`, so a
 * caller that never asked cannot accidentally skip it.
 *
 * `host` is this machine's id, or `undefined` when the caller cannot name itself — and then a
 * record that names a host is not one it can vouch for, which is why "cannot tell" falls to the
 * heartbeat rather than to a local `ps`.
 */
export function recordFacts<T extends RosterFacts & { host?: string }>(
	facts: T,
	host: string | undefined,
): T & Pick<RosterFacts, "foreign"> {
	return facts.host === undefined || facts.host === host ? facts : { ...facts, foreign: true as const };
}
