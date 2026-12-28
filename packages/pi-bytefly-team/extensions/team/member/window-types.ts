/**
 * The window contract the `/team` doors and the shared leave rules read.
 *
 * A leaf so `member/leave.ts` can name the window without importing its implementation, which
 * reaches the round's loader.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Lazy } from "@gavin-hu/pi-bytefly/lib/host/lazy.ts";
import type { Card, SeatStanding } from "../board/types.ts";
import type { SessionName, TeamStanding } from "../roster/who.ts";
import type { RosterSession } from "../session/roster.ts";

/**
 * The modules this entry defers, behind one `lazy` each.
 *
 * The record is built by the factory and carried into the window and the doors, so a leaf loads through
 * the same memo — a module two files used to load is loaded once.
 */
export interface TeamDeferred {
	/** The host's own answer about this session. */
	self: Lazy<{ sessionIdOf(ctx: ExtensionContext): string | undefined }>;
	/** The seat's record: the one fact a leave refusal reads. */
	seat: Lazy<{ seatStanding(dir: string, holder: { id: string } | undefined): Promise<SeatStanding | undefined> }>;
	/** The team's key on a session record. */
	teammate: Lazy<typeof import("../roster/name.ts")>;
	/** Membership: the join and the team's own answers. */
	join: Lazy<typeof import("../roster/join.ts")>;
}

/** The board's store as far as a name read is concerned: where it is, its lock, and the team's list. */
export interface TeamStore {
	/** The board's own directory. */
	readonly dir: string;
	/** The lock's directory, outside the store a sync client may replicate. */
	lockDir(): string;
	/** The team's stated names, read at the call. */
	config(): { names: readonly string[] };
	/** Every card this repository holds, in lane order. */
	list(): Promise<Card[]>;
}

/** What the round, the join and the leave ask of this session. */
export interface TeamWindow {
	/** The entry's record of deferred modules, carried so a leaf loads through one memo. */
	defer: TeamDeferred;
	/** The board for one working directory. */
	store(cwd: string): Promise<TeamStore>;
	/** The name this session wears, the id a card keeps, and the seat it holds. */
	who(ctx: ExtensionContext, cwd: string): Promise<SessionName>;
	/** Every session the bus has recorded for this repository, or `undefined` when it recorded none. */
	roster(cwd: string): Promise<RosterSession[] | undefined>;
	/** The same, with this machine named, so a pid in a row can be judged against this process. */
	ownRoster(cwd: string): Promise<RosterSession[] | undefined>;
	/** The clock, so a test drives a deadline instead of waiting on one. */
	now(): number;
	/** Where this session stands on the team, recorded by the door that asked. */
	team: TeamStanding;
}
