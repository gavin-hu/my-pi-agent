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
import { type Card, cardRef, holds } from "../board/card.ts";
import type { BoardStore } from "./door.ts";
import { handedSeatLine } from "./door.ts";
import type { BoardSession } from "./session.ts";
import {
	dropSeat,
	grantLine,
	handedNotice,
	handSeat,
	NO_ID_REFUSAL,
	readSeat,
	refusalLine,
	seatHolderOf,
	seatLine,
	type SeatHolder,
	type SeatLease,
	type SeatNamer,
	type SeatRefusal,
	setWorkSeat,
	takeRefusedLine,
	workingRefusal,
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
	/** Whether a `take` may displace a live holder. */
	steal: unknown;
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
		// working an `execute` card would lose the tools it needs, and this take carries no grant.
		const busy = await seatTakeRefusal({ store: call.store, me: call.me });
		if (busy !== undefined) return { ok: false, error: busy };
		const answer = await takeSeat({ ...board, now, holder, steal: call.steal === true });
		if (!answer.ok) return { ok: false, error: takeRefusedLine(answer.refusal, namer, now) };
		announce();
		// `takeSeat` answers with the record it wrote; a take that wrote none was refused above.
		const told = await tellDisplaced(send, answer.displaced, namer(holder.id), namer);
		return { ok: true, text: `${seatLine(answer.lease as SeatLease, namer, now)}.${told}` };
	}

	if (verb === "work" || verb === "unwork") {
		return grantAnswer(call, { board, holder, now, namer, send, announce, work: verb === "work" });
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

/** What one grant verb needs from the call it is answering, resolved once by {@link seatAnswer}. */ interface GrantParts {
	board: { dir: string; lockDir: string };
	holder: SeatHolder;
	now: number;
	namer: SeatNamer;
	send: (to: string, text: string) => Promise<string | undefined>;
	announce: () => void;
	/** `true` for `work`, `false` for `unwork`. */
	work: boolean;
}

/**
 * `work` and `unwork`: the seat's one permission, granted or withdrawn in one write.
 *
 * `work` is the seat's door as well as the grant's — a session holding no seat takes it in the same
 * write — because the one flow that needs a working seat is a session already editing, and a plain
 * `take` would narrow the tools that card needs (`seatWorking`). A seat somebody else holds is the
 * take's own refusal, in the take's own words, so the door it names is the door that works.
 *
 * `unwork` parks the card the seat holds: a seat that may not write cannot leave one in `execute`,
 * which is exactly the strand the grant exists to prevent. The move is the board's own `blocked` lane,
 * so the reason a reader sees is the card's note; a park that cannot land is a clause on the answer,
 * the way a notice the bus refused is, rather than a refusal after the lease was already written.
 */
async function grantAnswer(call: SeatCall, parts: GrantParts): Promise<SeatAnswer> {
	const { board, holder, now, namer, send, work } = parts;
	const before = await readSeat(board.dir);
	const held = before.kind === "lease" && before.lease.work === true;
	// A grant is a permission, not a renewal: asking for what the record already says costs no write.
	if (work && held) return { ok: true, text: `seat: \`work\` already granted · ${namer(holder.id)}` };
	const answer = work
		? await takeSeat({ ...board, now, holder, work: true, steal: call.steal === true })
		: await setWorkSeat({ ...board, now, holder, work: false });
	if (!answer.ok) {
		// `work` is a take, so `steal` is the door it shares with `take`: a session already working a
		// card has no other way to the seat it must hold to land that card, and its refusal names
		// itself rather than the verb its own card has just closed.
		return work
			? { ok: false, error: takeRefusedLine(answer.refusal, namer, now, "board seat work") }
			: { ok: false, error: refusedLine(answer.refusal, namer, now) };
	}
	const lease = answer.lease as SeatLease;
	const told = await tellDisplaced(send, answer.displaced, namer(holder.id), namer);
	parts.announce();
	if (work) return { ok: true, text: `${grantLine(lease, namer, now, true)}.${told}` };
	const parked = await park(call);
	return { ok: true, text: `${held ? grantLine(lease, namer, now, false) : "seat: `work` already off"}${parked}.` };
}

/**
 * Why an `unwork` was refused, or nothing when it was not: the grant's own verb, in the seat's words.
 *
 * A seat somebody else holds is the fact, not advice: the verb is the holder's, and the door is the
 * one the sentence already names.
 */
function refusedLine(refusal: SeatRefusal, namer: SeatNamer, now: number): string {
	return refusal.kind === "none"
		? "there is no seat on this board — `take` first."
		: `this session does not hold the seat: ${refusalLine(refusal, namer, now)}.`;
}

/**
 * Park the card the seat holds, and say what happened in one clause.
 *
 * At most one card, because the grant is one card (`board.wip.perOwner`), and only the two lanes a
 * grant is spent in: a card in the pool is nobody's and a finished one is history.
 */
async function park(call: SeatCall): Promise<string> {
	const held: Card | undefined = (await call.store.list()).find(
		(card) => (card.lane === "plan" || card.lane === "execute") && holds(card, call.me),
	);
	if (held === undefined) return "";
	const moved = await call.store.mutate(
		held.id,
		{
			kind: "move",
			lane: "blocked",
			blocker: "decision",
			blockedBy: `the seat's \`work\` grant was withdrawn — \`board seat work\` gives it back`,
		},
		call.me,
		call.now,
	);
	return moved.ok
		? ` · ${cardRef(held.id)} parked on the decision`
		: ` · ${cardRef(held.id)} could not be parked (${moved.error}); \`card move ${held.id} blocked\` records it`;
}

/**
 * Why this session may not take the seat it means to, or `undefined` when it may.
 *
 * The question a take asks before it writes: does this session hold a card in `execute` it would
 * strand? The words and the rule are `seat-lease.ts`'s, and the card is this door's read — the mode
 * asks the same function over its own store, which is why the sentence is not written twice.
 */
async function seatTakeRefusal(input: { store: BoardStore; me: Actor }): Promise<string | undefined> {
	const working = (await input.store.list()).find((card) => card.lane === "execute" && holds(card, input.me));
	return workingRefusal(working);
}
