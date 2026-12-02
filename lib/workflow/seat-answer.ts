/**
 * `board seat`: the lead's role, from the board's own door.
 *
 * The seat is a lease in the board's store (`seat-lease.ts`), and two surfaces take it. `/lead` is the
 * mode's door — it takes the lease and narrows the tool set — and this verb is the round's: a
 * session that wants the role without the mode takes it here, and a lead can hand it to a peer in one
 * write. Dropping it here is not `/board stop`: the page keeps serving as a view, which is the point of
 * the seat not living in a page at all.
 *
 * The record holds an id, so this door resolves every word it prints from the one roster read a call
 * already pays for — who holds it, who it went to, who was told — and a hand resolves its target the
 * same way: a name no live record holds is refused rather than written down, because an id is what a
 * lease can keep.
 *
 * What this module owns is the answering — which verb, which argument, the one card a grant is for,
 * and the one notice a displacement owes. The card is here rather than in a page because a grant's
 * withdrawal must not leave work nobody may write: the verb parks it in the same call. It reaches no
 * other extension: the board's runtime reads the same record on its next turn and turns the mode on
 * or off, so the two never call each other.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { SEAT_CHANGED_CHANNEL } from "../host/events.ts";
import { peerNamed } from "../session/roster.ts";
import type { Deliver } from "../session/client.ts";
import { namedRows, type TeammateRow, wordFor } from "../team/teammate.ts";
import { isSeatVerb, SEAT_VERBS } from "./actions.ts";
import { type Actor } from "../board/contract.ts";
import type { BoardStore } from "./door.ts";
import { handedSeatLine } from "./door.ts";
import type { BoardSession } from "./session.ts";
import {
	dropSeat,
	handedNotice,
	handSeat,
	NO_ID_REFUSAL,
	refusalLine,
	seatHolderOf,
	seatTakeRefusal,
	seatLine,
	type SeatLease,
	type SeatNamer,
	type SeatRefusal,
	takeRefusedLine,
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
	/** Who is asking, as the tool already read it — the id a lease records and a notice is addressed by. */
	me: Actor;
	/** The bus, for the one notice a displacement owes. */
	deliver: Deliver;
	/** The call's clock. */
	now: number;
	/** `take` (the default), `hand`, `drop`, `work` or `unwork`. */
	verb: unknown;
	/** The peer a `hand` names. */
	to: unknown;
}

/** Take, hand or drop the seat, and answer the line a reader acts on. */
export async function seatAnswer(call: SeatCall): Promise<SeatAnswer> {
	const verb = call.verb ?? "take";
	if (!isSeatVerb(verb)) {
		return { ok: false, error: `unknown seat verb "${String(verb)}"; use ${SEAT_VERBS.join(", ")}.` };
	}
	// A seat nobody can address is not a seat: the one sentence a host with no id gets, at every door.
	const holder = seatHolderOf(call.me);
	if (holder === undefined) return { ok: false, error: NO_ID_REFUSAL };
	const board = { dir: call.store.dir, lockDir: call.store.lockDir() };
	const { now } = call;
	// One roster read for the call: every word below is resolved from it, and a bus that cannot be read
	// is the id's tail rather than a verb that cannot answer.
	const rows: TeammateRow[] = namedRows((await call.session.roster(call.ctx.cwd).catch(() => undefined)) ?? []);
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
	// The record moved: the board's runtime reads it again at this session's next turn.
	const announce = () => call.pi.events.emit(SEAT_CHANGED_CHANNEL, { session: holder.id });

	if (verb === "take") {
		// The take-side question, asked once for both doors (`/lead` asks the same function): a session
		// working an `execute` card can never hold the seat, so the card it holds is the thing to give
		// back first (#1133 — the grant that used to open this is gone).
		const busy = await seatTakeRefusal({ store: call.store, me: call.me });
		if (busy !== undefined) return { ok: false, error: busy };
		// No `steal` from a tool: a live holder is displaced by the person's own word (`/lead steal`), and
		// a model that could displace one would be handing itself the pen (#1133).
		const answer = await takeSeat({ ...board, now, holder });
		if (!answer.ok) return { ok: false, error: takeRefusedLine(answer.refusal, namer, now) };
		announce();
		// `takeSeat` answers with the record it wrote; a take that wrote none was refused above.
		const told = await tellDisplaced(send, answer.displaced, namer(holder.id), namer);
		return { ok: true, text: `${seatLine(answer.lease as SeatLease, namer, now)}.${told}` };
	}

	if (verb === "hand") {
		const name = (typeof call.to === "string" ? call.to : "").trim();
		if (name === "") return { ok: false, error: "hand needs the name to hand it to: pass `to`." };
		const target = peerNamed(rows, name);
		// A record that stopped is not a session to hand a seat to: the bus writes no file for it, so the
		// notice a hand owes would be addressed at nobody.
		if (target === undefined || target.state === "gone") {
			return {
				ok: false,
				error: `no seat handed: no session on this bus answers to "${name}" — \`board seat\` needs a name a record holds.`,
			};
		}
		const answer = await handSeat({ ...board, now, holder, to: { id: target.id } });
		if (!answer.ok) return { ok: false, error: heldBy(answer.refusal) };
		announce();
		const from = namer(holder.id);
		const reason = await send(target.id, handedNotice(from));
		return { ok: true, text: handedSeatLine(namer(target.id), from, reason) };
	}

	const answer = await dropSeat({ ...board, now, holder });
	if (!answer.ok) return { ok: false, error: heldBy(answer.refusal) };
	announce();
	return { ok: true, text: "seat: dropped — no session holds it." };
}
