/**
 * The board's removals, as one table: what a row offers, what it asks, and what it says when it will
 * not touch the row at all.
 *
 * `x` removes what is under the cursor — a claim this session holds, a message it may clear. It is
 * a key and not a `session` action because it destroys evidence: a person does it, in a screen that
 * can ask, and no tool call can. One table over the three surfaces a key has — its hint, its
 * question, its answer — so a key cannot be hinted and unknown, or known and unoffered.
 *
 * Nothing here waits on the clock: the time-to-live sweep is the heartbeat's, and a person who wants
 * a message gone now asks for that row, not for the hour that took it.
 */

import { sanitizeLine } from "../../../lib/core/text.ts";
import type { SessionRow } from "../rows.ts";
import type { BusMessage, ClaimRecord, DiscardResult } from "../types.ts";

/** One row the board draws, whatever tab it is on. */
export type BoardRow =
	| { kind: "session"; row: SessionRow }
	| { kind: "message"; message: BusMessage; held: boolean }
	| { kind: "claim"; claim: ClaimRecord };

/** What a verb may reach: the bus's two removals, and this session's id to read a row as its own. */
export interface VerbContext {
	/** This session's id: a claim under another owner is not this session's to release. */
	readonly me: string;
	release(path: string): Promise<boolean>;
	discard(ids: readonly string[]): Promise<DiscardResult>;
}

/**
 * What one press does: act, ask first, say why not — or nothing, when the key is not this row's.
 *
 * `run` answers with the line the footer shows, so a verb owns its own sentence and the screen
 * never spells one.
 */
export type VerbPress =
	| { kind: "run"; run: () => Promise<string> }
	| { kind: "ask"; prompt: string; run: () => Promise<string> }
	| { kind: "say"; text: string }
	| { kind: "none" };

export interface BoardVerb {
	readonly key: string;
	/** The words beside the key, or undefined when this row has no such act to offer. */
	hint(row: BoardRow | undefined, ctx: VerbContext): string | undefined;
	/** What pressing it does here, row and tab included. */
	press(row: BoardRow | undefined, ctx: VerbContext): VerbPress;
}

/**
 * `x`: remove what is under the cursor — a claim this session holds, or a message it may clear.
 *
 * A peer's claim is refused with its holder's name, and a session row is not a thing `x` removes at
 * all: its row goes when its process does, and this session's own row goes through `/team leave`,
 * which owns the blockers. Neither is hinted, because the footer does not advertise what it cannot
 * do — but pressing the key there still answers, which is cheaper than a key that looks dead.
 */
const removal: BoardVerb = {
	key: "x",
	hint(row, ctx) {
		if (row?.kind === "message") return "discard";
		if (row?.kind === "claim" && row.claim.owner === ctx.me) return "release";
		return undefined;
	},
	press(row, ctx) {
		switch (row?.kind) {
			case "message":
				return pressDiscard(row.message, row.held, ctx);
			case "claim":
				return pressRelease(row.claim, ctx);
			case "session":
				return { kind: "say", text: sessionDoor(row.row) };
			default:
				return { kind: "none" };
		}
	},
};

/** The board's removals, in the order the footer shows them. */
export const BOARD_VERBS: readonly BoardVerb[] = [removal];

/** What discarding one message did, as the line a person reads. */
export function discardLine(result: DiscardResult, message: BusMessage): string {
	if (result.discarded.length > 0) return `Discarded the message from ${sanitizeLine(message.fromLabel)}.`;
	const kept = result.kept[0];
	if (kept?.reason === "held") {
		return `Not discarded: ${sanitizeLine(kept.holder)} still has it — read it with \`session read\` there.`;
	}
	return "Not discarded: that message is not waiting on this bus any more.";
}

/** The door a session row points at, said rather than offered: a row is not a thing `x` removes. */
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
