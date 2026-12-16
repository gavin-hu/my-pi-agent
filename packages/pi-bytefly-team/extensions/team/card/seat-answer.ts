/**
 * Handing the seat on: one session to another, in one write, with the notice a displacement owes.
 *
 * The seat is a lease in the board's store (`seat-text.ts`), and `/lead` is its only door since #1133
 * — taking it, giving it back, and handing it on. This module is the last of those three, which needs
 * more than a write: a name resolved from the bus's own roster, a refusal for a name no live record
 * holds, and the message the taker is owed that the giver's turn cannot send. The record holds an id,
 * so every word it prints is resolved from the one roster read a call already pays for.
 *
 * It is not `take` any more: a live holder is displaced by the person alone (`/lead steal`), which is
 * the command's own seam and never a tool's.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { peerNamed, peerRowOf } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import type { Deliver } from "../session/client.ts";
import { namedRows, type TeammateRow, wordFor } from "@gavin-hu/pi-bytefly/lib/record/team/teammate.ts";
import { type Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import type { BoardStore } from "./door.ts";
import { handedSeatLine } from "./door.ts";
import type { BoardSession } from "./session.ts";
import {
	handedNotice,
	handSeat,
	NO_ID_REFUSAL,
	refusalLine,
	seatHolderOf,
	type SeatNamer,
	type SeatRefusal,
} from "./seat-text.ts";

/** What one hand did: the line a reader acts on, or why nothing moved. */
export type HandAnswer = { ok: true; text: string } | { ok: false; error: string };

/** What one hand carries, as the door read it. */
export interface HandCall {
	/** The session giving the seat away. */
	session: BoardSession;
	/** The record the lease is kept beside, opened for this call. */
	store: BoardStore;
	/** The call's context: the working directory the board is found from. */
	ctx: ExtensionContext;
	/** Who is asking, as the door already read it — the id a lease records and a notice is addressed by. */
	me: Actor;
	/** The bus, for the one notice a displacement owes. */
	deliver: Deliver;
	/** The call's clock. */
	now: number;
	/** The peer to hand it to, as it was typed. */
	to: unknown;
}

/** Hand the seat to a peer a live record names, and tell them whose office it was. */
export async function handAnswer(call: HandCall): Promise<HandAnswer> {
	// A seat nobody can address is not a seat: the one sentence a host with no id gets, at every door.
	const holder = seatHolderOf(call.me);
	if (holder === undefined) return { ok: false, error: NO_ID_REFUSAL };
	const name = (typeof call.to === "string" ? call.to : "").trim();
	if (name === "") return { ok: false, error: "hand needs the name to hand it to: `/lead hand kate`." };
	const board = { dir: call.store.dir, lockDir: call.store.lockDir() };
	const { now } = call;
	// One machine-named roster read for the call: the target's liveness, and every word this line prints,
	// are resolved from it. `ownRoster` lets this machine's rows be judged by their process, and `peerRowOf`
	// is the one bridge from a raw record to the `state` a name resolution reads.
	const roster = (await call.session.ownRoster(call.ctx.cwd).catch(() => undefined)) ?? [];
	const rows: TeammateRow[] = namedRows(roster);
	const namer: SeatNamer = (id) => wordFor(id, rows);
	const target = peerNamed(
		roster.map((row) => peerRowOf(row, now)),
		name,
	);
	// A record that stopped is not a session to hand a seat to: the bus writes no file for it, so the
	// notice a hand owes would be addressed at nobody.
	if (target === undefined || target.state === "gone") {
		return { ok: false, error: `no seat handed: no session on this bus answers to "${name}".` };
	}
	const answer = await handSeat({ ...board, now, holder, to: { id: target.id } });
	if (!answer.ok) return { ok: false, error: heldBy(answer.refusal, namer, now) };
	const from = namer(holder.id);
	const reason = await call.deliver
		.send(call.ctx, { kind: "event", to: target.id, text: handedNotice(from) })
		.then((sent) => (sent.ok ? undefined : sent.error))
		.catch(() => "the bus refused");
	return { ok: true, text: handedSeatLine(namer(target.id), from, reason) };
}

/** What a hand answers a refusal with: the fact, framed by the one rule the two writes share. */
function heldBy(refusal: SeatRefusal, namer: SeatNamer, now: number): string {
	if (refusal.kind === "none") return "there is no seat on this board — `/lead take` takes it.";
	return `this session does not hold the seat: ${refusalLine(refusal, namer, now)}.`;
}
