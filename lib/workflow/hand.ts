/**
 * `card hand`: record the card's next owner, then tell it — or, with `to: "*"`, offer it to everyone.
 *
 * One verb over the two things a lead used to spell separately: a handoff to one peer and a broadcast
 * to the live ones. The difference is the audience and nothing else — one records an owner, the other
 * records the moment the offer was made — so the audience is a field and the verb stays one. State
 * first either way: the peer reads a card that already holds it, and a send that fails leaves the card
 * owned with the handoff owed, which is what makes a repeat of the same call the retry rather than a
 * second attempt at a first one.
 *
 * A send a rule would refuse is never made: the write is prechecked through the store's own
 * `refusalFor`, the same decision `mutate` will make and with the store's own limits, so a handoff for
 * a card nobody could take costs no message. The row's `told` half decides whether a delivered message
 * is settled — a handoff settles so a repeat can re-send, an offer has nothing to re-send — and that is
 * read from the notice table rather than passed as a flag.
 */

import { messageOf } from "../errors.ts";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { type Card, type CardOwner } from "../board/card.ts";
import { cardRef } from "../board/card.ts";
import type { NoticeField } from "../board/contract.ts";
import { createDeliver, type Deliver, type DeliveryFailure } from "../session/client.ts";
import { sameWord } from "../session/who.ts";
import { refusal } from "./answer.ts";
import type { CallResult, CallSeams } from "./call.ts";
import type { BoardStore } from "./door.ts";
import { refusalFor } from "./door.ts";
import {
	formatHandoff,
	formatHandoffFailure,
	formatHandoffUnsent,
	formatNotSent,
	formatOffer,
	formatOfferFailure,
	formatOfferUnsent,
	noTeamLine,
} from "./hand-text.ts";
import { actorFor, composeNotice, NOTICES, type NoticeKind, ownerFor } from "./notice.ts";
import type { CardOp } from "./answer.ts";
import type { Actor } from "../board/contract.ts";
import { ambiguousLabel, lookupPeer, type PeerRow, peersWithAlarm } from "../session/roster.ts";
import type { BoardSession } from "./session.ts";

/** What one `hand` call carries: the call's own record, plus the card it names and who to. */
export interface HandCall {
	pi: ExtensionAPI;
	runtime: BoardSession;
	ctx: ExtensionContext;
	deps: CallSeams;
	me: Actor;
	now: number;
	store: BoardStore;
	/** The label the bus shows for the holder, as the write's op carries it. */
	labelled: { ownerLabel?: string };
	/** The card id the call typed, already normalized. */
	id: string;
	/** The peer, or `*` for every live session. */
	to: string;
	/** The line to send with it. */
	note: string | undefined;
}

/** Hand the card to a peer, or offer it to every live one. */
export async function handCard(call: HandCall): Promise<CallResult> {
	const { store, me, now, id, to, note, labelled } = call;
	const deliver = call.deps.notify ?? createDeliver(call.pi);
	const card = await store.read(id);
	if (card === undefined) return refusal("hand", me, `${cardRef(id)} does not exist.`);
	if (to === "") {
		return refusal(
			"hand",
			me,
			"hand needs a peer: pass `to` — a teammate's name or id, or `*` for every live session.",
			card,
		);
	}
	// A handoff to yourself is not a claim: it writes a message into your own inbox and records you as
	// the owner without the claim's next step. `take` is that act.
	if ((me.id !== undefined && to === me.id) || sameWord(to, me.label)) {
		return refusal("hand", me, `${cardRef(id)} cannot be handed to yourself: \`take\` is that act.`, card);
	}
	// The gate, and the first thing a verb that reaches another session asks: a card's owner is a name
	// peers resolve, and a handoff from a session on no team reaches one a peer cannot answer.
	const gate = await import("./join.ts");
	if (!(await gate.onTeam(call.runtime, call.ctx))) return refusal("hand", me, noTeamLine(), card);
	try {
		if (to === "*") return await offer(call, card, deliver, note, labelled);
		return await assign(call, card, deliver, now, note, labelled);
	} catch (error) {
		return refusal("hand", me, messageOf(error));
	}
}

/** `to: "*"`: record that the card was offered, then broadcast it. */
async function offer(
	call: HandCall,
	card: Card,
	deliver: Deliver,
	note: string | undefined,
	labelled: { ownerLabel?: string },
): Promise<CallResult> {
	const { store, me } = call;
	const refused = await refusalFor(store, card, { kind: "offer" }, me);
	if (refused !== undefined) return refusal("hand", me, refused, card);
	// State first: the moment is recorded before the broadcast, and a broadcast that fails is an offer
	// nobody heard rather than an offer that was never made.
	const written = await writeOnce(call, card, { kind: "offer", ...labelled }, (current, reason) =>
		formatOfferFailure(current, reason),
	);
	if ("result" in written) return written.result;
	const sent = await sendNotice(call, "offer", written.card, "*", note, (current, reason) =>
		formatOfferUnsent(current, reason),
	);
	if ("result" in sent) return sent.result;
	// No settle, and that is the row's answer rather than this call's: `offer`'s notice owns no `told`
	// half, so there is nothing a repeat could re-send.
	const peers = await deliver.peers(call.ctx).catch(() => undefined);
	const { silent, still } = alarmLines(peers, sent.delivered);
	return {
		content: [{ type: "text", text: formatOffer(written.card, sent.delivered, silent, still, sent.failed) }],
		details: {
			action: "hand",
			me,
			card: written.card,
			delivered: sent.delivered,
			...alarmFields(silent, still, sent.failed),
		},
	};
}

/** A peer: resolve who it is, record the owner, then send the handoff. */
async function assign(
	call: HandCall,
	card: Card,
	deliver: Deliver,
	now: number,
	note: string | undefined,
	labelled: { ownerLabel?: string },
): Promise<CallResult> {
	const { store, me, id, to } = call;
	// Who `to` names, asked once: a card records the id the bus gave its holder, and `holds` compares ids
	// first, so an id the caller typed is resolved to its peer rather than compared as a label. The same
	// read answers the quiet and not-listening lines, so the owner and the clauses describe one roster.
	const reached = await deliver.peers(call.ctx).catch(() => undefined);
	const named = nameTarget(reached, to);
	// A name two live records share is refused before the card is touched: no owner is recorded for a
	// session the bus cannot name.
	if (named.error !== undefined) return refusal("hand", me, named.error, card);
	const target = named.owner ?? actorFor(reached, to);
	// The board, not just the card: a card that waits on unfinished work, or a `plan` lane with no room,
	// is refused here, so a handoff for it is never sent.
	const refused = await refusalFor(store, card, { kind: "assign", to: target }, me);
	if (refused !== undefined) return refusal("hand", me, refused, card);
	// Before the message: this session must be on the bus, because the handoff names it as the way back.
	const gate = await import("./join.ts");
	const { createRegister } = await import("../session/client.ts");
	const joined = await gate.joinTeam(call.runtime, createRegister(call.pi), call.ctx);
	if ("error" in joined)
		return refusal("hand", me, formatNotSent(`${cardRef(id)} was not handed off to ${to}`, joined));
	const handoff = { at: now };
	const owner: CardOwner = target.id === undefined ? ownerFor(to, [], handoff) : { ...target, handoff };
	// State first: the owner and the handoff are written before anything is sent, so the peer reads a card
	// that already holds it.
	const written = await writeOnce(call, card, { kind: "assign", to: owner, ...labelled }, (current, reason) =>
		formatHandoffFailure(current, to, reason),
	);
	if ("result" in written) return written.result;
	// Then the sentence, keyed by the card's clock so a retry folds into a copy still waiting.
	const sent = await sendNotice(call, "assign", written.card, target.id ?? target.label, note, (current, reason) =>
		formatHandoffUnsent(current, to, reason),
	);
	if ("result" in sent) return sent.result;
	// Settled only once the bus took it, and only because the row owns a `told` half: the record a repeat
	// reads, and the fact that no send can be a settled handoff.
	await settleHandNotice(store, id, "assign", me, now);
	// A card's live name, as the write's row would print it: the roster read named the owner.
	const row = written.card.owner === undefined ? written.card : { ...written.card, owner: written.card.owner };
	const { silent, still } = alarmLines(reached, sent.delivered);
	return {
		content: [{ type: "text", text: formatHandoff(row, sent.delivered, silent, still, sent.failed) }],
		details: {
			action: "hand",
			me,
			card: row,
			...(row.owner === undefined ? {} : { assigned: row.owner }),
			delivered: sent.delivered,
			...alarmFields(silent, still, sent.failed),
		},
	};
}

/** One card write, and the two ways it fails: a throw and a refusal are one fact to a reader. */
async function writeOnce(
	call: HandCall,
	card: Card,
	op: CardOp,
	failure: (card: Card, reason: string) => string,
): Promise<{ card: Card } | { result: CallResult }> {
	try {
		const written = await call.store.mutate(call.id, op, call.me, call.now);
		if (!written.ok)
			return { result: refusal("hand", call.me, failure(written.card ?? card, written.error), written.card) };
		return { card: written.card };
	} catch (error) {
		return { result: refusal("hand", call.me, failure(card, messageOf(error)), card) };
	}
}

/**
 * Compose the notice, send it, and keep the two facts a result reports.
 *
 * The key is the notice's own — a card's clock, not this call's — so a repeat of the verb folds into a
 * copy still waiting rather than writing a second one. A send that came back wrote at least one inbox,
 * so `delivered` needs no fallback and a send that reached nobody is the failure here.
 */
async function sendNotice(
	call: HandCall,
	notice: NoticeKind,
	card: Card,
	address: string,
	note: string | undefined,
	unsent: (card: Card, reason: string) => string,
): Promise<{ delivered: string[]; failed: DeliveryFailure[] } | { result: CallResult }> {
	const composed = composeNotice(notice, card, {
		lead: call.store.config().lead,
		...(address === "*" ? {} : { to: address }),
		...(note === undefined ? {} : { note }),
	});
	const deliver = call.deps.notify ?? createDeliver(call.pi);
	try {
		const sent = await deliver.send(call.ctx, {
			kind: composed.kind,
			to: address,
			text: composed.text,
			key: composed.key,
			about: card.id,
		});
		if (!sent.ok) return { result: refusal("hand", call.me, unsent(card, sent.error), card) };
		return { delivered: sent.delivered, failed: sent.failed };
	} catch (error) {
		return { result: refusal("hand", call.me, unsent(card, messageOf(error)), card) };
	}
}

/**
 * Record that the notice landed, when its row says one is owed, so the card stops owing it.
 *
 * The asymmetry between the two forms is read from the table rather than passed as a flag: `assign`'s
 * row has a `told` half and settles, `offer`'s has none and cannot. Only a send that landed reaches
 * here — a handoff nobody heard must keep owing, so that a repeat is the retry. A write that fails is
 * swallowed on purpose: the card keeps owing the announcement, so the failure costs a stale row rather
 * than a lost handoff.
 */
async function settleHandNotice(
	store: BoardStore,
	id: string,
	notice: NoticeKind,
	me: Actor,
	now: number,
): Promise<void> {
	if (NOTICES[notice].told === undefined) return;
	const field: NoticeField = notice as NoticeField;
	await store.mutate(id, { kind: "announced", notice: field }, me, now).catch(() => undefined);
}

/** The two alarms a delivered message carries, from one read of the roster. */
function alarmLines(
	peers: readonly PeerRow[] | undefined,
	delivered: readonly string[],
): { silent: string[]; still: string[] } {
	return {
		silent: peersWithAlarm(peers, delivered, "not-listening"),
		still: peersWithAlarm(peers, delivered, "quiet"),
	};
}

/**
 * The alarm fields, present only when they have something to say.
 *
 * A result's shape is a fact the renderer and the branch both read, so an empty list is left out rather
 * than written as `[]`: "no peer was quiet" and "the roster could not say" must not render alike.
 */
function alarmFields(
	silent: readonly string[],
	still: readonly string[],
	failed: readonly DeliveryFailure[],
): { failed?: DeliveryFailure[]; notListening?: string[]; quiet?: string[] } {
	return {
		...(failed.length === 0 ? {} : { failed: [...failed] }),
		...(silent.length === 0 ? {} : { notListening: [...silent] }),
		...(still.length === 0 ? {} : { quiet: [...still] }),
	};
}

/**
 * What a typed name reaches: the session that answers it, or why it is nobody's.
 *
 * A name and the bus's label for a session are one word since #1099, so the roster the verb already
 * holds answers it: the live record with that word is the session, its id is the identity, and two live
 * records sharing it refuse here rather than being guessed between. `owner` absent leaves the name to
 * the bus's own resolution, which is what a typed address and an id already are.
 */
function nameTarget(rows: readonly PeerRow[] | undefined, name: string): { owner?: CardOwner; error?: string } {
	const target = name.trim();
	const found = lookupPeer(rows, { id: target, label: target });
	if (found.ambiguous !== undefined) return { error: ambiguousLabel(target, found.ambiguous) };
	if (found.peer === undefined) return {};
	return { owner: { id: found.peer.id, label: found.peer.label } };
}
