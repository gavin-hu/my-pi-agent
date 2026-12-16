/**
 * The workflow's notices: what each transition tells the session that must act on it.
 *
 * One table, one record per row, so a transition's sentence, its audience, its key and the field
 * that settles it have one home. The doors — `board` and `team` — write the card and then hand the
 * notice to their transport; nothing else builds workflow mail, and nothing here knows the bus
 * beyond the kind it writes with.
 *
 * Six rows, because six transitions say something. Three are *owed* — a handoff, an approval and a
 * spot-check have a field on the card that records the message landed — and their `told` half is
 * what makes a repeat a retry. `ready`, `offer` and `reclaim` carry none: they are sent once and
 * never counted as unheard, because the card has nowhere to say they were heard.
 *
 * Pure: no clock (the caller passes the moment), no files, and no extension.
 */

import { clipText } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { MessageKind } from "@gavin-hu/pi-bytefly/lib/record/session/mail.ts";
import { MAX_MESSAGE_TEXT } from "../inbox/mail.ts";
import { type Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { cardRef } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { SIGN_WORDS, TELL_FIELDS } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { PERSON_SIGN, type SignKind } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { type PeerRow, peerNamed } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";

/** One transition a notice is composed for. */
export type NoticeKind = "ready" | "offer" | "approve" | "review" | "land" | "reclaim";

/**
 * Who a notice is for, as a role rather than a session.
 *
 * Resolving a role to a label is the door's business, where the roster is read: the domain must
 * not grow a transport. `others` is the one that resolves to a broadcast.
 */
export type NoticeAudience = "owner" | "lead" | "others" | "former-owner";

/** What one row's sentence needs beyond the card. */
export interface NoticeContext {
	/** The signer's word, for a sign; the session that took the card, for a reclaim. */
	by?: string;
	/** The peer an offer was addressed to, when it named one. */
	to?: string;
	/** The handoff's or offer's note. */
	note?: string;
	/** The merge a landing made, for the `land` row's sentence. */
	merged?: string;
	/** Whether the landing also closed the card; a refused close leaves the holder to `close` it. */
	closed?: boolean;
}

/**
 * One row of the table.
 *
 * `told` is the row's half of "the message landed": absent means the notice is never owed twice.
 * Present, `read` says whether the card records it and `patch` is the write that records one — so
 * `announced` settles whatever the row says without a switch of its own.
 */
export interface Notice {
	kind: MessageKind;
	audience: NoticeAudience;
	key: (card: Card) => string;
	told?: {
		read: (card: Card) => { at: number } | undefined;
		patch: (card: Card, at: number) => Partial<Card>;
	};
	text: (card: Card, context: NoticeContext) => string;
}

/**
 * The moment a notice's key names: the durable one for that transition — a handoff's own stamp, an
 * offer's timestamp, a sign's — never the card's `updatedAt`, which any later note moves. A retry
 * after a note is therefore the same key, and the bus folds it into the copy still waiting.
 */
function noticeKey(card: Card, notice: NoticeKind, at: number | undefined): string {
	return `card:${card.id}:${notice}:${at ?? card.updatedAt}`;
}

/** The six rows: two with a told half, and four sent once. */
export const NOTICES: Record<NoticeKind, Notice> = {
	ready: {
		kind: "event",
		audience: "lead",
		key: (card) => noticeKey(card, "ready", card.updatedAt),
		text: (card) => readyText(card),
	},
	offer: {
		kind: "event",
		audience: "others",
		key: (card) => noticeKey(card, "offer", card.offeredAt),
		text: (card, context) => offerText(card, context.note, context.to),
	},
	approve: {
		kind: "event",
		audience: "owner",
		key: (card) => noticeKey(card, "approve", card.contract?.approved?.at),
		told: TELL_FIELDS.approve,
		text: (card, context) => signedText(card, "approve", context.by ?? PERSON_SIGN),
	},
	review: {
		kind: "event",
		audience: "owner",
		key: (card) => noticeKey(card, "review", card.review?.at),
		told: TELL_FIELDS.review,
		text: (card, context) => signedText(card, "review", context.by ?? PERSON_SIGN),
	},
	land: {
		kind: "event",
		audience: "owner",
		// Keyed on the spot-check the landing carried out: a card re-reviewed and landed again is a
		// new merge to close, and a repeat of the same landing is the same key the bus folds into one.
		key: (card) => noticeKey(card, "land", card.review?.at),
		text: (card, context) => landedText(card, context.merged, context.closed),
	},
	reclaim: {
		kind: "event",
		audience: "former-owner",
		key: (card) => noticeKey(card, "reclaim", card.updatedAt),
		text: (card, context) => reclaimText(card, context.by ?? PERSON_SIGN),
	},
};

/** One notice, composed: what the door sends, with the key and the text already resolved. */
export interface Composed {
	kind: MessageKind;
	audience: NoticeAudience;
	key: string;
	text: string;
}

/** Compose one row for one card. */
export function composeNotice(kind: NoticeKind, card: Card, context: NoticeContext): Composed {
	const row = NOTICES[kind];
	return {
		kind: row.kind,
		audience: row.audience,
		key: row.key(card),
		text: clipText(row.text(card, context), MAX_MESSAGE_TEXT),
	};
}

/** One row's text, without composing a delivery: the doors that only need the words. */
export function noticeText(kind: NoticeKind, card: Card, context: NoticeContext): string {
	return clipText(NOTICES[kind].text(card, context), MAX_MESSAGE_TEXT);
}

/** What a contract that just became approvable sends the lead: the card, and the two doors a sign has. */
export function readyText(card: Card): string {
	return (
		`Contract ready: #${card.id} "${card.title}" — its four lines are whole and nothing is signed.\n` +
		`Next: present it with \`card\` action \`present\`, and \`/board sign ${card.id}\` at the keyboard approves it.`
	);
}

/** What a sign sends the card's owner: who signed, and the move it unlocked. */
export function signedText(card: Card, sign: SignKind, by: string): string {
	return SIGN_WORDS[sign].signed(card, by);
}

/**
 * What a landing sends the card's holder: the merge that carries it, and whether the card closed.
 *
 * The sha is named because `done` resolves the landing from the chain, so a close that was refused
 * still has a merge for the holder's `close` to name. Without one — a caller that composed the
 * row without it — the sentence still says the merge is on `main` rather than inventing a sha.
 */
export function landedText(card: Card, merged: string | undefined, closed: boolean | undefined): string {
	const merge = merged === undefined ? "the merge" : `merge ${merged.slice(0, 8)}`;
	const next =
		closed === true
			? `Closed: the card is done; the landing recorded that merge.`
			: `Next: close it — \`card\` action \`close\`; it records that merge.`;
	return `Landed: ${cardRef(card.id)} "${card.title}" — ${merge} on main.\n${next}`;
}

/**
 * What a reclaim sends the session that held the card.
 *
 * The transition takes work away from somebody, so its sentence says what happened and that the
 * card is not theirs to move any more. It names who took it back, because the owner's next move is
 * to ask that session, not to retry the write the card will refuse.
 */
export function reclaimText(card: Card, by: string): string {
	return [
		`Taken back: ${cardRef(card.id)} "${card.title}" was reclaimed by ${by}, and is back in the pool.`,
		`It is nobody's now: say so with \`team send\` if you had work in it that the seat should see.`,
	].join("\n");
}

/**
 * What a session reads when a card is offered, to it alone or to the whole team.
 *
 * An offer names whoever it was addressed to and holds that session to nothing: the card is nobody's
 * until somebody claims it, and the first claim wins whether or not it was the session told.
 */
export function offerText(card: Card, note?: string, to?: string): string {
	const lines = [
		`Offer: ${cardRef(card.id)} "${card.title}" is unclaimed.`,
		to === undefined
			? `First to claim it takes it: run \`card\` action \`take\` with id "${card.id}", then write its contract and note each phase.`
			: `It was offered to you first, and anyone may still claim it: run \`card\` action \`take\` with id "${card.id}", then write its contract and note each phase.`,
		signatureLine(),
		card.paths.length > 0 ? `Paths: ${card.paths.join(", ")}` : undefined,
		card.planPath === undefined ? undefined : `Plan: ${card.planPath}`,
		note === undefined ? undefined : `Note: ${note}`,
	].filter((line): line is string => line !== undefined);
	return clipText(lines.join("\n"), MAX_MESSAGE_TEXT);
}

/**
 * The moves a card has left, and which of them the peer may make itself.
 *
 * The two gates are the pen's, so the sentence names the ask rather than a role: a session presents
 * the card with \`card\` action \`present\`, and the pen signs it — the person at the keyboard, or the
 * seat on a board whose \`pen.who\` is \`lead\`.
 */
function signatureLine(): string {
	return `Its three moves: \`blocked\` is yours to set; \`execute\` needs the contract approved, and \`done\` needs a spot-check — present each with \`card\` action \`present\`, then sign it: the person at a keyboard, or the seat on a \`lead\` board.`;
}

/**
 * The peer a name reaches: the record the bus lists, else the label that was asked for.
 *
 * A name nobody answers to is still an address a person may type, so it resolves to the label — but a
 * card no longer records one as an owner: an offer names it and holds it to nothing.
 */
export function actorFor(peers: readonly PeerRow[] | undefined, to: string): Actor {
	const peer = peerNamed(peers, to);
	return peer === undefined ? { label: to.trim() } : { id: peer.id, label: peer.label };
}
