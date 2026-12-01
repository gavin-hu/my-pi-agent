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
import { sanitizeLine } from "../../lib/core/format.ts";
import { formatReleased, formatStillOn, type LeaveFacts } from "../../lib/workflow/leave.ts";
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
	/** Take the seat, joining the team when there is no record; renew one this session holds. */
	take(ctx: ExtensionCommandContext): Promise<TakeAnswer>;
	/** Give the seat back, and restore the roster this mode found. */
	drop(ctx: ExtensionCommandContext): Promise<LeaveAnswer>;
}

/** Everything one call needs: the seat's door, and the context it acts in. */
export interface LeadCall {
	door: LeadDoor;
	ctx: ExtensionCommandContext;
}

/** The one verb, and the grammar a typo is answered with. */
const DROP = "drop";
const USAGE = "`/lead` or `/lead drop`";

/** Run one `/lead`, and answer what it did. */
export async function runLead(call: LeadCall, args: string): Promise<LeadAnswer> {
	const words = args
		.trim()
		.split(/\s+/)
		.filter(Boolean)
		.map((word) => word.toLowerCase());
	if (words.length === 0) return runTake(call);
	if (words.length === 1 && words[0] === DROP) return runDrop(call);
	// The first word this door does not take: a typo is answered with both verbs, never with silence.
	const unknown = words.find((word) => word !== DROP) ?? (words[0] as string);
	return { text: `lead: "${sanitizeLine(unknown)}" is not a word this door takes — try ${USAGE}`, tone: "warning" };
}

/** Bare `/lead`: the three things a take can answer, each in the tone it is news in. */
async function runTake(call: LeadCall): Promise<LeadAnswer> {
	const answer = await call.door.take(call.ctx);
	if (answer.kind === "refused") return { text: answer.text, tone: "warning" };
	// A renewal is not a mode coming on: it is the mode already on, saying so for another term.
	if (answer.kind === "renewed") return { text: answer.text, tone: "info" };
	return { text: `lead mode on · ${answer.text}`, tone: "info" };
}

/** `/lead drop`: the seat always goes back; what the roster did is the clause after it. */
async function runDrop(call: LeadCall): Promise<LeadAnswer> {
	const answer = await call.door.drop(call.ctx);
	// Nothing was held, so nothing moved: this door is the way in, and the refusal says which word.
	if (!answer.was) return { text: "lead: no seat of yours — `/lead` takes it.", tone: "warning" };
	return dropLine(answer.facts);
}

/**
 * What the way out says, as one line: the mode off, and the roster it restored.
 *
 * The seat is down by the time this is written, so every clause here is about the team — including
 * the one that says a card still holds this session on it, whose refusal is the only partial the
 * mode may leave behind.
 */
function dropLine(facts: LeaveFacts | undefined): LeadAnswer {
	const head = "lead mode off · seat given back";
	// The mode did not join this session, so it has nothing to restore: the roster is the one it found.
	if (facts === undefined) return { text: `${head} · still on the team`, tone: "info" };
	switch (facts.kind) {
		// A card claimed between the drop and the leave: the seat is down, and the refusal names the verb.
		case "blocked":
			return { text: `${head}\n${formatStillOn(facts.blockers)}`, tone: "warning" };
		case "failed":
			return { text: `${head} · the team was not left (${sanitizeLine(facts.error)})`, tone: "warning" };
		case "absent":
			return { text: `${head} · the bus had no record of this session`, tone: "info" };
		case "gone":
			return {
				text: [head, `off the team as ${sanitizeLine(facts.name)}`, formatReleased(facts.released)]
					.filter((part): part is string => part !== undefined)
					.join(" · "),
				tone: "info",
			};
	}
}
