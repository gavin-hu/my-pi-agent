/**
 * What a session is called, and who a write is made as.
 *
 * Two entries print this vocabulary: the board's doors name a card's owner, a chip and a refusal, and
 * the round prints a member line, a join clause and a leave refusal from the same words. So the shapes
 * and the two bodies that read them live here since #1553, and the extension re-exports them so its own
 * callers keep one import site.
 *
 * The identity is one pair: the session id Pi knows, which is what keeps a card held across a rename
 * and a transcript reset, and the name the team addresses it by, read from the bus record where it is.
 * A name is absent when nobody took one — it never joined, or it gave the name up — and nothing then
 * resolves it by that word, so a surface prints {@link wordOf} and addresses it by the id.
 *
 * Value-only: no I/O of its own, no clock. Every read a caller needs is a seam it hands in
 * ({@link WhoSeams}), which is what keeps this module free of an extension's deferred record.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Actor, SeatStanding } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import type { SessionRecord } from "@gavin-hu/pi-bytefly/lib/record/session/record.ts";
import { type RosterSession, sessionRow } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { shortId } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";

/**
 * What a line says about the team: the name this session wears, and whether mail reaches it.
 *
 * Both facts are optional because several answers are honest without them: a record written before
 * the watch field existed, and a session a bus never recorded or a team never named — and a line that
 * guessed would accuse a peer of ignoring mail. A refusal carries `fix` when the door could tell what
 * the caller should do next: the bus's reason is a fact about what happened, and the door a reader
 * reaches for is `/team join`, which cannot help with no bus at all.
 *
 * Here rather than in the module that words it (`record/team/join.ts`) because this is where the
 * standing is kept: the answer a door records and the line a surface prints are one shape, and a
 * second one is the mirror drifting from what it mirrors (#1098).
 */
export type TeamState = { name?: string; listening?: boolean } | { error: string; fix?: string };

/**
 * What a register answered, as a line reads it: the word its peers resolve, and the watch it states.
 *
 * One body, because two doors record the same answer — `team/join.ts` after it asks, and `/team join`
 * after it asks the same seam — and a second copy is how the mirror and the line it mirrors drift
 * apart (#1098).
 */
export function stateOfRecord(record: SessionRecord, name: string | undefined): TeamState {
	return {
		...(name === undefined ? {} : { name }),
		...(record.watching === undefined ? {} : { listening: record.watching.armed }),
	};
}

/**
 * Where this session stands on the team, as the one place that keeps it.
 *
 * Two surfaces ask: `board` when it joins on the page or on a claim, and `team` for `/team join`. It is
 * a standing rather than a flag because both need to *say* what happened — the page's line names the
 * label and whether mail is listened for — and because the next ask reads more than the last answer: a
 * failure is asked again, and so is a success the bus no longer holds, which is the roster half in
 * `team/join.ts`. The answer is a `TeamState`, not the request that produced it: the bus answers with
 * the record, and the words a line carries are this side's (#1098).
 */
export interface TeamStanding {
	/** What the last register did, or `undefined` when this session has not asked. */
	last(): TeamState | undefined;
	/** Record what an attempt did; a failed one is kept, and asked again. */
	record(state: TeamState): void;
}

/**
 * What this session is called, as its own record answers.
 *
 * One word and one id since #1099: the team's name lives on the session's record, so a caller reads it
 * here rather than choosing between two vocabularies — the split #1059 made, and #1059's card closed.
 * `name` is absent when the session has none: it never joined, or it gave the name up. Nothing then
 * resolves it by that word, so a surface prints {@link wordOf} and addresses it by the id.
 */
export interface SessionName {
	/** The session's id, when the host reports one. */
	id?: string;
	/** The team's name for this session, when its record carries one. */
	name?: string;
	/** Which seat this session holds, the one fact a card gate reads: absent for a peer. */
	seat?: SeatStanding;
}

/**
 * The word a surface prints for this session: the team's name, else the id's tail.
 *
 * One body, so a chip, a card's owner and a result cannot spell an unnamed session three ways — and
 * so a title Pi holds is never mistaken for a name: a name is taken at a door, and this is what is
 * drawn while nobody has taken one.
 */
export function wordOf(who: SessionName): string {
	// The name when a person gave one; else the id's tail, the rule `team/teammate.ts`'s `displayName`
	// states for a row. The third arm is this function's own: a host that reports no id has no tail,
	// and a word rather than an empty label is what a line needs.
	return who.name ?? (who.id === undefined ? "session" : shortId(who.id));
}

/**
 * The actor a card op is made as: the team's name, and the id the card keeps.
 *
 * One body, so no caller rebuilds the pair by hand and no caller can hand a card op the bus's
 * address as an owner. {@link Actor.seat} rides along: it is a fact about the session, not a name.
 */
export function actorOf(who: SessionName): Actor {
	return {
		...(who.id === undefined ? {} : { id: who.id }),
		label: wordOf(who),
		...(who.seat === undefined ? {} : { seat: who.seat }),
	};
}

/**
 * Everything {@link whoAt} asks a caller for: the three reads an entry already holds, and the clock's
 * own pid.
 *
 * Seams rather than this module's imports, so both entries answer from the record they already keep —
 * the board through its deferred modules, the team through `lib/` directly — and neither pays for the
 * other's loader.
 */
export interface WhoSeams {
	/** The session id Pi reports for this context, when it reports one. */
	sessionId(ctx: ExtensionContext): Promise<string | undefined>;
	/** This machine's roster, with the rows a pid may be judged on. */
	ownRoster(cwd: string): Promise<RosterSession[] | undefined>;
	/** The board directory this cwd's repository keeps: where the seat's record lies. */
	storeDir(cwd: string): Promise<string>;
	/** Which seat a holder id has, read from the record. */
	seatStanding(dir: string, holder: { id: string } | undefined): Promise<SeatStanding | undefined>;
	/** The team's name for a row's `details`, when the row carries one. */
	teammateName(details: unknown): string | undefined | Promise<string | undefined>;
	/** This process, so a suite can drive a `/new`; the product supplies nothing. */
	pid?: number;
}

/**
 * Who this session is: its id, its name and its seat, from its own bus record.
 *
 * Read rather than remembered, because a join is not this session's event alone: a name can arrive
 * through `/team join`, through the bus's own `register` or a `/resume`, and a name cached at
 * `session_start` would miss all of them.
 *
 * The record looked at is two rows, the id's first: the one this session id names, and the one this
 * *process* serves — a `/new` keeps it, so the id its cards are owned by is the row's and not the one
 * the new transcript was handed (#915). A row from another machine is neither: its pid is a number
 * that may coincide, so the read asks which machine wrote it — which is why the roster is asked
 * through {@link WhoSeams.ownRoster} and not the plain one.
 */
export async function whoAt(seams: WhoSeams, ctx: ExtensionContext, cwd: string): Promise<SessionName> {
	const id = await seams.sessionId(ctx);
	const roster = id === undefined ? undefined : await seams.ownRoster(cwd);
	const pid = seams.pid ?? process.pid;
	const mine = id === undefined ? undefined : sessionRow(roster, { id, pid });
	const holder = mine?.id ?? id;
	const seat: SeatStanding | undefined = await seams.seatStanding(
		await seams.storeDir(cwd),
		holder === undefined ? undefined : { id: holder },
	);
	const name = await seams.teammateName(mine?.details);
	return {
		...(holder === undefined ? {} : { id: holder }),
		...(name === undefined ? {} : { name }),
		...(seat === undefined ? {} : { seat }),
	};
}
