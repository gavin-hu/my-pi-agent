/**
 * `team seat`: the lead's role, from the round's own door.
 *
 * The seat is a lease in the board's store (`lib/workflow/seat-lease.ts`), and two surfaces take
 * it. `/lead` is the mode's door — it takes the lease and the lead's name together — and this verb
 * is the round's: a session that wants the role without the mode takes it here, and a lead can hand
 * it to a peer in one write. Dropping it here is not `/board stop`: the page keeps serving as a
 * view, which is the point of the seat not living in a page at all.
 *
 * The record holds an id, so this door resolves every word it prints from the one roster read a
 * call already pays for — who holds it, who it went to, who was told — and a hand resolves its
 * target the same way: a name no live record holds is refused rather than written down, because an
 * id is what a lease can keep.
 *
 * What this file owns is the answering — which verb, which argument, and the one notice a
 * displacement owes. It reaches no other extension: the board's runtime reads the same record on
 * its next turn and turns the mode on or off, so the two never call each other.
 */

import type { ExtensionToolContext } from "@earendil-works/pi-coding-agent";
import { peerNamed } from "../../lib/session/roster.ts";
import { namedRows, wordFor } from "../../lib/team/teammate.ts";
import type { Deliver } from "../../lib/session/client.ts";
import { handedSeatLine } from "../../lib/workflow/door.ts";
import type { Actor } from "../../lib/board/contract.ts";
import type { SeatLease, SeatNamer, SeatRefusal } from "../../lib/workflow/seat-lease.ts";
import { SEAT_CHANGED_CHANNEL } from "../../lib/events.ts";
import { isSeatVerb, SEAT_VERBS } from "./types.ts";
import {
	dropSeat,
	handedNotice,
	handSeat,
	NO_ID_REFUSAL,
	refusalLine,
	seatHolderOf,
	seatLine,
	takeRefusedLine,
	takeSeat,
	tellDisplaced,
} from "../../lib/workflow/seat-lease.ts";
import type { BoardSession } from "../../lib/workflow/session.ts";

/** What one call did: the line the model reads, or why it did nothing. */
export type SeatAnswer = { ok: true; text: string } | { ok: false; error: string };

/** What one call carries, as the tool read it. */
export interface SeatCall {
	/** The session taking, handing or dropping the seat. */
	session: BoardSession;
	/** The call's context: the working directory the board is found from. */
	ctx: ExtensionToolContext;
	/** Who is asking, as the tool already read it — the id a lease records and a notice is addressed by. */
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
	// A seat nobody can address is not a seat: the one sentence a host with no id gets, at every door.
	const holder = seatHolderOf(call.me);
	if (holder === undefined) return { ok: false, error: NO_ID_REFUSAL };
	const store = await call.session.store(call.ctx.cwd);
	const board = { dir: store.dir, lockDir: store.lockDir() };
	const now = call.session.now();
	// One roster read for the call: every word below is resolved from it, and a bus that cannot be read
	// is the id's tail rather than a verb that cannot answer.
	const rows = namedRows((await call.session.roster(call.ctx.cwd).catch(() => undefined)) ?? []);
	const namer: SeatNamer = (id) => wordFor(id, rows);
	const send = (to: string, text: string) =>
		call.deliver
			.send(call.ctx, { kind: "event", to, text })
			.then((sent) => (sent.ok ? undefined : sent.error))
			.catch(() => "the bus refused");
	/** The sentence a hand or a drop answers a refusal with: the fact, framed by the one rule they share. */
	const heldBy = (refusal: SeatRefusal): string =>
		refusal.kind === "none"
			? "there is no seat on this board — `take` first."
			: `this session does not hold the seat: ${refusalLine(refusal, namer, now)}.`;

	if (verb === "take") {
		const answer = await takeSeat({ ...board, now, holder, steal: call.steal });
		if (!answer.ok) return { ok: false, error: takeRefusedLine(answer.refusal, namer, now) };
		call.announce(SEAT_CHANGED_CHANNEL);
		// `takeSeat` answers with the record it wrote; a take that wrote none was refused above.
		const told = await tellDisplaced(send, answer.displaced, namer(holder.id), namer);
		return { ok: true, text: `${seatLine(answer.lease as SeatLease, namer, now)}.${told}` };
	}

	if (verb === "hand") {
		const name = call.to.trim();
		if (name === "") return { ok: false, error: "hand needs the name to hand it to: pass `to`." };
		const target = peerNamed(rows, name);
		// A record that stopped is not a session to hand a seat to: the bus writes no file for it, so the
		// notice a hand owes would be addressed at nobody.
		if (target === undefined || target.state === "gone") {
			return {
				ok: false,
				error: `no seat handed: no session on this bus answers to "${name}" — \`team seat hand\` needs a name a record holds.`,
			};
		}
		const answer = await handSeat({ ...board, now, holder, to: { id: target.id } });
		if (!answer.ok) return { ok: false, error: heldBy(answer.refusal) };
		call.announce(SEAT_CHANGED_CHANNEL);
		const from = namer(holder.id);
		const reason = await send(target.id, handedNotice(from));
		return { ok: true, text: handedSeatLine(namer(target.id), from, reason) };
	}

	const answer = await dropSeat({ ...board, now, holder });
	if (!answer.ok) return { ok: false, error: heldBy(answer.refusal) };
	call.announce(SEAT_CHANGED_CHANNEL);
	return { ok: true, text: "seat: dropped — no session holds it." };
}
