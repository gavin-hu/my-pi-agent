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
import {
	type RosterFacts,
	type RosterSeams,
	type RosterSession,
	type RosterState,
	rosterStateOf,
	SESSION_TTL_MS,
} from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { sameWord, shortId, type Who } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";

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
	// The name when a person gave one; else the id's tail, the rule `roster/name.ts`'s `displayName`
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

/**
 * The row of a list that answers for one owner: the id when the owner carries one, else the word.
 *
 * Three surfaces asked this with three walks — the bus's roster, the page's teammates and the
 * rollup's label rows — and each decided a renamed session differently. The id wins whenever the
 * owner has one, so a label a later session took cannot lend this owner that session's liveness; the
 * word is the fallback for a card written before ids (#925), which is also where a label addresses.
 */
export function recordOf<T extends { id?: string; label: string }>(
	rows: readonly T[],
	owner: { id?: string; label: string },
): T | undefined {
	if (owner.id !== undefined) return rows.find((row) => row.id === owner.id);
	return rows.find((row) => sameWord(row.label, owner.label));
}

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
 * What {@link peerRowOf} reads — the narrowing {@link RosterFacts} gives {@link rosterStateOf}, since
 * the bus addresses with records that count mail differently.
 */
export type PeerSource = RosterFacts & Pick<RosterSession, "id" | "label" | "watching">;

/**
 * One record as addressing reads it: its liveness at `now` and the watch it carries, judged by the
 * caller's seams — so a recipient is read the way the caller reads its own row. */
export function peerRowOf(session: PeerSource, now: number, seams: RosterSeams = {}): PeerRow {
	return {
		id: session.id,
		label: session.label,
		state: rosterStateOf(session, now, SESSION_TTL_MS, seams),
		...(session.watching === undefined ? {} : { listening: session.watching.armed }),
	};
}

/**
 * The rows a name may reach: gone is not an addressee, and `self` — the asking session — is one
 * whatever its record says, because a session is its own recipient. Absent state and quiet remain.
 */
export function addressable(rows: readonly PeerRow[], self?: string): PeerRow[] {
	return rows.filter((row) => row.state !== "gone" || row.id === self);
}

/** What a name reached, with the one fact {@link peerOf} drops: the ids of the live records the
 * label is shared by, which a caller words itself rather than guessing between them. */
export interface PeerLookup {
	/** The record the name reaches, by {@link peerOf}'s three steps. */
	peer?: PeerRow;
	/** The ids of the live records sharing the label, when more than one holds it. */
	ambiguous?: readonly string[];
}

/**
 * The record a name reaches, by the one rule both extensions address mail with.
 *
 * Three steps, because an id is an identity and a label is a role:
 *
 * 1. the record with this id, when it is live — a live session named by its id is that session;
 * 2. the one live record whose label matches — exactly one, because a caller that guessed would
 *    address one session's mail under another's name;
 * 3. the record with this id whatever its state, so a session that has stopped can be reported as
 *    stopped rather than as nobody. A caller that writes mail must read `state`: the bus writes no
 *    file for a record it calls gone.
 *
 * Nothing answers for a label no record holds, nor for a roster that cannot be read — which is not
 * "nobody is here"; each caller words its own fallback.
 *
 * `self` is the asking session, kept addressable whatever its record says.
 */
export function lookupPeer(rows: readonly PeerRow[] | undefined, name: Who, self?: string): PeerLookup {
	if (rows === undefined) return {};
	const live = addressable(rows, self);
	const byId = name.id === undefined ? undefined : live.find((row) => row.id === name.id);
	if (byId !== undefined) return { peer: byId };
	const spelled = name.label;
	const matches = spelled === undefined ? [] : live.filter((row) => sameWord(row.label, spelled));
	if (matches.length === 1) return { peer: matches[0] };
	const ambiguous = matches.length > 1 ? matches.map((row) => row.id) : undefined;
	const stopped = name.id === undefined ? undefined : rows.find((row) => row.id === name.id);
	return {
		...(ambiguous === undefined ? {} : { ambiguous }),
		...(stopped === undefined ? {} : { peer: stopped }),
	};
}

/**
 * Why a name two live records answer to reaches neither, in the words every surface prints.
 *
 * Beside the rule that finds the two ({@link lookupPeer}'s `ambiguous`, card #925), because which
 * store a caller read them from is not what the sentence is about: the bus refuses a label here, and
 * so does the board's name resolution, and one of the two would otherwise end up spelling it its own
 * way — or guessing between the records instead.
 */
export function ambiguousLabel(label: string, ids: readonly string[]): string {
	return `the label "${label}" is ambiguous: ${ids.join(", ")}; use a session id.`;
}

/** The record a name reaches, or nothing: {@link lookupPeer} with the ambiguity dropped, because a
 * caller that only addresses does not word one. The stopped record and the nothing are what a card
 * and a handoff fall back on. */
export function peerOf(rows: readonly PeerRow[] | undefined, name: Who): PeerRow | undefined {
	return lookupPeer(rows, name).peer;
}

/**
 * A name a caller typed, which may be an id or a label and is not the caller's to decide.
 *
 * `team`'s verbs take one string from a person, and the bus tries it as an id and then as a label;
 * so does {@link peerOf} when both fields are handed the same spelling.
 */
export function peerNamed(rows: readonly PeerRow[] | undefined, name: string): PeerRow | undefined {
	const target = name.trim();
	return peerOf(rows, { id: target, label: target });
}

/** The one fact that keeps a peer from reading its mail now. */
export type PeerAlarm = "quiet" | "not-listening";

/**
 * What a peer's record says about reading mail now, or nothing when it says nothing is wrong.
 *
 * Two answers, decided in this order: a heartbeat past the bus's window says nothing is known to be
 * there, and that outranks the watch the record still carries, because a watch on a record that may
 * be dead is the weaker fact. An absent `listening` is not an accusation — a record written before
 * the field existed is not a session ignoring its mail. A record that stopped answers nothing: both
 * sentences promise the mail will be read later, and a process that is gone promises nothing, which
 * is why a caller that writes mail refuses `gone` outright instead of wording it.
 */
export function peerAlarm(peer: Pick<PeerRow, "state" | "listening">): PeerAlarm | undefined {
	if (peer.state === "quiet") return "quiet";
	if (peer.state === "gone") return undefined;
	return peer.listening === false ? "not-listening" : undefined;
}

/**
 * Why a peer with an alarm will not read this now, in the words every surface prints.
 *
 * Beside the rule that decides which alarm it is, because the two surfaces that print it — a sign's
 * line and the round's result — would otherwise be two copies of one sentence, and one of them
 * would end up telling a peer it is asleep.
 */
export const ALARM_REASON: Readonly<Record<PeerAlarm, string>> = {
	quiet: "nothing says it is still there",
	"not-listening": "it reads this at its next turn",
};

/** What a listing marks on a peer's row: the facts a call acts on, and nothing else. */
export type PeerMark = "gone" | "not listening";

/**
 * The mark a listing prints on a peer's row, when its record says something the next call will act on.
 *
 * The other half of {@link peerAlarm}, from the same fields by the same rule: a listing cannot say
 * what a send result says, because it names the peer *before* anyone writes to it. `gone` comes
 * first and alone — a stopped session is refused rather than delivered to, so its watch is not a
 * second fact — and `quiet` is deliberately unmarked: it changes no outcome, every idle peer is
 * quiet, and a mark on every row would say nothing. The words are the ones the alarm and the refusal
 * print, so no surface spells a peer's state its own way.
 */
export function peerMark(peer: Pick<PeerRow, "state" | "listening">): PeerMark | undefined {
	if (peer.state === "gone") return "gone";
	return peerAlarm(peer) === "not-listening" ? "not listening" : undefined;
}

/**
 * What a reader knows about one session, where a label the bus never recorded is also an answer.
 *
 * `absent` is not a fourth liveness state: a record the bus has pruned, or a session that never
 * joined, says nothing about whether its process is running. It is the answer a caller needs to
 * tell "the bus holds no record of this label" from "this machine has no bus" (`undefined`).
 */
export type SessionPresence = RosterState | "absent";

/**
 * The labels among `labels` whose record carries `alarm`.
 *
 * A label the bus cannot answer for is left out — "the record does not say" is not "nobody will
 * read it" — and a quiet peer is left to its own alarm, because the louder fact outranks a watch
 * that is off. One body, so a result and the round cannot word one peer twice.
 */
export function peersWithAlarm(
	peers: readonly PeerRow[] | undefined,
	labels: readonly string[],
	alarm: PeerAlarm,
): string[] {
	if (peers === undefined) return [];
	return labels.filter((label) => {
		const peer = peerNamed(peers, label);
		return peer !== undefined && peerAlarm(peer) === alarm;
	});
}

/**
 * What the bus says about one owner, and the two absences kept apart.
 *
 * `undefined` is "this repository has no bus to ask": a machine that has recorded nobody cannot be
 * read as "that session is gone", and the answer has to stay a question. A roster that simply holds
 * no record of the owner is `absent` — the row a page draws for an owner nothing answers to — and an
 * owner that carries an id is answered by that record alone, so a reused label cannot stand in.
 *
 * `ttlMs` is how long a heartbeat stays believable, and one caller asks with more than the bus's own:
 * the turn-start sweep waits three of them before it treats a quiet owner as one that stopped.
 */
export function presenceOf(
	roster: readonly RosterSession[] | undefined,
	owner: { id?: string; label: string },
	now: number,
	ttlMs = SESSION_TTL_MS,
): SessionPresence | undefined {
	if (roster === undefined) return undefined;
	const record = recordOf(roster, owner);
	return record === undefined ? "absent" : rosterStateOf(record, now, ttlMs);
}

/**
 * The roster row this session is: the row this process serves, else the one its id names.
 *
 * Two rows can be one session's. A `/new` replaces the transcript inside the process and keeps the
 * record — a peer addresses it and a card is owned by it — so the row outlives the id it was minted
 * under (#915); an id can also name a dead process's row, which answers only when this process serves
 * it, else the row it does serve, else the id's row — never a stranger's.
 *
 * `pid` is this process's, and `foreign` is the read's own fact (`recordFacts`): a stranger's number
 * may coincide, so a reader without its own machine has every hosted row foreign — no pid matches.
 */
export function sessionRow(
	roster: readonly RosterSession[] | undefined,
	session: { id?: string; pid?: number },
): RosterSession | undefined {
	if (roster === undefined) return undefined;
	const pid = session.pid;
	const named = session.id === undefined ? undefined : roster.find((entry) => entry.id === session.id);
	const mine = (entry: RosterSession): boolean => pid !== undefined && entry.pid === pid && entry.foreign !== true;
	if (named !== undefined && mine(named)) return named;
	return roster.find(mine) ?? named;
}
