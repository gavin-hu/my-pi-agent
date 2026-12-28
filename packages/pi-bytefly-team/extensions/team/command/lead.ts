/**
 * `/lead` — the seat's door: one report, and four words that write.
 *
 * The mode *is* the seat, so the door needs no state of its own to read: a bare word asks the record and
 * writes nothing, and every write names itself. `take` takes the seat — or renews the one this session
 * holds — `drop` gives it back, `steal` displaces a live holder, and `hand <peer>` passes the office on.
 *
 * A command a person or a model may send twice — a retry, a paste, a script that ensures a state — has
 * to be safe to send twice, and that is why the question is the bare word while the writes are spelled:
 * `take` renews on its second call, `drop` with nothing held writes nothing, and the read writes nothing
 * at all, so no retry can mean the opposite of itself.
 *
 * The words are `command/board.ts`'s (`LEAD_WORDS`), because the completer answers before this module is
 * loaded; the runners below are keyed by that table's own type, so a word it adds fails the build until
 * it has an answer here. The body is `import()`ed from the registration in `index.ts`, so a session that
 * never types the word pays nothing for it.
 *
 * A word that reads or claims the seat runs only for a session on the team (#1252): one question at the
 * door (`withoutTeam`), asked after the grammar so a typo is corrected without reading a bus, and before
 * the runner so a refused word writes nothing. `drop` alone is never asked it — giving an office back
 * takes none — and the row says which is which.
 */

import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { HandAnswer } from "../card/seat-answer.ts";
import { LEAD_WORDS, leadHelp, type LeadSpelling, leadSpelling } from "./board.ts";
import type { LeaveAnswer, TakeAnswer } from "../lead/runtime.ts";

/** What one call answered: the line to show, and the tone it is news in. */
export interface LeadAnswer {
	text: string;
	tone: "info" | "warning";
}

/**
 * The seat's door, as `/lead` needs it: the team it stands on, the report, the three writes, and what
 * the seat answered each.
 *
 * All of it lives in `index.ts`, where the runtime is loaded on first use — the command stays words and
 * what they print, so this interface is the whole of what it knows about the seat.
 */
export interface LeadDoor {
	/**
	 * Why this session may not read or claim the seat, or `undefined` when it may.
	 *
	 * The answer is the cause — no bus, then no membership — because the remedy differs: a bus that is
	 * off is a switch, and a session on no team is `/team join`'s. `runLead` asks it once, after the
	 * grammar and before a word that needs the team.
	 */
	withoutTeam(ctx: ExtensionCommandContext): Promise<LeadAnswer | undefined>;
	/**
	 * Report the seat, and write nothing: who holds it, the term left, and the word that moves it.
	 *
	 * The read is the door's rather than the record's because only the session knows whether it is
	 * seated: a lease can name this session while plan mode or a missing team record stands it down, and
	 * a line drawn from the file alone would claim an office the chip does not draw.
	 */
	seat(ctx: ExtensionCommandContext): Promise<LeadAnswer>;
	/**
	 * Take the seat of a member; renew one this session holds.
	 *
	 * `steal` is the one word that displaces a live holder, and it is the person's: this door is typed at
	 * a keyboard, so no model reaches it (#1133). A session on no team is refused either way.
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

/**
 * What a drop says: the office, and only the office.
 *
 * The membership is `/team join`'s and `/team leave`'s — a drop that changed the roster was one door
 * doing two jobs — so this line has one clause and cannot leave a partial behind.
 */
const DROP_LINE = "seat: given back · still on the team";

/** What a drop with nothing held says: nothing moved, and the word that would have. */
const DROP_NONE = "lead: no seat of yours — `/lead take` takes it.";

/** One word's answer, given the slot the grammar filled for it. */
type Runner = (call: LeadCall, slot: string | undefined) => Promise<LeadAnswer>;

/**
 * The four writes, each under the word that names it.
 *
 * A record keyed by the table's own words rather than a lookup with a default, so the list and its
 * answers cannot disagree: a word added to `LEAD_WORDS` is a missing property here, which is a type
 * error rather than a keystroke that answers nothing.
 */
const RUNNERS: Record<LeadSpelling, Runner> = {
	take: (call) => runTake(call),
	drop: (call) => runDrop(call),
	steal: (call) => runTake(call, { steal: true }),
	// The grammar has refused a `hand` with no peer before this table is reached, so the slot is filled.
	hand: (call, peer) => runHand(call, peer as string),
};

/** Run one `/lead`, and answer what it did. */
export async function runLead(call: LeadCall, args: string): Promise<LeadAnswer> {
	// Kept as typed until a word matches: a peer's name is the roster's to spell, so only the verb folds.
	const words = args.trim().split(/\s+/).filter(Boolean);
	const [first = "", ...rest] = words;
	if (first === "") return withinTeam(call, () => call.door.seat(call.ctx));
	const row = LEAD_WORDS.find((entry) => entry.word === first.toLowerCase());
	// The first word this door does not take: a typo is answered with every word, never with silence.
	if (row === undefined) {
		const said = sanitizeLine(first);
		return { text: `lead: "${said}" is not a word this door takes — try ${leadHelp()}`, tone: "warning" };
	}
	const slot: string | undefined = "arg" in row ? row.arg : undefined;
	const usage = `\`/lead ${leadSpelling(row)}\``;
	// One refusal per shape, so a word is corrected as itself rather than as a word it is not: `/lead hand`
	// used to be told that "hand" was no word at all, and `/lead drop kate` that "kate" was none.
	if (slot === undefined && rest.length > 0) {
		return { text: `lead: ${row.word} takes no words — try ${usage}`, tone: "warning" };
	}
	if (slot !== undefined && rest.length === 0) {
		return { text: `lead: ${row.word} needs a ${slot} — try ${usage}`, tone: "warning" };
	}
	if (rest.length > 1) {
		return { text: `lead: ${row.word} takes one ${slot ?? "word"} — try ${usage}`, tone: "warning" };
	}
	const run = () => RUNNERS[row.word](call, rest[0]);
	// The licence is the row's, so a word added without it is gated by the type rather than by a sentence.
	return "team" in row ? withinTeam(call, run) : run();
}

/**
 * Ask the door whether the team is behind this session, and run the word only when it is.
 *
 * Asked once per call, and only after the line has proved it is a line this door can read: a typo and a
 * missing slot are corrected without spending a bus read, and `drop` never reaches here at all.
 */
async function withinTeam(call: LeadCall, run: () => Promise<LeadAnswer>): Promise<LeadAnswer> {
	const refusal = await call.door.withoutTeam(call.ctx);
	return refusal ?? run();
}

/** `take` and `steal`: one write, and the seat's own line for it. */
async function runTake(call: LeadCall, options: { steal?: boolean } = {}): Promise<LeadAnswer> {
	// Taken and renewed are the same news to the person who typed `take` — the seat is theirs for another
	// term — so the line is the door's, and a displacement adds only who was told.
	const answer = await call.door.take(call.ctx, options);
	return { text: answer.text, tone: answer.kind === "refused" ? "warning" : "info" };
}

/** `hand <peer>`: the office changes hands in one write, and the taker is told whose it was. */
async function runHand(call: LeadCall, peer: string): Promise<LeadAnswer> {
	const answer = await call.door.hand(call.ctx, peer);
	return answer.ok
		? { text: answer.text, tone: "info" }
		: { text: `lead: ${sanitizeLine(answer.error)}`, tone: "warning" };
}

/** `drop`: the seat goes back, and the membership is not this door's to move. */
async function runDrop(call: LeadCall): Promise<LeadAnswer> {
	const answer = await call.door.drop(call.ctx);
	return { text: answer.was ? DROP_LINE : DROP_NONE, tone: answer.was ? "info" : "warning" };
}
