/**
 * `card hand`: offer the card to one peer, or to every live one — one verb, two addresses.
 *
 * An offer is advice recorded as one moment: `offeredAt`, plus `offeredTo` when the caller named a
 * peer. Nobody is made an owner, so a hand can never spend a session's WIP slot on work it never
 * took, and a hander that dies mid-call leaves a card nobody holds rather than one owned by a
 * session that never accepted it. `claim` is the acceptance, by the named peer or by anyone faster.
 *
 * State first: the offer is on the card before the message exists, so a send that fails is an offer
 * nobody heard rather than one that was never made, and a repeat of the same call is the retry. An
 * offer owes no reply — its notice row owns no `told` half — so nothing has to settle, and a repeat
 * cannot re-send a message that already landed.
 */

import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { type Card, type CardOwner } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { cardRef } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { createDeliver, type Deliver, type DeliveryFailure } from "../session/client.ts";
import { sameWord } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import { refusal } from "./answer.ts";
import type { CallResult, CallSeams } from "./call.ts";
import type { BoardStore } from "./door.ts";
import { refusalFor } from "./door.ts";
import { formatOffer, formatOfferFailure, formatOfferUnsent, noTeamLine } from "./hand-text.ts";
import { actorFor, composeNotice, type NoticeKind } from "./notice.ts";
import type { CardOp, ArtifactProof } from "./answer.ts";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { ambiguousLabel, lookupPeer, type PeerRow, peersWithAlarm } from "../roster/who.ts";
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
	/** The plan proof an execute-bound offer asks, as `claim` receives one. */
	artifact?: ArtifactProof;
}

/** Offer the card to a peer, or to every live one. */
export async function handCard(call: HandCall): Promise<CallResult> {
	const { store, me, id, to, note, labelled } = call;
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
	// Offering to yourself is not a claim: it writes a message into your own inbox and records nothing
	// else. `take` is that act.
	if ((me.id !== undefined && to === me.id) || sameWord(to, me.label)) {
		return refusal("hand", me, `${cardRef(id)} cannot be offered to yourself: \`take\` is that act.`, card);
	}
	// The gate, and the first thing a verb that reaches another session asks: a card's offer is a name
	// peers resolve, and an offer from a session on no team reaches one a peer cannot answer. The cause
	// is the membership's, so a `gone` record is not refused in the words of an unjoined pane.
	const gate = await call.runtime.defer.join.get();
	const answer = await gate.membershipAt(call.runtime, call.ctx);
	const cause = gate.causeOf(answer);
	if (cause !== undefined) return refusal("hand", me, noTeamLine(cause), card);
	try {
		if (to === "*") return await offer(call, card, deliver, note, labelled);
		// Who `to` names, asked once: an id the caller typed is resolved to its peer rather than compared
		// as a label, and a name two live records share is refused before the card is touched.
		const reached = await deliver.peers(call.ctx).catch(() => undefined);
		const named = nameTarget(reached, to);
		if (named.error !== undefined) return refusal("hand", me, named.error, card);
		return await offer(call, card, deliver, note, labelled, named.owner ?? actorFor(reached, to));
	} catch (error) {
		return refusal("hand", me, messageOf(error));
	}
}

/**
 * Record the offer, then send it — to one peer when `target` is named, to the team when it is not.
 *
 * The write is the same either way, because an offer is one fact: the moment, and who it was
 * addressed to. What the audience changes is the address the notice goes to, which is why the board's
 * own refusals are asked once and the message is the only thing that can fail differently.
 */
async function offer(
	call: HandCall,
	card: Card,
	deliver: Deliver,
	note: string | undefined,
	labelled: { ownerLabel?: string },
	target?: CardOwner,
): Promise<CallResult> {
	const { store, me } = call;
	const op: CardOp =
		target === undefined
			? { kind: "offer", ...labelled, ...(call.artifact === undefined ? {} : { artifact: call.artifact }) }
			: { kind: "offer", to: target, ...labelled, ...(call.artifact === undefined ? {} : { artifact: call.artifact }) };
	const refused = await refusalFor(store, card, op, me);
	if (refused !== undefined) return refusal("hand", me, refused, card);
	const written = await writeOnce(call, card, op, (current, reason) => formatOfferFailure(current, reason));
	if ("result" in written) return written.result;
	const address = target === undefined ? "*" : (target.id ?? target.label);
	const sent = await sendNotice(call, "offer", written.card, address, note, (current, reason) =>
		formatOfferUnsent(current, reason),
	);
	if ("result" in sent) return sent.result;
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
