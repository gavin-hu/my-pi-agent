/**
 * Who a sign is addressed to: the session the bus lists under the card's owner, and the one
 * fact about it a lead can act on — whether its watch will report the message at its next turn.
 *
 * A card records what a claim or a handoff knew at the time, and both halves of that record can
 * age: the id of a session that has stopped, and the label it held while some later session holds
 * the same label. The bus resolves an id first and refuses an unknown one rather than falling back
 * to the name (`resolveRecipients`), so the id a card kept is not the more durable answer it looks
 * like. The roster is the board's own read of the same records — the one the page's Team tab and
 * the round already use — so resolving here costs one read and needs no bus to be loaded.
 *
 * Which record a name reaches is `lib/session/roster.ts`'s `peerOf`, the rule the round addresses
 * by as well: a card cannot be addressed one way by the sign that closes it and another by the
 * handoff that assigned it. What is the board's own is the fallback — a name no record answers to
 * keeps the card's word, so the bus names the ambiguity in its own sentence instead of the board
 * guessing, and a record whose process stopped keeps it too, because the bus writes that record no
 * file and nothing this module could say would send one.
 *
 * A lead is the one name this cannot be answered for alone: a project states the person's name, and
 * since #1077 a bus record is addressed by the derivation of a session's title or id, so no record
 * answers to the name. The fallback is the seat — its holder is an id, and a notice is addressed by
 * that id, so what the bus resolves is the live record rather than a word somebody typed — and the
 * seat's absence is the board's way of saying nothing can be reached.
 *
 * Pure: a filter over records a caller read, and the caller's clock for the liveness rule.
 */

import { type PeerRow, type RosterSession, type RosterState, peerNamed, peerOf, peerRowOf } from "../session/roster.ts";
import { shortId } from "../session/who.ts";
import type { CardOwner } from "../board/card.ts";
import type { Lead } from "../board/contract.ts";
import type { SeatHolder } from "./seat-lease.ts";

/** One addressee: what to send to, what to call it, and whether it is listening. */
export interface Recipient {
	/** What the bus is addressed with: the live record's id, else what the card or the seat says. */
	to: string;
	/** The name to report — the live record's own, so a rename is not read back as the old one. */
	label: string;
	/** Whether that peer will be woken for its mail; absent when its record does not say. */
	listening?: boolean;
	/**
	 * What the roster says about it: `live`, or `quiet`.
	 *
	 * A gone record is not a recipient at all, so a recipient is never `gone`. Quiet is the fact a
	 * result has to carry — a message written for a session whose heartbeat aged out was not handled
	 * to anybody who is known to be there.
	 */
	state?: RosterState;
}

/**
 * The peer a card's owner names, as the bus's records answer it.
 *
 * No roster is "cannot say", not "nobody": the card's word stands and the send reports what happens.
 */
export function recipientOf(owner: CardOwner, roster: readonly RosterSession[] | undefined, now: number): Recipient {
	const card: Recipient = { to: owner.id ?? owner.label, label: owner.label };
	return recipientRow(peerOf(rowsOf(roster, now), owner)) ?? card;
}

/**
 * The session that holds the lead's role, or nothing when neither the roster nor the seat names one.
 *
 * The record for the name is asked first, because a board with no lease can still have its lead on
 * the bus. That is the ordinary case and it keeps the record's own label, watch and liveness.
 * Then the seat answers, by the id its lease records — the one thing a rename cannot move — and a
 * holder the roster does not list keeps the id's tail, the word every other surface prints for it.
 *
 * `undefined` is the board's word for "nothing can be reached here", and it is not a roster that
 * could not be read: "no roster" is "cannot say", so the seat still answers, and only a name no
 * record holds with no lease behind it leaves the caller with nobody to send to.
 */
export function leadRecipient(
	lead: Lead,
	roster: readonly RosterSession[] | undefined,
	now: number,
	seat?: SeatHolder,
): Recipient | undefined {
	const peer = recipientRow(peerNamed(rowsOf(roster, now), lead));
	if (peer !== undefined) return peer;
	// The fallback is the id, and the label a result prints when no row answers is its tail: `CardOwner`
	// is the shape this resolver reads, and a holder has no word of its own to hand it.
	return seat === undefined ? undefined : recipientOf({ id: seat.id, label: shortId(seat.id) }, roster, now);
}

/** The roster as the rows a name is resolved in, with one state per record rather than one per question. */
function rowsOf(roster: readonly RosterSession[] | undefined, now: number): PeerRow[] | undefined {
	return roster?.map((session) => peerRowOf(session, now));
}

/** One row as an addressee, or nothing when it is not one this build may send to. */
function recipientRow(row: PeerRow | undefined): Recipient | undefined {
	if (row === undefined || row.state === "gone") return undefined;
	return {
		to: row.id,
		label: row.label,
		...(row.state === undefined ? {} : { state: row.state }),
		...(row.listening === undefined ? {} : { listening: row.listening }),
	};
}
