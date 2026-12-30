/**
 * Which record on the bus is this session, and what its process says about it — one answer.
 *
 * The bus keeps one record per *pane* — one Pi process in one terminal (`record.ts`) — and a `/new` or
 * a `/reload` replaces the transcript inside that process without ending it, so two keys can name the
 * same session: the transcript's id, and the process that serves it. A reader that takes one and not
 * the other gets a different answer from the bus, which is the defect this module exists to end: the
 * footer chip read the id's row and drew its name, `/lead` read the same row and asked whether the row
 * was live, and a record left by a dead process was named by one and refused by the other.
 *
 * The rule, in the order it is decided:
 *
 * 1. **This pane's row under this transcript's id** — a session that has not reset.
 * 2. **This pane's row under another id** — a `/new`, which keeps the record and moves the transcript
 *    (#915); the fresher heartbeat wins when more than one row names the pane.
 * 3. **This transcript's id under another pane** — `elsewhere`, which is not a membership: the bus
 *    itself refuses such a row (`own-record.ts`), and a `/resume` in a second terminal is the case.
 *    When that row's process has ended it is `gone` rather than `elsewhere`, because then nothing
 *    serves the session and the door that helps is a join.
 * 4. **Nothing** — `absent`: this pane was never joined.
 *
 * A row whose process is this one is compared by pid, and the start token that proves a pid was not
 * reused stays `rosterStateOf`'s question — the same economy it already keeps, so a footer that
 * re-reads every two seconds pays no `ps` for a live row. A row whose token disagrees is `gone`
 * there, which is why this module compares the pid alone.
 *
 * `live` and `quiet` are both a membership: a stopped heartbeat on a running process is a session
 * nobody has heard from, which is what `presenceOf` already says about a card's owner and what
 * `addressable` already says about an addressee — the TTL is the bus's belief, not a revocation.
 * `gone` is the one state that ends a membership, because the process in the record is not running.
 *
 * The two failures a read can have are kept apart from `absent`: a host that reports no session id has
 * no record to look for, and a roster that would not read is no evidence either way — `joinTeam` keeps
 * a standing through both rather than spending a join on a guess. The caller raises them, because this
 * module never touches a file: it is pure over a roster that was already read, so the matrix of ids,
 * panes and states is a suite without a bus.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { LivenessFn, StartTokenFn } from "@gavin-hu/pi-bytefly/lib/host/spawn.ts";
import { type RosterSession, type RosterState, rosterStateOf, SESSION_TTL_MS } from "./roster.ts";

/** The refusal a team-only surface reads: `undefined` in team mode, otherwise its sentence. */
export type TeamGate = (ctx: ExtensionContext) => Promise<string | undefined>;

/** The asking session: the transcript the host filed it under, and the process that serves it. */
export interface Me {
	/** The host's own answer, or `undefined` when it reports none — then no record can be looked for. */
	id?: string;
	/** This process's pid: the pane a record belongs to, and the half a `/new` keeps. */
	pid: number;
}

/**
 * What the roster says about the asking session, in the five answers a caller acts on.
 *
 * `row` rides with every answer that found one, so a caller names it (`teammateOf(details)`) or reads
 * its watch without a second lookup — and never has to reconstruct which row the answer was about.
 */
export type Membership =
	| { kind: "member"; row: RosterSession; state: Exclude<RosterState, "gone"> }
	| { kind: "gone"; row: RosterSession }
	| { kind: "elsewhere"; row: RosterSession }
	| { kind: "absent" }
	| { kind: "unknown"; why: "no-session-id" | "unreadable" };

/** The seams {@link rosterStateOf} already takes, so a caller can hand its own clock and process reads. */
export interface MembershipSeams {
	alive?: LivenessFn;
	token?: StartTokenFn;
}

/**
 * The membership a roster states for one session.
 *
 * Pure: the roster is what the caller read, `now` what its clock says, and this module adds no I/O of
 * its own. A caller reads with its own machine named (`ownRoster`) or not — a row another machine
 * wrote is `foreign` and its pid is never compared here, which is the read's decision, not this one's.
 */
export function membershipOf(
	roster: readonly RosterSession[] | undefined,
	me: Me,
	now: number,
	seams: MembershipSeams = {},
): Membership {
	if (me.id === undefined) return { kind: "unknown", why: "no-session-id" };
	// No directory is no session ever joined here, which is `absent` and not a failure to read.
	if (roster === undefined) return { kind: "absent" };

	/** One record's state, asked once per row however many questions read it. */
	const states = new Map<RosterSession, RosterState>();
	const stateOf = (row: RosterSession): RosterState => {
		const known = states.get(row);
		if (known !== undefined) return known;
		const state = rosterStateOf(row, now, SESSION_TTL_MS, seams);
		states.set(row, state);
		return state;
	};
	/**
	 * Whether a record's pane is this process. A row naming no process is decided by its id alone.
	 *
	 * The start token that proves a pid is not reused is `rosterStateOf`'s to ask: a row whose token
	 * disagrees with this process is `gone` there, so a row that arrives here as a candidate is one
	 * the rule has already refused to call dead.
	 */
	const mine = (row: RosterSession): boolean =>
		row.foreign !== true && (row.pid === undefined ? row.id === me.id : row.pid === me.pid);

	const byId = roster.find((row) => row.id === me.id);
	const own =
		byId !== undefined && mine(byId)
			? byId
			: roster
					.filter(mine)
					// The fresher heartbeat wins when more than one row names this pane, as the bus's own read
					// settles it: a rebuild that wrote two is a bus written by two processes, and the one still
					// being written is the live one.
					.reduce<RosterSession | undefined>(
						(newest, row) => (newest === undefined || row.lastSeen > newest.lastSeen ? row : newest),
						undefined,
					);
	if (own !== undefined) {
		const state = stateOf(own);
		return state === "gone" ? { kind: "gone", row: own } : { kind: "member", row: own, state };
	}
	if (byId !== undefined) {
		// The id names a row this process is not: a live one is another pane's, a dead one is the trace
		// of a pane that ended, and only the second has a door that helps.
		return stateOf(byId) === "gone" ? { kind: "gone", row: byId } : { kind: "elsewhere", row: byId };
	}
	return { kind: "absent" };
}
