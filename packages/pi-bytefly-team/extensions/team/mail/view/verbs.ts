/**
 * The board's keys, as one table: what a row offers, what it asks, and what it says when it will not
 * touch the row at all.
 *
 * The shape is [`lib/surface/tui/verbs.ts`](../../../packages/pi-bytefly/lib/surface/tui/verbs.ts)'s, generic over this board's row and the
 * context its verbs read — so the bus's vocabulary stays here while the rule that a key cannot be
 * hinted and unknown lives in the kit, where the next screen gets it too.
 *
 * Two keys, and neither of them changes meaning with where the person is looking: `x` ends the row
 * under the cursor, and `Enter` is the row's own door — which for an ask is its answer. Which scope
 * the row belongs to is not a key here: `Tab` is the screen's, and a verb acts on a row wherever it
 * was drawn.
 *
 * Nothing here waits on the clock: the time-to-live sweep is the heartbeat's, and a person who wants
 * a message gone now asks for that row, not for the hour that took it.
 */

import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { Verb, VerbPress } from "@gavin-hu/pi-bytefly/lib/surface/tui/verbs.ts";
import type { SessionRow } from "../rows.ts";
import type { BusMessage, ClaimRecord, DiscardResult } from "../types.ts";

/** One row the board draws: a session, a held path, or a message. The scope it belongs to is the
 * screen's, not the row's: the same message is drawn the same way in `Mail` and in `Unheld`. */
export type BoardRow =
	| { kind: "session"; row: SessionRow }
	| { kind: "message"; message: BusMessage; held: boolean }
	| { kind: "claim"; claim: ClaimRecord };

/** What a verb may reach: the bus's removals, the answer to an ask, and this session's own id. */
export interface VerbContext {
	/** This session's id: a claim under another owner is not this session's to release. */
	readonly me: string;
	release(path: string): Promise<boolean>;
	discard(ids: readonly string[]): Promise<DiscardResult>;
	/** Send the line back as a reply to `message`, answered with the delivery's own sentence. */
	reply(message: BusMessage, text: string): Promise<string>;
	/** Remove a record whose process is gone, answered with the line to show. */
	removeRecord(id: string): Promise<string>;
}

/**
 * The one row `Enter` answers: an ask this inbox holds, and no other row.
 *
 * Both the hint and the press read it, so a key cannot be offered where its verb would refuse — and a
 * notice, an event, a handoff, or a copy no record holds is left to the pane its row opens.
 */
export function answerRow(row: BoardRow | undefined): (BoardRow & { kind: "message" }) | undefined {
	return row?.kind === "message" && row.held && row.message.kind === "ask" ? row : undefined;
}

/**
 * `x`: remove what is under the cursor — a claim this session holds, or a message it may clear.
 *
 * A peer's claim is refused with its holder's name, and a session row is not a thing `x` removes:
 * its row goes when its process does, and this session's own row goes through `/team leave`, which
 * owns the blockers. Neither is hinted, because the footer does not advertise what it cannot do —
 * but pressing the key there still answers, which is cheaper than a key that looks dead.
 */
const removal: Verb<BoardRow, VerbContext> = {
	key: "x",
	hint(row, ctx) {
		if (row?.kind === "message") return "discard";
		if (row?.kind === "claim" && row.claim.owner === ctx.me) return "release";
		// A dead record is the one session row a person may end: its process is gone, so nobody owns it.
		if (row?.kind === "session" && row.row.session.state === "gone") return "remove";
		return undefined;
	},
	press(row, ctx) {
		switch (row?.kind) {
			case "message":
				return pressDiscard(row.message, row.held, ctx);
			case "claim":
				return pressRelease(row.claim, ctx);
			case "session":
				return row.row.session.state === "gone"
					? pressRemove(row.row, ctx)
					: { kind: "say", text: sessionDoor(row.row) };
			default:
				return { kind: "none" };
		}
	},
};

/**
 * `Enter`: the row's own door, which for an ask is its answer.
 *
 * The bus takes a `replyTo` only on a `message`, and only naming an ask this inbox holds or one a
 * `read` showed it — so this verb is offered on exactly those rows and answers `none` on every other,
 * which leaves the row's pane to the base. One key for one object: an ask used to be opened by `Enter`
 * and answered by `m`, and a reader who opened it had to learn a second door to do the obvious thing.
 */
const answer: Verb<BoardRow, VerbContext> = {
	key: "Enter",
	hint(row) {
		return answerRow(row) === undefined ? undefined : "reply";
	},
	press(row, ctx) {
		const ask = answerRow(row);
		if (ask === undefined) return { kind: "none" };
		return {
			kind: "compose",
			prompt: `reply to ${sanitizeLine(ask.message.fromLabel)}:`,
			run: (text) => ctx.reply(ask.message, text),
		};
	},
};

/** The board's keys, in the order the footer shows them. */
export const BOARD_VERBS: readonly Verb<BoardRow, VerbContext>[] = [removal, answer];

/** What discarding one message did, as the line a person reads. */
export function discardLine(result: DiscardResult, message: BusMessage): string {
	if (result.discarded.length > 0) return `Discarded the message from ${sanitizeLine(message.fromLabel)}.`;
	const kept = result.kept[0];
	if (kept?.reason === "held") {
		return `Not discarded: ${sanitizeLine(kept.holder)} still has it — read it with \`team read\` there.`;
	}
	return "Not discarded: that message is not waiting on this bus any more.";
}

/** The question and the answer for a record whose process is gone: its mail stays, unaccounted. */
function pressRemove(row: SessionRow, ctx: VerbContext): VerbPress {
	const label = sanitizeLine(row.session.label);
	const unread = row.session.unread;
	const question =
		unread === 0
			? `Remove ${label}'s record? It holds no unread mail. y/N`
			: `Remove ${label}'s record? Its ${unread} unread ${unread === 1 ? "message stays" : "messages stay"}, as unaccounted. y/N`;
	return {
		kind: "ask",
		prompt: question,
		run: () => ctx.removeRecord(row.session.id),
	};
}

/** The door a live session row points at, said rather than offered: a row is not a thing `x` removes. */
export function sessionDoor(row: SessionRow): string {
	return row.self
		? "That is you: `/team leave` takes this session off the bus."
		: "A peer's row is its own: it leaves when its process does.";
}

/** The question and the answer for one message: whether a record holds its inbox is the row's own. */
function pressDiscard(message: BusMessage, held: boolean, ctx: VerbContext): VerbPress {
	const sender = sanitizeLine(message.fromLabel);
	return {
		kind: "ask",
		prompt: held
			? `Discard the message from ${sender}? y/N`
			: "Discard it? No record holds it, and nothing can read it again. y/N",
		run: async () => discardLine(await ctx.discard([message.id]), message),
	};
}

/** The question and the answer for one claim. */
function pressRelease(claim: ClaimRecord, ctx: VerbContext): VerbPress {
	const path = sanitizeLine(claim.path);
	if (claim.owner !== ctx.me) {
		return { kind: "say", text: `${path} is ${sanitizeLine(claim.ownerLabel)}'s claim; not released.` };
	}
	return {
		kind: "ask",
		prompt: `Release ${path}? y/N`,
		run: async () => ((await ctx.release(claim.path)) ? `Released ${path}.` : `${path} is no longer yours.`),
	};
}
