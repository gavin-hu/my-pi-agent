/**
 * The board's removals, as one table: what a row offers, what it asks, and what it says when it will
 * not touch the row at all.
 *
 * `x` removes what is under the cursor and `c` ends what the message TTL has already taken in the
 * tab in front of the person. They are keys and not `session` actions because they destroy
 * evidence: a person does it, in a screen that can ask, and no tool call can. One table over the
 * three surfaces a key has — its hint, its question, its answer — so a key cannot be hinted and
 * unknown, or known and unoffered, which is the rule `SESSIONS_WORDS` kept for the words it held.
 *
 * The screen's own vocabulary stays in the screen: a verb is told which mail tab is in front of the
 * person as a `MailScope`, so this module never learns what a "scope" is beyond the bus's two.
 */

import { sanitizeLine } from "../../../lib/core/format.ts";
import { formatClean } from "../format.ts";
import type { SessionRow } from "../rows.ts";
import type { BusMessage, ClaimRecord, CleanResult, DiscardResult, MailScope } from "../types.ts";

/** One row the board draws, whatever tab it is on. */
export type BoardRow =
	| { kind: "session"; row: SessionRow }
	| { kind: "message"; message: BusMessage }
	| { kind: "claim"; claim: ClaimRecord };

/** What a verb may reach: the bus's two removals, and this session's id to read a row as its own. */
export interface VerbContext {
	/** This session's id: a claim under another owner is not this session's to release. */
	readonly me: string;
	/** The mail tab in front of the person, or undefined on a tab that is not mail. */
	readonly scope: MailScope | undefined;
	/** The message TTL, spelled for a question: `1d`, `24h`. */
	readonly ttl: string;
	release(path: string): Promise<boolean>;
	discard(ids: readonly string[]): Promise<DiscardResult>;
	clean(scope: MailScope): Promise<CleanResult>;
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
				return pressDiscard(row.message, ctx);
			case "claim":
				return pressRelease(row.claim, ctx);
			case "session":
				return { kind: "say", text: sessionDoor(row.row) };
			default:
				return { kind: "none" };
		}
	},
};

/**
 * `c`: end the mail the message TTL has already taken in the tab in front of the person.
 *
 * The Inbox tab sweeps this session's own inbox and the Unaccounted tab sweeps the inboxes no record
 * holds — the two halves the heartbeat sweeps together on the clock, on a person's word instead. It
 * is offered on those two tabs and nowhere else, because a tab is the object it acts on.
 */
const clean: BoardVerb = {
	key: "c",
	hint(_row, ctx) {
		return ctx.scope === undefined ? undefined : "clean";
	},
	press(_row, ctx) {
		const scope = ctx.scope;
		if (scope === undefined) return { kind: "none" };
		return {
			kind: "ask",
			prompt:
				scope === "inbox"
					? `Clean this inbox of mail older than ${ctx.ttl}? y/N`
					: `Clean the mail older than ${ctx.ttl} that no record holds? y/N`,
			run: async () => formatClean(await ctx.clean(scope), ctx.ttl),
		};
	},
};

/** The board's removals, in the order the footer shows them. */
export const BOARD_VERBS: readonly BoardVerb[] = [removal, clean];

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

/** The question and the answer for one message. */
function pressDiscard(message: BusMessage, ctx: VerbContext): VerbPress {
	const sender = sanitizeLine(message.fromLabel);
	return {
		kind: "ask",
		prompt:
			ctx.scope === "unaccounted"
				? "Discard it? No record holds it, and nothing can read it again. y/N"
				: `Discard the message from ${sender}? y/N`,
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
