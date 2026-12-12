/**
 * The model-facing text for one `hand` call.
 *
 * An offer is stated as what it is and what it is not: the card is unowned, the session named was
 * told first, and anybody may still take it. A failed send says the offer is on the card but unread,
 * and a failed write says the card is untouched.
 */

import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { ALARM_REASON } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { type DeliveryFailure, notDeliveredLine } from "@gavin-hu/pi-bytefly/lib/record/session/client.ts";
import { type Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { cardRef } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";

/**
 * Why an offer needs a team, in the words a model acts on.
 *
 * The gate is right and a generic sentence is not: an offer is addressed — to one peer, or to every
 * live one — so a session the bus cannot name has nobody to reach, and the notice it owes could never
 * be answered. `take` owes nobody a message and names this session, so it needs no team; the two verbs
 * differ on purpose, and saying so is what stops a model reading "hand refused" beside "take allowed"
 * as a bug to route around. The cause is the caller's, from `domain/join.ts`'s `causeOf`, so this file
 * owns the frame and the funnel owns the four answers.
 */
export function noTeamLine(cause: string): string {
	return (
		`hand needs a team: ${cause} — an offer is addressed to a peer the bus can name, and the notice it owes is ` +
		"one that peer reads. `/team join <label>` puts this session on one."
	);
}

/**
 * A list of peers as a line prints it.
 *
 * A label is another session's text, like a message body or a path: it is sanitized where a sentence is
 * built, not left to the renderer, because the model reads these lines as well. `notDeliveredLine` does
 * the same to the failures beside them, so the two halves of one result cannot disagree about what a
 * peer's name is allowed to contain.
 */
export function handNames(labels: readonly string[]): string {
	return labels.map(sanitizeLine).join(", ");
}

/**
 * The line that names a peer which will not be woken, or nothing when every peer is listening.
 *
 * One sentence for both forms: what the mail does instead, and no pronoun, because the list can hold
 * one peer or three.
 */
export function notListeningLine(labels: readonly string[]): string | undefined {
	if (labels.length === 0) return undefined;
	return `  Not listening: ${handNames(labels)} — ${ALARM_REASON["not-listening"]}.`;
}

/**
 * The line that names a peer whose record aged out, or nothing when none did.
 *
 * The other half of {@link notListeningLine}, and the reason both exist: the bus wrote a message file
 * either way, so `delivered` alone reads as heard — while a quiet record says nothing is known to be
 * there to read it.
 */
export function quietLine(labels: readonly string[]): string | undefined {
	if (labels.length === 0) return undefined;
	return `  Quiet: ${handNames(labels)} — ${ALARM_REASON.quiet}.`;
}

/** A continuation line, when a shared sentence has one to add. */
function indent(line: string | undefined): string | undefined {
	return line === undefined ? undefined : `  ${line}`;
}

/** The write that landed and the message that did not: the one half-failure, in the direction that keeps. */
export function formatOfferUnsent(card: Card, reason: string): string {
	return `${cardRef(card.id)} is offered and recorded, but the message did not reach anybody: ${reason}\n  Offer it again to retry; the event is keyed, so a copy still waiting folds.`;
}

/** The write that never landed: no card was touched, and nobody heard. */
export function formatOfferFailure(card: Card, reason: string): string {
	return `${cardRef(card.id)} was not offered: ${reason}\n  The card is unchanged.`;
}

/**
 * A card offered, to one peer or to the team: who heard, and that nobody holds it.
 *
 * An offer records the moment and either an addressee or a broadcast, and no ownership at all, so the
 * sentence has to say the ownership question is still open — a reader who took "offered" for
 * "assigned" would stop looking at the card, and one who took a named offer for an order would think
 * they had spent a slot on it.
 */
export function formatOffer(
	card: Card,
	delivered: readonly string[],
	notListening: readonly string[] = [],
	quiet: readonly string[] = [],
	failed: readonly DeliveryFailure[] = [],
): string {
	return [
		`${cardRef(card.id)} offered to ${handNames(delivered)}.`,
		`  ${card.title}`,
		card.paths.length > 0 ? `  paths: ${card.paths.join(", ")}` : undefined,
		card.offeredTo === undefined
			? "  The card is unowned until one of them claims it."
			: "  The card stays unowned: it was told first, and claiming it is what takes it.",
		notListeningLine(notListening),
		quietLine(quiet),
		indent(notDeliveredLine(failed)),
	]
		.filter((line): line is string => line !== undefined)
		.join("\n");
}
