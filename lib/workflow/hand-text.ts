/**
 * The model-facing text for one `hand` call.
 *
 * A handoff is stated as what happened and what did not: `handed off` names the peer and the card, a
 * failed send says the card is untouched, and an assignment that lost a race after the send says the
 * peer should claim it. Nothing here claims the peer read the message — `delivered` means a message
 * file was written for it.
 */

import { sanitizeLine } from "../core/format.ts";
import { ALARM_REASON } from "../session/roster.ts";
import { type DeliveryFailure, notDeliveredLine } from "../session/client.ts";
import { type Card } from "../board/card.ts";
import { cardRef } from "../board/card.ts";

/**
 * Why a handoff needs a team, in the words a model acts on.
 *
 * The gate is right and the generic sentence is not: a handoff writes an owner the bus can name and a
 * message the bus settles, so a card handed with neither could never be taken back — `holds` cannot
 * match a label owner against a session with an id, and `heldState` finds no holder fact, which is the
 * branch that leaves the card to the lead. `take` owes nobody a message and names this session, so it
 * needs no team; the two verbs differ on purpose, and saying so is what stops a model reading "hand
 * refused" beside "take allowed" as a bug to route around.
 */
export function noTeamLine(): string {
	return (
		"hand needs a team: a handoff records an owner the bus can name and the message that settles it, " +
		"so a card handed with neither could never be taken back. `/team join <label>` puts this session on one."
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
export function namesOf(labels: readonly string[]): string {
	return labels.map(sanitizeLine).join(", ");
}

/**
 * What a sender reads when the bus could not name the peer the handoff went to.
 *
 * The card is real and the message is in an inbox; what is missing is the session it belongs to, so the
 * only write left is the lead's or the person's release, and the peer takes it back with an id. The
 * sentence says that rather than leaving the sender to find out at its next move.
 */
const UNRESOLVED_LINE =
	"  The bus could not name that session: only the lead can move the card — ask the lead to `release` it, " +
	"then `take` it back by id.";

export function formatHandoff(
	card: Card,
	delivered: readonly string[],
	notListening: readonly string[] = [],
	quiet: readonly string[] = [],
	failed: readonly DeliveryFailure[] = [],
): string {
	return [
		`${cardRef(card.id)} handed off to ${namesOf(delivered)}.`,
		`  ${card.title}`,
		card.paths.length > 0 ? `  paths: ${card.paths.join(", ")}` : undefined,
		"  The card is already owned by the peer; the handoff is in its inbox.",
		card.owner?.handoff?.unresolved === true ? UNRESOLVED_LINE : undefined,
		notListeningLine(notListening),
		quietLine(quiet),
		indent(notDeliveredLine(failed)),
	]
		.filter((line): line is string => line !== undefined)
		.join("\n");
}

/**
 * The line that names a peer which will not be woken, or nothing when every peer is listening.
 *
 * One sentence for both forms: what the mail does instead, and no pronoun, because the list can hold
 * one peer or three.
 */
export function notListeningLine(labels: readonly string[]): string | undefined {
	if (labels.length === 0) return undefined;
	return `  Not listening: ${namesOf(labels)} — ${ALARM_REASON["not-listening"]}.`;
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
	return `  Quiet: ${namesOf(labels)} — ${ALARM_REASON.quiet}.`;
}

/** A continuation line, when a shared sentence has one to add. */
function indent(line: string | undefined): string | undefined {
	return line === undefined ? undefined : `  ${line}`;
}

/** The write that landed and the message that did not: the one half-failure, in the direction that keeps. */
export function formatOfferUnsent(card: Card, reason: string): string {
	return `${cardRef(card.id)} is offered and recorded, but the broadcast did not reach anybody: ${reason}\n  Offer it again to retry; the event is keyed, so a copy still waiting folds.`;
}

export function formatHandoffUnsent(card: Card, to: string, reason: string): string {
	return `${cardRef(card.id)} is ${to}'s, but the handoff did not reach it: ${reason}\n  Hand it again to retry; the message is keyed, so a copy still waiting folds.`;
}

/** The send that never landed: the card was not touched. */
export function formatHandoffFailure(card: Card, to: string, reason: string): string {
	return `${cardRef(card.id)} was not handed off to ${to}: ${reason}\n  The card is unchanged.`;
}

/** The broadcast that never landed: no card was touched, and nobody heard. */
export function formatOfferFailure(card: Card, reason: string): string {
	return `${cardRef(card.id)} was not offered: ${reason}\n  The card is unchanged.`;
}

/**
 * A handoff the join stopped before it was sent.
 *
 * `hand` joins first because the message names this session as the way back, so a session the bus will
 * not hold is a reply the peer's `session send` refuses. That makes this a failure of the call rather
 * than of the card, and the sentence says nothing reached anybody.
 *
 * The remedy is the join's own (`TeamState.fix`), not guessed here: the door a reader reaches for by
 * habit is `/team join`, which is the wrong one when no bus is loaded at all and a one-way door for a
 * lead, whose signature is the label the gates compare.
 */
export function formatNotSent(subject: string, state: { error: string; fix?: string }): string {
	const fix = state.fix === undefined ? "" : ` ${state.fix}`;
	return `${subject}: this session is not on the team — ${state.error}\n  Nothing was sent.${fix}`;
}

/**
 * A card offered to the team: who heard, and that nobody holds it yet.
 *
 * An offer records the moment and no ownership, so the sentence has to say the ownership question is
 * still open — a reader who took "offered" for "assigned" would stop looking at the card.
 */
export function formatOffer(
	card: Card,
	delivered: readonly string[],
	notListening: readonly string[] = [],
	quiet: readonly string[] = [],
	failed: readonly DeliveryFailure[] = [],
): string {
	return [
		`${cardRef(card.id)} offered to ${namesOf(delivered)}.`,
		`  ${card.title}`,
		card.paths.length > 0 ? `  paths: ${card.paths.join(", ")}` : undefined,
		"  The card is unowned until one of them claims it.",
		notListeningLine(notListening),
		quietLine(quiet),
		indent(notDeliveredLine(failed)),
	]
		.filter((line): line is string => line !== undefined)
		.join("\n");
}
