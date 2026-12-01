/**
 * `/lead` — the lead mode's one door, both ways.
 *
 * One word and one flag: `/lead` takes the seat and puts the session on the team, and the same word
 * gives both back. A toggle must not be blind in either direction — a seat another session is serving
 * is refused by name rather than taken, and a card this session still holds refuses the way out — so
 * there are three answers, and only two of them move anything.
 *
 * The team is the seat's other half: `/lead` joins it before it names the seat, and giving the seat
 * back leaves the team, so the two records cannot disagree about whether this session is on it. The
 * words stay here and the facts come from the door, the way `lib/workflow/leave.ts` splits them.
 *
 * The body is `import()`ed from the registration in `index.ts`: `board`'s registration graph is at its
 * ceiling, and a session that never types the word should not pay for it.
 */

import type { ExtensionCommandContext, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { sanitizeLine } from "../../lib/format.ts";
import { formatReleased, formatStillOn, type LeaveFacts } from "../../lib/workflow/leave.ts";
import type { LeaveAnswer } from "./runtime.ts";

/** What one call answered: the line to show, and the tone it is news in. */
export interface LeadAnswer {
	text: string;
	tone: "info" | "warning";
}

/**
 * The seat's door, as `/lead` needs it: the one question the toggle asks, its two directions, and what
 * giving it back answered. All of them live in `index.ts`, where the runtime is loaded on first use —
 * the command stays words, so this interface is the whole of what it knows about the seat.
 */
export interface LeadDoor {
	/** Whether this session holds the seat, asked after the reconcile that decides it. */
	held(ctx: ExtensionContext): Promise<boolean>;
	/** Enter, displacing a live holder when `steal`: the line to show, or the sentence that refused. */
	enter(ctx: ExtensionCommandContext, options: { steal: boolean }): Promise<string>;
	/**
	 * Give it back: the blockers that refuse it with the seat untouched, or the leave's facts. The team
	 * goes with the seat, and the slot is the leave's to drop.
	 */
	leave(ctx: ExtensionCommandContext): Promise<LeaveAnswer>;
}

/** Everything one call needs: the seat's door, the context it acts in, and whether a bus is loaded. */
export interface LeadCall {
	door: LeadDoor;
	ctx: ExtensionCommandContext;
	/** Whether the session bus is loaded: a seat without one can coordinate, but cannot sign. */
	bus: boolean;
}

/** The one flag the toggle takes, and the grammar a typo is answered with. */
const TAKE = "--take";
const USAGE = "`/lead` or `/lead --take`";

/** Run one `/lead`, and answer what it did. */
export async function runLead(call: LeadCall, args: string): Promise<LeadAnswer> {
	const words = args
		.trim()
		.split(/\s+/)
		.filter(Boolean)
		.map((word) => word.toLowerCase());
	const unknown = words.find((word) => word !== TAKE);
	if (unknown !== undefined) {
		return { text: `lead: "${unknown}" is not a word this door takes — try ${USAGE}`, tone: "warning" };
	}
	const take = words.includes(TAKE);
	// One direction rule: a seat this session holds means the next `/lead` is the way out, and `--take`
	// only ever means the way in.
	const held = await call.door.held(call.ctx);
	if (held) {
		if (take) {
			return {
				text: "lead: `--take` takes the seat, and this session has it — `/lead` gives it back.",
				tone: "warning",
			};
		}
		const answer = await call.door.leave(call.ctx);
		// The blockers come back with the seat untouched: the line is the leave's own refusal, so a
		// session that leaves twice with the same card reads the verb that frees it.
		if (answer.blocked !== undefined) return { text: formatStillOn(answer.blocked), tone: "warning" };
		const team = teamClause(answer.facts);
		const clauses = ["lead mode off", answer.was ? undefined : "this session was not seated", team.clause].filter(
			(clause): clause is string => clause !== undefined,
		);
		return { text: clauses.join(" · "), tone: team.tone };
	}
	// A seat with no bus can coordinate but cannot sign, and the signature is the half of the job this
	// mode exists for. The board is still a solo work list; it is just not a team.
	if (!call.bus) {
		return {
			text: "lead: the session bus is off — there is no team to lead. `/board` still serves a solo board.",
			tone: "warning",
		};
	}
	const entered = await call.door.enter(call.ctx, { steal: take });
	// What happened, not what was asked: a refused join, name or lease leaves the seat unheld, and the
	// line the door returned is the sentence that says why.
	if (!(await call.door.held(call.ctx))) return { text: entered, tone: "warning" };
	return { text: `lead mode on · ${entered}`, tone: "info" };
}

/**
 * What the way out says about the team, as one clause.
 *
 * The facts are `lib/workflow/leave.ts`'s and the sentence is this door's, except the two the module
 * owns because every door prints them the same way: the blockers' head and the claims that went back.
 */
function teamClause(facts: LeaveFacts | undefined): { clause?: string; tone: "info" | "warning" } {
	if (facts === undefined) return { tone: "info" };
	switch (facts.kind) {
		case "blocked":
			// A card claimed between the precheck and the leave: the seat is down by now, and the refusal
			// is the same one the precheck would have printed.
			return { clause: formatStillOn(facts.blockers), tone: "warning" };
		case "failed":
			return { clause: `the team was not left (${sanitizeLine(facts.error)})`, tone: "warning" };
		case "absent":
			return { clause: "the bus had no record of this session", tone: "info" };
		case "gone": {
			const clause = [`off the team as ${sanitizeLine(facts.name)}`, formatReleased(facts.released)]
				.filter((part): part is string => part !== undefined)
				.join(" · ");
			return { clause, tone: "info" };
		}
	}
}
