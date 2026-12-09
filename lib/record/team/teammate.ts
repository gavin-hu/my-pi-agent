/**
 * The team's word on one session: its key in the record's details block, the rows that carry it,
 * and the word one id reads as.
 *
 * Since #1098 a record holds an opaque `details` block, one key per extension that owns a surface. The
 * team's key holds the only thing the team ever needed a session to remember: the name it answers to.
 * It lives *on the session* and not in a store of its own, so a name is born when a session registers
 * it and dies with the row — a session that stops cannot hold a word for ever, which is what a file of
 * one slot per label got wrong (#1099).
 *
 * The envelope is [`details.ts`](../session/details.ts)'s and the file is
 * [`files.ts`](../session/layout.ts)'s. This module is the one place that knows the key's name and its
 * payload, so `session-bus` can store the block without learning what a team is
 * (`test/layering.test.ts`), and a board page can read it without the bus loaded.
 *
 * Pure: no I/O and no state. When a session has no name its row needs a word anyway, and the one body
 * for "how an id reads" is [`who.ts`](../session/who.ts)'s — an id tail is display only and never
 * resolves, so no caller addresses mail with it.
 */

import type { SessionDetails } from "../session/details.ts";
import type { RosterSession } from "../session/roster.ts";
import { shortId } from "../session/who.ts";

/** The details key the team owns: one key per owner, so the payload can grow without a rename. */
export const TEAM_KEY = "team";

/** What the team writes on a session it has named. */
export interface Teammate {
	/** The name every surface prints for this session: the word its join took. */
	name: string;
}

/** One record as a named row: the roster's row, and the team's word for it when it carries one. */
export type TeammateRow = RosterSession & { name?: string };

/**
 * The team's word for one record, from the details block the caller read.
 *
 * Absent, and also not-this-build's: a key this build cannot read is answered with nothing rather than
 * a guess at a name, so a hand-edited record draws its id instead of a word nobody chose.
 */
export function teammateOf(details: SessionDetails | undefined): Teammate | undefined {
	const value = details?.[TEAM_KEY];
	if (typeof value !== "object" || value === null) return undefined;
	// The cast is only the lookup: `name` is read as `unknown` and checked here, so a payload of the
	// wrong shape answers nothing.
	const name = (value as Record<string, unknown>).name;
	return typeof name === "string" && name !== "" ? { name } : undefined;
}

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
 * a session are the same word since #1099, so `/sessions` prints the name and a peer's older build
 * still has an address to send to.
 */
export function labelOf(record: { id: string; details?: SessionDetails }): string {
	return displayName({ id: record.id, name: teammateOf(record.details)?.name });
}
