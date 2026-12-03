/**
 * What a session is doing, as the one word its row prints.
 *
 * {@link peerMark} answers what the *next call* acts on — a stopped peer is refused, a silent one
 * reads the mail later. This answers the other half of a teammate's row: whether it is inside a turn.
 * The two share a slot on a row and a role, so they are one word here rather than two that every
 * surface has to choose between, and the order between them is the rule.
 *
 * The order, and why: a dead process outranks the stamp it left behind (a crashed session's `turnAt`
 * is not a turn anyone is in), a peer whose mail waits is said before the work it is in the middle of
 * (the mark is what a caller acts on), and a session that is simply there says nothing at all — an
 * idle peer is every peer, and a word on every row would say nothing.
 *
 * Its own module because `roster.ts` is at the line bar and this is a different question from the
 * record's liveness: that one reads files, this one reads a field the caller already has.
 */

import { type PeerMark, type PeerRow, peerMark } from "./roster.ts";

/** The word a row prints: a mark, or `working` inside a live turn. */
export type PresenceWord = PeerMark | "working";

/** The word a record's row carries, or undefined when it earns none. */
export function presenceWord(
	session: Pick<PeerRow, "state" | "listening"> & { turnAt?: number },
): PresenceWord | undefined {
	const mark = peerMark(session);
	if (mark !== undefined) return mark;
	// Only a live record is at work: the heartbeat is the gate, so a stale stamp never reads as busy.
	return session.state === "live" && session.turnAt !== undefined ? "working" : undefined;
}
