/**
 * The take: which name a session answers to, decided before anything is written.
 *
 * A name used to be a slot — a file per label holding a holder — so taking one was a file write and a
 * refused one was a file's contents. Since #1099 a name lives on the session's own record
 * (`session-teammate.ts`), and what is left to decide is the rule: keep the name I wear, the seat's
 * word for the lead, the name a person typed, or the first name the team's list leaves free — and
 * refuse a name somebody else wears.
 *
 * Pure, and one body for every door that names a session (a `/team join`, a `/team` take, the seat's
 * own rename), because two doors deciding this apart is how a session came to hold two names and draw
 * none of them. Nothing here writes: the caller takes the answer and puts it on the record.
 *
 * Two live records can wear one name — a `--take`, a sync client, or two panes drawing the same free
 * name in one instant. The rule is that the older claim keeps it: {@link wearerOf} settles it by the
 * record's start time and then its id, so the loser re-takes at its next register, every reader agrees
 * which of the two answers, and no session is left with a name nobody can resolve.
 */

import { labelKey, sameWord, shortId } from "../session/who.ts";
import type { Retirement } from "./retirement.ts";

/** One session that wears a name: the id a notice reaches, and the name it answers to. */
export interface Wearer {
	/** The session's id. */
	id: string;
	/** The name it wears. */
	name: string;
	/** When it started. Absent on a row composed by hand, and then it reads as the oldest claim. */
	startedAt?: number;
}

/** What a take reads: this session's facts, the names others wear, and the pool it may draw from. */
export interface NamePool {
	/** This session's id, when the host reports one. */
	id?: string;
	/** The name its own row already wears, if any. */
	mine?: string;
	/**
	 * Whether this take *is* the seat's: `team.lead` is its word, and it outranks every other.
	 *
	 * Not "this session holds the seat" — a seated session that joins keeps the word the seat gave it,
	 * and the one door that renames a session to the lead's name is the one that takes the seat.
	 */
	seat?: boolean;
	/** The name a person typed at the door; absent is a bare join. */
	wanted?: string;
	/** Every live record that wears a name, this session's own row included. */
	worn: readonly Wearer[];
	/** The names a bare join draws from, in the order the project states them. */
	teammates: readonly string[];
	/** The name the seat's holder answers to. */
	lead: string;
	/** The retired names, keyed by {@link labelKey}, with the reason a refusal prints. */
	retired: ReadonlyMap<string, Retirement>;
	/** Whether `--take` was spoken: displace a live wearer of a typed name. */
	take?: boolean;
}

/** What a take decided: the word it keeps, the word to write, why it may not, or that it has none. */
export type NameAnswer =
	| { kind: "kept"; name: string }
	| {
			kind: "take";
			name: string;
			/** The live session it displaced, which is owed a notice. */
			displaced?: Wearer;
	  }
	| { kind: "refused"; error: string }
	| { kind: "unnamed" };

/**
 * The session that wears `name`, when two claims on it have to be settled.
 *
 * The older start wins, and the id settles a tie — the one ordering both sides compute for themselves,
 * and the reason a loser re-takes rather than the winner. Nothing here reads a heartbeat: a name is a
 * claim by a live record, and `worn` is the caller's live set.
 */
export function wearerOf(name: string, worn: readonly Wearer[]): Wearer | undefined {
	const claims = worn
		.filter((wearer) => sameWord(wearer.name, name))
		.sort((a, b) => startOf(a) - startOf(b) || a.id.localeCompare(b.id));
	return claims[0];
}

/** A claim's clock: a row that does not say when it began is read as the oldest, not as the newest. */
function startOf(wearer: Wearer): number {
	return wearer.startedAt ?? Number.NEGATIVE_INFINITY;
}

/**
 * The name this session should answer to, decided in the only order that keeps a session named.
 *
 * 1. **The seat takes `team.lead`**, displacing whoever else wears it: the lead's name is the seat's,
 *    and a lease that lapsed left the name on a record rather than on the role. Only the door that takes
 *    the seat asks this way; a seated session's join keeps the word the seat gave it.
 * 2. **The name a person typed**, refused when retired or worn by somebody else, unless `--take` (which
 *    displaces and is told). An explicit name is a rename, so it beats whatever the record already says.
 * 3. **Keep what I wear**, unless a live record with an older claim answers to it too — then the claim
 *    is the other session's and this one re-takes — and never the seat's own name while this session
 *    does not hold the seat.
 * 4. **The first name the list leaves free**, or no name at all: a session with no name is drawn by its
 *    id's tail, which is a word every surface can spell and nobody can claim.
 */
export function takeName(pool: NamePool): NameAnswer {
	const seat = pool.seat === true ? takeSeat(pool) : undefined;
	if (seat !== undefined) return seat;
	if (pool.wanted !== undefined && pool.wanted !== "") return takeTyped(pool, pool.wanted);
	if (pool.mine !== undefined && keepsMine(pool, pool.mine)) return { kind: "kept", name: pool.mine };
	const free = freeNames(pool);
	return free.length === 0 ? { kind: "unnamed" } : { kind: "take", name: free[0] as string };
}

/**
 * Whether the name this session wears is still its own to keep.
 *
 * Two ways it is not: another live record claims it with an older start, or it is the seat's name and
 * this session does not hold the seat — a name that outlived a lease belongs to the role, and the
 * session that wore it takes its own again.
 */
function keepsMine(pool: NamePool, mine: string): boolean {
	if (pool.seat !== true && sameWord(mine, pool.lead)) return false;
	const claim = wearerOf(mine, pool.worn);
	return pool.id === undefined || claim === undefined || claim.id === pool.id;
}

/** The seat's word, which it takes over any other wearer — and is refused only by a person's retirement. */
function takeSeat(pool: NamePool): NameAnswer | undefined {
	if (pool.lead === "") return undefined;
	const retired = pool.retired.get(labelKey(pool.lead));
	if (retired !== undefined) return { kind: "refused", error: retirementOf(pool.lead, retired) };
	const rival = rivalOf(pool, pool.lead);
	return rival === undefined ? { kind: "take", name: pool.lead } : { kind: "take", name: pool.lead, displaced: rival };
}

/** A name a person typed: theirs if it is nobody's, refused if it is somebody's or a person's decision. */
function takeTyped(pool: NamePool, wanted: string): NameAnswer {
	const retired = pool.retired.get(labelKey(wanted));
	if (retired !== undefined) return { kind: "refused", error: retirementOf(wanted, retired) };
	const rival = rivalOf(pool, wanted);
	if (rival === undefined) return { kind: "take", name: wanted };
	if (pool.take === true) return { kind: "take", name: wanted, displaced: rival };
	return {
		kind: "refused",
		error: `the label "${wanted}" is worn by ${shortId(rival.id)}; \`--take\` takes it, and that session is told.`,
	};
}

/** The live session wearing `name` other than this one, which a take would displace. */
function rivalOf(pool: NamePool, name: string): Wearer | undefined {
	const wearer = wearerOf(name, pool.worn);
	return wearer === undefined || wearer.id === pool.id ? undefined : wearer;
}

/** Why a retired name may not be taken, in the words every door prints. */
function retirementOf(name: string, retired: Retirement): string {
	return `the label "${name}" is retired (${retired.why}) — only ${retired.ask} can free it.`;
}

/**
 * The names a bare join may still take: the project's list, less every name a live session wears, a
 * person retired, and the lead's own.
 *
 * One body for the draw and for the pool a join prints, so a name the line offers is a name the take
 * would accept — the two read the same three sets and cannot disagree.
 */
export function freeNames(pool: Pick<NamePool, "teammates" | "worn" | "retired" | "lead">): string[] {
	const held = new Set(pool.worn.map((wearer) => labelKey(wearer.name)));
	held.add(labelKey(pool.lead));
	return pool.teammates.filter((name) => !held.has(labelKey(name)) && !pool.retired.has(labelKey(name)));
}

/**
 * The notice a displaced session is owed when another takes its name: one sentence, so a take spoke at
 * two doors is told the same way.
 */
export function takenNotice(name: string, taker: string): string {
	return `${taker} took the label "${name}" — \`/team join ${name}\` takes it back.`;
}

/** Whether `name` is one of the team's, compared without case the way a label is addressed. */
export function isTeammate(name: string | null | undefined, team: readonly string[]): boolean {
	if (name === null || name === undefined) return false;
	return team.some((member) => sameWord(member, name));
}
