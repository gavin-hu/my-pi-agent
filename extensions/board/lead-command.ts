/**
 * `/lead` — the lead mode's one door, in two words.
 *
 * The mode *is* the seat, so the door needs no state of its own to read: the verb the person typed is
 * the direction. A bare word takes the seat, or renews the one this session already holds; `drop`
 * gives it back and puts the team roster back the way the mode found it.
 *
 * Two verbs and no flags, because a toggle cannot be retried: the same word twice would mean the
 * opposite of itself, and a command a person or a model may send twice — a retry, a paste, a script
 * that ensures a state — has to be safe to send twice. `take` never stands anything down, so a second
 * `/lead` renews; `drop` with nothing held writes nothing at all.
 *
 * The team goes with the seat, and only as far as the mode put it there: the runtime records whether
 * its own join created the session's record, so a teammate that took the seat stays a teammate, while
 * a session the mode recruited is taken back off the team. The facts come from the door, and the
 * words are here, the way `lib/workflow/leave.ts` splits them.
 *
 * The body is `import()`ed from the registration in `index.ts`: `board`'s registration graph is at its
 * ceiling, and a session that never types the word should not pay for it.
 */

import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { sanitizeLine } from "../../lib/core/text.ts";
import type { HandAnswer } from "../../lib/workflow/seat-answer.ts";
import type { LeaveAnswer, TakeAnswer } from "./runtime.ts";

/** What one call answered: the line to show, and the tone it is news in. */
export interface LeadAnswer {
	text: string;
	tone: "info" | "warning";
}

/**
 * The seat's door, as `/lead` needs it: the two verbs, and what the seat answered each of them.
 *
 * Both live in `index.ts`, where the runtime is loaded on first use — the command stays words, so
 * this interface is the whole of what it knows about the seat.
 */
export interface LeadDoor {
	/**
	 * Take the seat of a member; renew one this session holds.
	 *
	 * `steal` is the one word that displaces a live holder, and it is the person's: this door is typed
	 * at a keyboard, so no model reaches it (#1133). A session on no team is refused either way.
	 */
	take(ctx: ExtensionCommandContext, options?: { steal?: boolean }): Promise<TakeAnswer>;
	/** Give the seat back. The roster is untouched: membership has its own doors. */
	drop(ctx: ExtensionCommandContext): Promise<LeaveAnswer>;
	/** Hand it to a peer a live record names, and tell them whose office it was. */
	hand(ctx: ExtensionCommandContext, to: string): Promise<HandAnswer>;
}

/** Everything one call needs: the seat's door, and the context it acts in. */
export interface LeadCall {
	door: LeadDoor;
	ctx: ExtensionCommandContext;
}

/** The three words this door takes, and the grammar a typo is answered with. */
const DROP = "drop";
const STEAL = "steal";
const HAND = "hand";

/**
 * What the way out says: the office, and only the office.
 *
 * The membership is `/team join`'s and `/team leave`'s since #1133 — a drop that changed the roster was
 * one door doing two jobs — so this line has one clause and cannot leave a partial behind.
 */
const DROP_LINE = "lead mode off · seat given back · still on the team";
const USAGE = "`/lead`, `/lead drop`, `/lead steal` or `/lead hand <peer>`";

/** Run one `/lead`, and answer what it did. */
export async function runLead(call: LeadCall, args: string): Promise<LeadAnswer> {
	const words = args
		.trim()
		.split(/\s+/)
		.filter(Boolean)
		.map((word) => word.toLowerCase());
	if (words.length === 0) return runTake(call);
	if (words.length === 1 && words[0] === DROP) return runDrop(call);
	if (words.length === 1 && words[0] === STEAL) return runTake(call, { steal: true });
	if (words[0] === HAND && words.length > 1 && words.length === 2) return runHand(call, words[1] as string);
	// The first word this door does not take: a typo is answered with every verb, never with silence.
	const unknown = words.find((word) => word !== DROP && word !== STEAL && word !== HAND) ?? (words[0] as string);
	return { text: `lead: "${sanitizeLine(unknown)}" is not a word this door takes — try ${USAGE}`, tone: "warning" };
}

/** Bare `/lead`: the three things a take can answer, each in the tone it is news in. */
async function runTake(call: LeadCall, options: { steal?: boolean } = {}): Promise<LeadAnswer> {
	const answer = await call.door.take(call.ctx, options);
	if (answer.kind === "refused") return { text: answer.text, tone: "warning" };
	// A renewal is not a mode coming on: it is the mode already on, saying so for another term.
	if (answer.kind === "renewed") return { text: answer.text, tone: "info" };
	return { text: `lead mode on · ${answer.text}`, tone: "info" };
}

/** `/lead hand <peer>`: the office changes hands in one write, and the taker is told whose it was. */
async function runHand(call: LeadCall, to: string): Promise<LeadAnswer> {
	const answer = await call.door.hand(call.ctx, to);
	return answer.ok
		? { text: answer.text, tone: "info" }
		: { text: `lead: ${sanitizeLine(answer.error)}`, tone: "warning" };
}

/** `/lead drop`: the seat goes back, and the membership is not this door's to move. */
async function runDrop(call: LeadCall): Promise<LeadAnswer> {
	const answer = await call.door.drop(call.ctx);
	// Nothing was held, so nothing moved: this door is the way in, and the refusal says which word.
	if (!answer.was) return { text: "lead: no seat of yours — `/lead` takes it.", tone: "warning" };
	return { text: DROP_LINE, tone: "info" };
}
