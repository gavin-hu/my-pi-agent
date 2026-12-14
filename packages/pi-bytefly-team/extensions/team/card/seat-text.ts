/**
 * What the doors say about the seat: its lines, its notices, and the two card rules it obeys.
 *
 * The record itself — the lease, its four verbs and their refusals — is `lib/record/team/seat.ts`,
 * because the round and `/team leave` read it too (#1553). What stays here is the wording the board's
 * doors print, plus the two questions that need a card: the seat cannot `edit` while it works one, and
 * the pen renews its own term before a call spends it.
 */

import { cardRef, holds } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import type { BoardAuthority } from "@gavin-hu/pi-bytefly/lib/record/board/settings.ts";
import {
	RENEW_AFTER_MS,
	type SeatFile,
	type SeatHolder,
	type SeatLease,
	type SeatNamer,
	type SeatRefusal,
	readSeat,
	renewSeat,
	sameSeat,
} from "@gavin-hu/pi-bytefly/lib/record/team/seat.ts";
import type { BoardStore } from "./door.ts";
import { notToldLine } from "./lead.ts";

/** The record and its verbs, re-exported so a door keeps one import site for the seat. */
export * from "@gavin-hu/pi-bytefly/lib/record/team/seat.ts";

/**
 * How the record reads in a sentence: `gavin holds it, 14m left` or `gavin held it, lapsed 2m ago`.
 *
 * The remaining term is what a reader decides on — a seat with four minutes left is one to renew
 * before a sign, and a lapsed one is a take — so it rides the same clause as the word.
 */
export function holderText(lease: SeatLease, namer: SeatNamer, now: number): string {
	const term = lease.leaseUntil - now;
	const word = namer(lease.holder.id);
	return term > 0 ? `${word} holds it, ${termText(term)} left` : `${word} held it, lapsed ${termText(-term)} ago`;
}

/** A term as a reader says it: `30m`, and nothing finer than a minute. */
export function termText(term: number): string {
	return `${Math.max(1, Math.round(term / 60_000))}m`;
}

/**
 * The line a take answers with: who holds it, the term left, and the one word that gives it back.
 *
 * One line for a take and for a renewal, because they are the same news to the person who typed `take` —
 * the seat is theirs for another term. What differs, who was displaced and told, is a clause the caller
 * appends rather than a second vocabulary for the same office.
 */
export function seatLine(lease: SeatLease, namer: SeatNamer, now: number): string {
	return `seat: ${namer(lease.holder.id)} · ${termText(lease.leaseUntil - now)} left · \`/lead drop\` gives it back`;
}

/**
 * The one sentence a refusal is worded as: the fact, with no advice after it.
 *
 * The advice is the answering door's — a live holder is displaced by `/lead steal`, which only a
 * person can type, and a landing adds what it was trying to do — so a caller appends its own and the
 * fact cannot drift between them.
 */
export function refusalLine(refusal: SeatRefusal, namer: SeatNamer, now: number): string {
	switch (refusal.kind) {
		case "none":
			return "there is no seat on this board";
		case "live":
		case "expired":
			return holderText(refusal.lease, namer, now);
		case "unreadable":
			return `the seat record cannot be read (${refusal.why})`;
		case "busy":
			return "the seat is being written by another session; ask again";
		case "failed":
			return `the seat could not be written (${refusal.why}) — ask again`;
	}
}

/**
 * The sentence a take answers a refusal with: the fact, then the one door that gets past it.
 *
 * `steal` is a word only a person types (#1133), so the advice names `/lead steal` and not the
 * argument a tool used to carry: a model told to pass `steal: true` would be told to do what it may
 * not, and the refusal is where that rule is read. Only the landing's verdict, which answers with its
 * own frame, words its own.
 */
export function takeRefusedLine(refusal: SeatRefusal, namer: SeatNamer, now: number): string {
	const fact = refusalLine(refusal, namer, now);
	if (refusal.kind === "live")
		return `${fact} — \`/lead steal\` takes it over, and ${namer(refusal.lease.holder.id)} is told.`;
	if (refusal.kind === "unreadable") return `${fact} — \`/lead steal\` replaces it.`;
	return `${fact}.`;
}

/** What a displaced holder is told, when another session takes the seat it had. */
export function displacedNotice(taker: string): string {
	return `${taker} has taken the board's seat — \`/lead take\` if you mean to hold it again.`;
}

/** What the peer a seat is handed to is told. */
export function handedNotice(from: string): string {
	return `${from} handed you the board's seat — present, dispatch, and \`/lead drop\` when you are done.`;
}

/**
 * The clause a displacement owes, or nothing when nobody was displaced.
 *
 * The send is the caller's: a hand is written by `/lead hand`, and every line that displaces names the taker —
 * and each has its own bus seam, so they hand one in rather than this module reaching for a
 * transport it would have to keep. `was told` and `notToldLine` are the two facts `land`
 * reports, so a bus that refused reads the same way at every door.
 */
export async function tellDisplaced(
	send: (to: string, text: string) => Promise<string | undefined>,
	displaced: SeatLease | undefined,
	taker: string,
	namer: SeatNamer,
): Promise<string> {
	if (displaced === undefined) return "";
	const word = namer(displaced.holder.id);
	const reason = await send(displaced.holder.id, displacedNotice(taker)).catch(() => "the bus refused");
	return reason === undefined ? ` · ${word} was told` : ` · ${notToldLine(word, reason)}`;
}

/**
 * Why this session may not take the seat it means to, or `undefined` when it may.
 *
 * The seat narrows the tool set to coordination and refuses `edit`, and the stand-down that would
 * give the tools back is the leave a card in `execute` refuses — so a session working a card cannot
 * hold the office as well, and the card is what it gives back first (#1133: four eyes, and the seat
 * is one pair of them). One door asks — `/lead` — so the card read is handed in and the sentence
 * lives here once.
 */
export async function seatTakeRefusal(input: { store: BoardStore; me: Actor }): Promise<string | undefined> {
	const working = (await input.store.list()).find((card) => card.lane === "execute" && holds(card, input.me));
	if (working === undefined) return undefined;
	return `the seat cannot \`edit\`, and ${cardRef(working.id)} execute is yours — \`card release ${working.id}\` frees it before taking the seat.`;
}

/**
 * Renew the lease of the session spending it, whatever the board's authority is.
 *
 * One body for the two doors that spend the office: the pen's heartbeat before a call, and the landing
 * about to merge under the lease it holds (#1750). The test is the record naming this holder and the term
 * being near its end — a lapsed term is past `RENEW_AFTER_MS`, so one threshold serves a nearly-spent and
 * an already-lapsed lease alike — and a fresh term costs one read and no write. Every refusal is the
 * store's answer and not this call's business: the door has already decided the call may be spent, and a
 * heartbeat that could refuse it would be a second gate.
 */
export async function renewIfOurs(file: SeatFile & { holder: SeatHolder | undefined }): Promise<void> {
	if (file.holder === undefined) return;
	const read = await readSeat(file.dir).catch(() => undefined);
	if (read?.kind !== "lease" || !sameSeat(read.lease.holder, file.holder)) return;
	// The same threshold the turn's reconcile uses, so a call at the top of a term moves nothing.
	if (read.lease.leaseUntil - file.now >= RENEW_AFTER_MS) return;
	await renewSeat({ dir: file.dir, lockDir: file.lockDir, now: file.now, holder: file.holder }).catch(() => undefined);
}

/**
 * Renew an unattended board's office before a call spends its pen.
 *
 * A turn is one stretch of work and the term is ten minutes, so a session that signs and lands at the
 * end of a long turn would otherwise be spending a lease that lapsed while it worked — and a lapsed
 * lease is one another `/lead` may take (`takeRefusal` lets an expired record go). The renewal is the
 * pen's own heartbeat, and it is only the unattended board's: on a `person` board the lead does not
 * act, so there is nothing to keep alive. The renewal itself is {@link renewIfOurs}; this is its
 * authority gate and nothing more, so the threshold cannot be written a second time here.
 */
export async function renewForPen(
	file: SeatFile & { holder: SeatHolder | undefined; authority: BoardAuthority },
): Promise<void> {
	if (file.authority !== "lead") return;
	await renewIfOurs(file);
}
