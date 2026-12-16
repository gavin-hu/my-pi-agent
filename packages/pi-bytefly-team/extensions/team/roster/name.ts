/**
 * The take: which name a session answers to, decided before anything is written.
 *
 * A name used to be a slot — a file per label holding a holder — so taking one was a file write and a
 * refused one was a file's contents. Since #1099 a name lives on the session's own record
 * (`team/teammate.ts`), and what is left to decide is the rule: keep the name I wear, the name a
 * person typed, or the first name the team's list leaves free — and refuse a name somebody else wears.
 *
 * Pure, and one body for every door that names a session (a `/team join`, a `/team` take), because two
 * doors deciding this apart is how a session came to hold two names and draw none of them. Nothing
 * here writes: the caller takes the answer and puts it on the record.
 *
 * Two live records can wear one name — a `--take`, a sync client, or two panes drawing the same free
 * name in one instant. The rule is that the older claim keeps it: {@link wearerOf} settles it by the
 * record's start time and then its id, so the loser re-takes at its next register, every reader agrees
 * which of the two answers, and no session is left with a name nobody can resolve.
 */

import { labelKey, sameWord, shortId } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import type { SessionDetails } from "@gavin-hu/pi-bytefly/lib/record/session/details.ts";
import type { RosterSession } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { TEAM_KEY, teammateOf } from "@gavin-hu/pi-bytefly/lib/record/team/teammate.ts";
import type { Retirement } from "./retirement.ts";

export { teammateOf };

/** One record as a named row: the roster's row, and the team's word for it when it carries one. */
export type TeammateRow = RosterSession & { name?: string };

/**
 * The details write that names a session, or takes its name away.
 *
 * A patch rather than a block: `null` is the delete `session-details.ts` states, so giving the name up
 * leaves every other owner's key exactly as it was.
 */
export function teamPatch(name: string | undefined): SessionDetails {
	return { [TEAM_KEY]: name === undefined || name === "" ? null : { name } };
}

/**
 * The roster as a reader names it: each row carrying the team's word when its record carries one.
 *
 * One body for every surface that prints a session by name, because a name resolved twice is a name that
 * drifts. It takes rows the caller already read and nothing else — no directory, no second read — since
 * #1099 the word is on the record the read already opened.
 *
 * A record with no name is handed back exactly as the bus wrote it: absent is the answer, never the id
 * under another key, and {@link displayName} is where a caller turns that absence into a word.
 */
export function namedRows(rows: readonly RosterSession[]): TeammateRow[] {
	return rows.map((row) => {
		const name = teammateOf(row.details)?.name;
		return name === undefined ? row : { ...row, name };
	});
}

/**
 * The word a row is drawn by: the team's name, else the tail of the id.
 *
 * The fallback is the id rather than the record's label, because a label is the bus's derived word and
 * #1099 stopped deriving one: a session that never joins has no name, and an id tail says which session
 * it is where a title said what it was called once.
 */
export function displayName(row: { id: string; name?: string }): string {
	return row.name ?? shortId(row.id);
}

/**
 * The word for one session's id, from the rows a caller already read.
 *
 * {@link displayName}'s rule for a caller that holds an id rather than the row: the name the row
 * carries, else the id's tail — and an id the roster does not hold is the tail too, because a
 * session that stopped is still one a record can name. It reads nothing: the caller that prints a
 * holder has already read the roster, and a name resolved twice is a name that drifts.
 *
 * The rows are {@link namedRows}' — the roster as the read handed it back, each row carrying the
 * team's word when its record has one.
 */
export function wordFor(id: string, rows: readonly TeammateRow[]): string {
	return displayName(rows.find((each) => each.id === id) ?? { id });
}

/**
 * The word a record is filed under: the team's name it carries, else the tail of its id.
 *
 * The bus's own label, written by the one code that may read the block — a name and the bus's word for
 * a session are the same word since #1099, so `/mails` prints the name and a peer's older build
 * still has an address to send to.
 */
export function labelOf(record: { id: string; details?: SessionDetails }): string {
	return displayName({ id: record.id, name: teammateOf(record.details)?.name });
}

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
	/** The name a person typed at the door; absent is a bare join. */
	wanted?: string;
	/** Every live record that wears a name, this session's own row included. */
	worn: readonly Wearer[];
	/** The names a bare join draws from, in the order the project states them. */
	names: readonly string[];
	/** The retired names, keyed by {@link labelKey}, with the reason a refusal prints. */
	retired: ReadonlyMap<string, Retirement>;
	/**
	 * Whether only a name the project states may be taken: the model's door, never a person's.
	 *
	 * A person typing `/team join <label>` is the authority for the word; a model sending `team join`
	 * is not, and a session that could rename itself to any word would wear a name no team holds and
	 * no footer draws. So that door passes `stated` and this table refuses the rest.
	 */
	stated?: boolean;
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
 * 1. **The name a person typed**, refused when retired or worn by somebody else, unless `--take` (which
 *    displaces and is told). An explicit name is a rename, so it beats whatever the record already says.
 * 2. **Keep what I wear**, unless a live record with an older claim answers to it too — then the claim
 *    is the other session's and this one re-takes — or, at the model's stated door, unless the team's
 *    list does not state it.
 * 3. **The first name the list leaves free**, or no name at all: a session with no name is drawn by its
 *    id's tail, which is a word every surface can spell and nobody can claim.
 */
export function takeName(pool: NamePool): NameAnswer {
	if (pool.wanted !== undefined && pool.wanted !== "") return takeTyped(pool, pool.wanted);
	// The model's door may only wear a name the team states: an id's tail or any other label it wears is
	// not a name to keep, so it draws a free stated one below instead.
	if (pool.mine !== undefined && keepsMine(pool, pool.mine) && (pool.stated !== true || statesName(pool, pool.mine))) {
		return { kind: "kept", name: pool.mine };
	}
	const free = freeNames(pool);
	return free.length === 0 ? { kind: "unnamed" } : { kind: "take", name: free[0] as string };
}

/** Whether the team's list states `name`: the model's door may only take or keep a stated word. */
function statesName(pool: Pick<NamePool, "names">, name: string): boolean {
	return pool.names.some((stated) => sameWord(stated, name));
}

/**
 * Whether the name this session wears is still its own to keep.
 *
 * One way it is not: another live record claims it with an older start, so the claim is the other
 * session's and this one re-takes.
 */
function keepsMine(pool: NamePool, mine: string): boolean {
	const claim = wearerOf(mine, pool.worn);
	return pool.id === undefined || claim === undefined || claim.id === pool.id;
}

/** A name a person typed: theirs if it is nobody's, refused if it is somebody's or a person's decision. */
function takeTyped(pool: NamePool, wanted: string): NameAnswer {
	const retired = pool.retired.get(labelKey(wanted));
	if (retired !== undefined) return { kind: "refused", error: retirementOf(wanted, retired) };
	if (pool.stated === true && !statesName(pool, wanted)) {
		return { kind: "refused", error: statedOnly(pool) };
	}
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

/** Why a name the team does not state may not be taken: the list it does state, and the door a person has. */
function statedOnly(pool: NamePool): string {
	const names = pool.names.map((name) => `\`${name}\``);
	if (names.length === 0) return "the team states no names — `/team join <label>`, typed by a person, is the door.";
	return `the team's names are ${names.join(", ")} — \`/team join\` draws one, and a person types any other.`;
}

/** Why a retired name may not be taken, in the words every door prints. */
function retirementOf(name: string, retired: Retirement): string {
	return `the label "${name}" is retired (${retired.why}) — only ${retired.ask} can free it.`;
}

/**
 * The names a bare join may still take: the project's list, less every name a live session wears and a
 * person retired.
 *
 * One body for the draw and for the pool a join prints, so a name the line offers is a name the take
 * would accept — the two read the same three sets and cannot disagree.
 */
export function freeNames(pool: Pick<NamePool, "names" | "worn" | "retired">): string[] {
	const held = new Set(pool.worn.map((wearer) => labelKey(wearer.name)));
	return pool.names.filter((name) => !held.has(labelKey(name)) && !pool.retired.has(labelKey(name)));
}

/**
 * The notice a displaced session is owed when another takes its name: one sentence, so a take spoke at
 * two doors is told the same way.
 */
export function takenNotice(name: string, taker: string): string {
	return `${taker} took the label "${name}" — \`/team join ${name}\` takes it back.`;
}
