/**
 * `team seat`: the lead's role, from the round's own door.
 *
 * The seat is a lease in the board's store (`lib/workflow/seat-lease.ts`), and two surfaces take
 * it. `/board` acquires as it serves the page, which is how a session that just opened the board
 * becomes the lead. This verb is the other way in — and the only way out that leaves the page
 * alone: a session serving nothing can still take the seat, and a lead can hand it to a peer
 * without closing anything. Dropping it here is not `/board exit`: the page keeps serving as a
 * view, which is the point of the seat no longer living in the page.
 *
 * What this file owns is the answering — which verb, which argument, and the one notice a
 * displacement owes. It reaches no other extension: the board's runtime reads the same record on
 * its next turn and turns the mode on or off, so the two never call each other.
 */

import type { ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import { normalizeLabel } from "../../lib/session-label.ts";
import type { Deliver } from "../../lib/session-tool.ts";
import { notToldLine } from "../../lib/workflow/lead.ts";
import type { Actor } from "../../lib/workflow/rules.ts";
import type { SeatHolder, SeatLease } from "../../lib/workflow/seat-lease.ts";
import { SEAT_CHANGED_CHANNEL } from "../../lib/events.ts";
import { isSeatVerb, SEAT_VERBS } from "./types.ts";
import { dropSeat, handedNotice, handSeat, seatLine, takeSeat, tellDisplaced } from "../../lib/workflow/seat-lease.ts";
import type { BoardSession } from "../../lib/workflow/session.ts";

/** What one call did: the line the model reads, or why it did nothing. */
export type SeatAnswer = { ok: true; text: string } | { ok: false; error: string };

/** What one call carries, as the tool read it. */
export interface SeatCall {
	/** The session taking, handing or dropping the seat. */
	session: BoardSession;
	/** The call's context: the working directory the board is found from. */
	ctx: ExtensionToolContext;
	/** Who is asking, as the tool already read it — the name a notice and a hand are addressed by. */
	me: Actor;
	/** The bus, for the one notice a displacement owes. */
	deliver: Deliver;
	/** `take` (the default), `hand`, or `drop`. */
	verb: unknown;
	/** The peer a `hand` names, already trimmed. */
	to: string;
	/** Whether a `take` may displace a live holder. */
	steal: boolean;
	/**
	 * Announce that the record moved, so this process reads the seat again on its next turn.
	 *
	 * The channel is this file's — a module the entry loads on the call — so the extension's
	 * registration graph never pays for a constant it would only pass on.
	 */
	announce(channel: string): void;
}

/** Take, hand or drop the seat, and answer the line a reader acts on. */
export async function seatVerb(call: SeatCall): Promise<SeatAnswer> {
	const verb = call.verb ?? "take";
	if (!isSeatVerb(verb)) {
		return { ok: false, error: `unknown seat verb "${String(verb)}"; use ${SEAT_VERBS.join(", ")}.` };
	}
	const me = call.me;
	const holder: SeatHolder = me.id === undefined ? { label: me.label } : { id: me.id, label: me.label };
	const store = await call.session.store(call.ctx.cwd);
	const board = { dir: store.dir, lockDir: store.lockDir() };
	const now = call.session.now();
	const send = (to: string, text: string) =>
		call.deliver
			.send(call.ctx, { kind: "event", to, text })
			.then((sent) => (sent.ok ? undefined : sent.error))
			.catch(() => "the bus refused");

	if (verb === "take") {
		const answer = await takeSeat({ ...board, now, holder, steal: call.steal });
		if (!answer.ok) return { ok: false, error: answer.error };
		call.announce(SEAT_CHANGED_CHANNEL);
		// `takeSeat` answers with the record it wrote; a take that wrote none was refused above.
		const told = await tellDisplaced(send, answer.displaced, me.label);
		return { ok: true, text: `${seatLine(answer.lease as SeatLease, now)}.${told}` };
	}

	if (verb === "hand") {
		const label = normalizeLabel(call.to, "");
		if (label === "") return { ok: false, error: "hand needs the name to hand it to: pass `to`." };
		const answer = await handSeat({ ...board, now, holder, to: { label } });
		if (!answer.ok) return { ok: false, error: answer.error };
		call.announce(SEAT_CHANGED_CHANNEL);
		const reason = await send(label, handedNotice(me.label));
		return {
			ok: true,
			text:
				reason === undefined
					? `seat: ${label} · handed from ${me.label}`
					: `seat: ${label} · handed from ${me.label} · ${notToldLine(label, reason)}`,
		};
	}

	const answer = await dropSeat({ ...board, now, holder });
	if (!answer.ok) return { ok: false, error: answer.error };
	call.announce(SEAT_CHANGED_CHANNEL);
	return { ok: true, text: "seat: dropped — no session holds it." };
}
