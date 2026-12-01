/**
 * `board seat`: the lead's role, from the board's own door.
 *
 * The seat is a lease in the board's store (`seat-lease.ts`), and two surfaces take it. `/lead` is the
 * mode's door — it takes the lease and the lead's name together — and this verb is the round's: a
 * session that wants the role without the mode takes it here, and a lead can hand it to a peer in one
 * write. Dropping it here is not `/board stop`: the page keeps serving as a view, which is the point of
 * the seat not living in a page at all.
 *
 * What this module owns is the answering — which verb, which argument, and the one notice a
 * displacement owes. It reaches no other extension: the board's runtime reads the same record on its
 * next turn and turns the mode on or off, so the two never call each other.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { SEAT_CHANGED_CHANNEL } from "../events.ts";
import type { Deliver } from "../session/client.ts";
import { normalizeLabel } from "../session/who.ts";
import { isSeatVerb, SEAT_VERBS } from "./actions.ts";
import type { Actor } from "../board/contract.ts";
import type { BoardStore } from "./door.ts";
import { handedSeatLine } from "./door.ts";
import type { BoardSession } from "./session.ts";
import {
	dropSeat,
	handedNotice,
	handSeat,
	type SeatHolder,
	type SeatLease,
	seatLine,
	takeSeat,
	tellDisplaced,
} from "./seat-lease.ts";

/** What one call did: the line the model reads, or why it did nothing. */
export type SeatAnswer = { ok: true; text: string } | { ok: false; error: string };

/** What one call carries, as the dispatch read it. */
export interface SeatCall {
	/** The session taking, handing or dropping the seat. */
	session: BoardSession;
	/** The record the lease is kept beside, opened for this call. */
	store: BoardStore;
	/** The extension's event seam: the record moved, so this process reads it again next turn. */
	pi: Pick<ExtensionAPI, "events">;
	/** The call's context: the working directory the board is found from. */
	ctx: ExtensionContext;
	/** Who is asking, as the tool already read it — the name a notice and a hand are addressed by. */
	me: Actor;
	/** The bus, for the one notice a displacement owes. */
	deliver: Deliver;
	/** The call's clock. */
	now: number;
	/** `take` (the default), `hand`, or `drop`. */
	verb: unknown;
	/** The peer a `hand` names. */
	to: unknown;
	/** Whether a `take` may displace a live holder. */
	steal: unknown;
}

/** Take, hand or drop the seat, and answer the line a reader acts on. */
export async function seatAnswer(call: SeatCall): Promise<SeatAnswer> {
	const verb = call.verb ?? "take";
	if (!isSeatVerb(verb)) {
		return { ok: false, error: `unknown seat verb "${String(verb)}"; use ${SEAT_VERBS.join(", ")}.` };
	}
	const me = call.me;
	const holder: SeatHolder = me.id === undefined ? { label: me.label } : { id: me.id, label: me.label };
	const board = { dir: call.store.dir, lockDir: call.store.lockDir() };
	const { now } = call;
	const send = (to: string, text: string) =>
		call.deliver
			.send(call.ctx, { kind: "event", to, text })
			.then((sent) => (sent.ok ? undefined : sent.error))
			.catch(() => "the bus refused");
	// The record moved: the board's runtime reads it again at this session's next turn.
	const announce = () => call.pi.events.emit(SEAT_CHANGED_CHANNEL, { session: me.id ?? me.label });

	if (verb === "take") {
		const answer = await takeSeat({ ...board, now, holder, steal: call.steal === true });
		if (!answer.ok) return { ok: false, error: answer.error };
		announce();
		// `takeSeat` answers with the record it wrote; a take that wrote none was refused above.
		const told = await tellDisplaced(send, answer.displaced, me.label);
		return { ok: true, text: `${seatLine(answer.lease as SeatLease, now)}.${told}` };
	}

	if (verb === "hand") {
		const label = normalizeLabel(typeof call.to === "string" ? call.to : "", "");
		if (label === "") return { ok: false, error: "hand needs the name to hand it to: pass `to`." };
		const answer = await handSeat({ ...board, now, holder, to: { label } });
		if (!answer.ok) return { ok: false, error: answer.error };
		announce();
		const reason = await send(label, handedNotice(me.label));
		return { ok: true, text: handedSeatLine(label, me.label, reason) };
	}

	const answer = await dropSeat({ ...board, now, holder });
	if (!answer.ok) return { ok: false, error: answer.error };
	announce();
	return { ok: true, text: "seat: dropped — no session holds it." };
}
