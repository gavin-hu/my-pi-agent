/**
 * The shapes `team` registers and reports.
 *
 * A `team` result is usually one card plus what happened to the handoff, so the details
 * say both: `assigned` is who the card went to, `delivered` is the labels the bus wrote
 * a message file for, and a send that never landed is a refusal carrying the card as it
 * is — a card is never left in a state the report does not describe. `ask` is the one verb
 * with no card: it reports the same two send facts and nothing else.
 *
 * The prompt text lives here for the reason `board`'s action docs do: `test/prompt-budget.test.ts`
 * measures the registered surface, so the words are exported where a test can reach them, and the
 * description is the only place a verb's behaviour is written down.
 *
 * Only the verbs that send mail are here. A card's own state — the claim that takes one, the reclaim
 * that gives one back, the plan, the two signs — is `board`'s: it is one store operation with one
 * sentence and one result line there, and this tool offering it a second time is what #581 removed.
 */

import type { Card } from "../../lib/workflow/card.ts";
import type { CardOwner } from "../../lib/workflow/card.ts";
import { LEAD_ROUND } from "../../lib/workflow/round-text.ts";
import type { DeliveryFailure } from "../../lib/session/client.ts";
import { memberOf } from "../../lib/json.ts";

/** The tool's name. `board` owns the cards; `team` owns the round. */
export { TEAM_TOOL } from "../../lib/tool-names.ts";

/**
 * The four actions: hand a card out, offer one, ask a question, and take the lead's seat.
 *
 * `seat` is the odd one — it touches no card — and it is here because the seat is the round's: the
 * lead dispatches from it, and a peer that wants it asks the round. A card's own state stays
 * `board`'s.
 */
export const TEAM_ACTIONS = ["assign", "offer", "ask", "seat"] as const;

/** One action. */
export type TeamAction = (typeof TEAM_ACTIONS)[number];

/** The verbs `seat` knows: take the lead's lease, hand it on, or drop it. */
export const SEAT_VERBS = ["take", "hand", "drop"] as const;

/** One seat verb. */
export type SeatVerb = (typeof SEAT_VERBS)[number];

/** Whether a value is one of the seat's verbs. */
export function isSeatVerb(value: unknown): value is SeatVerb {
	return typeof value === "string" && (SEAT_VERBS as readonly string[]).includes(value);
}

/** What a round is, and what each of its three verbs does. */
export const TEAM_DESCRIPTION =
	"Run a round over the board: `assign` records a running session as the owner and sends it the handoff; " +
	"`offer` broadcasts an unclaimed card to every live session and records the moment it was made; `ask` sends a peer " +
	"a question and reports what the bus did with it; `seat` takes, hands or drops the board's seat, so a session " +
	"serving no page can hold it — a live holder needs `steal`, and is told. A card's own state is `board`'s.";

/** The one line in the system prompt's tool list. */
export const TEAM_SNIPPET =
	"Run a round over the board: assign a card to a running session, offer one, ask one peer a question, or take the board's seat.";

/** The round's habits, `team.lead`'s duty with `LEAD_ROUND`, and the `board` verbs a lead still reaches for. */
export const TEAM_GUIDELINES = [
	"Offer a card nobody has taken; assign one you mean a particular peer to hold; take one yourself with " +
		"`board` action `claim`, then plan and record it.",
	// The lead's duty and the round's own line, both from `LEAD_ROUND`: `/team`'s description says the
	// same sentence, so the two doors onto the round cannot name it differently. It is also the only
	// always-on sentence naming `team.lead`: `board`'s `approve` doc carried the key until this one
	// took it, and two statements of who signs is how a gate drifts from its config.
	`${LEAD_ROUND} If you are \`team.lead\`, it is yours: read it with \`board\` list \`round\`, then sign ` +
		"`approve` and `review`.",
	"Ask a peer with `ask` when a card cannot answer the question — the round says what a session holds, not how " +
		"the work is going — and read the inbox before asking again.",
	"When a result says `Not listening`, say so: the message waits for that peer's next turn.",
	"Reclaim a card whose owner stopped with `board` rather than editing someone else's work.",
];

/** What one call did. */
export interface TeamDetails {
	action: TeamAction;
	/** The card after the action, or the one a refusal left alone. */
	card?: Card;
	/** Who the card was assigned to, when the assignment happened. */
	assigned?: CardOwner;
	/**
	 * The labels a message file was written for, when the send landed: the one peer for
	 * `assign` and `ask`, every other live session for `offer`.
	 */
	delivered?: string[];
	/**
	 * The peers the message reached whose record says they are not listening, so it waits
	 * for their next turn instead of being raised as one. Absent when every peer listens.
	 */
	notListening?: string[];
	/**
	 * The peers the message reached whose record has aged out: the file is in the inbox, and nothing
	 * says the session is still there to read it.
	 */
	quiet?: string[];
	/** The peers no message file could be written for, when the send reached somebody else. */
	failed?: DeliveryFailure[];
	/**
	 * The id this `ask` minted, so the caller can match an answer to it.
	 *
	 * The only record of an ask: the message text carries the same string, and a reply that opens with
	 * `re: <id>` is what pairs the two. Present on `ask` alone.
	 */
	askId?: string;
	/**
	 * A refusal's reason, which the renderer draws instead of the details. */
	error?: string;
}

/**
 * The fields each action acts on: what a call may carry, per action.
 *
 * The parameters are one flat object, so a field is published to every action at once,
 * and only this table stops one reaching an action that would drop it. `to` is `assign`'s
 * and `ask`'s: an `offer` that named a peer was broadcast to every live session instead, and a
 * `reclaim` that named one took the card back from whoever held it.
 *
 * A test holds the other direction — every published parameter but `action` is claimed
 * here — so a field cannot be published without an action that acts on it.
 */
export const ACTION_FIELDS: Record<TeamAction, readonly string[]> = {
	assign: ["card", "to", "note"],
	offer: ["card", "note"],
	ask: ["to", "question"],
	seat: ["verb", "to", "steal"],
};

/** Whether a value is one of the actions, so an unknown one is a refusal and not a crash. */
export function normalizeTeamAction(raw: unknown): TeamAction | undefined {
	return memberOf(TEAM_ACTIONS, raw);
}
