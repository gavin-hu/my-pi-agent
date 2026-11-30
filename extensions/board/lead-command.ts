/**
 * `/lead` — the lead mode's one door, both ways.
 *
 * A toggle is the shape the person asked for: one word, and the chip says which state it is in. But a
 * toggle must not be blind in either direction — a seat another session is serving is refused by name
 * rather than taken, and a seat this session never held is said so rather than silently dropped — so
 * there are three answers, and only two of them move anything.
 *
 * The body is `import()`ed from the registration in `index.ts`: `board`'s registration graph is at its
 * ceiling, and a session that never types the word should not pay for it.
 */

import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { LEAD_WORDS, type LeadDoor } from "./commands.ts";

/** What one call answered: the line to show, and the tone it is news in. */
export interface LeadAnswer {
	text: string;
	tone: "info" | "warning";
}

/** Everything one call needs: the seat's door, the context it acts in, and whether a bus is loaded. */
export interface LeadCall {
	door: LeadDoor;
	ctx: ExtensionCommandContext;
	/** Whether the session bus is loaded: a seat without one can coordinate, but cannot sign. */
	bus: boolean;
}

/** The words this door takes beside the bare toggle: the command's own list, so the completer agrees. */
const WORDS: readonly string[] = LEAD_WORDS;

/** The line a direction and a refusal are spelled with, so a typo names the grammar once. */
const USAGE = "`/lead`, `/lead on|off`, or `/lead --take`";

/** Run one `/lead`, and answer what it did. */
export async function runLead(call: LeadCall, args: string): Promise<LeadAnswer> {
	const words = args
		.trim()
		.split(/\s+/)
		.filter(Boolean)
		.map((word) => word.toLowerCase());
	const unknown = words.find((word) => !WORDS.includes(word));
	if (unknown !== undefined) {
		return { text: `lead: "${unknown}" is not a word this door takes — try ${USAGE}`, tone: "warning" };
	}
	const take = words.includes("--take");
	const named = words.filter((word) => word === "on" || word === "off");
	if (named.length > 1) return { text: `lead: one direction at a time — try ${USAGE}`, tone: "warning" };
	if (named[0] === "off" && take) {
		return { text: "lead: `--take` is the on direction — `/lead off` takes nothing.", tone: "warning" };
	}
	const held = await call.door.held(call.ctx);
	// No word means the other direction; a word means that direction whatever the state, so `on` on an
	// already-held seat renews rather than toggling its owner out.
	const on = named[0] === undefined ? !held : named[0] === "on";
	if (!on) {
		if (!held) return { text: "lead: no seat to leave — this session does not hold it.", tone: "info" };
		// Read before the leave: the entry carries the ticket, and standing down drops it.
		const back = await call.door.ticket(call.ctx);
		const left = await call.door.leave(call.ctx);
		const clauses = [
			"lead mode off",
			left.was ? undefined : "this session was not seated",
			back === undefined ? undefined : `back under the name ${back}`,
			left.leftover === undefined ? undefined : `the bus kept the name (${left.leftover})`,
		];
		return { text: clauses.filter((clause): clause is string => clause !== undefined).join(" · "), tone: "info" };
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
	// What happened, not what was asked: a refused name or a refused lease leaves the seat unheld, and the
	// line the door returned is the sentence that says why.
	if (!(await call.door.held(call.ctx))) return { text: entered, tone: "warning" };
	return { text: `lead mode on · ${entered}`, tone: "info" };
}
