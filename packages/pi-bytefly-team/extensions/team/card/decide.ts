/**
 * Resuming a parked card: the pen's ruling, and the lane the card's facts put it back in.
 *
 * A `move` by another name — the delegation is the design, not a shortcut: the wip limits, the
 * crossing, the notice and the lock are the lane's, and a second machine into `execute` is exactly
 * the drift `rules.ts` exists to prevent. What this adds is the *reason*: a resume may say, in one
 * line, what the card waited for, and it lands as a note the round and `show` print. The lane it
 * resumes in is derived, never chosen: a card whose approval still speaks goes back to `execute`,
 * and one whose promise changed goes back to `plan`.
 */

import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { cardRef } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { MAX_WAITING } from "@gavin-hu/pi-bytefly/lib/record/board/lane.ts";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { Actor } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { speaks } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import type { CardOp, Prepared } from "./answer.ts";
import type { BoardIndex } from "@gavin-hu/pi-bytefly/lib/record/board/links.ts";
import type { BoardConfig } from "./config.ts";
import { appendNote } from "./signs.ts";
import { move } from "./steps.ts";

/**
 * Resume a parked card: the lane its own facts derive it to, and the ruling when one is given.
 *
 * Three refusals are this verb's own. A card that is not parked waits on nothing. And the pen alone
 * may resume a park a human set, because a card waiting on a decision is not its holder's to rule
 * on, whatever the holder has the tools to do.
 */
export function decide(
	card: Card,
	op: Extract<CardOp, { kind: "decide" }>,
	actor: Actor,
	board: BoardIndex,
	config: BoardConfig,
	now: number,
): Prepared {
	if (card.lane !== "blocked") {
		return {
			error: `${cardRef(card.id)} is in ${card.lane}; \`resume\` answers a card parked in \`blocked\`.`,
		};
	}
	const why = op.why === undefined ? undefined : normalizeRuling(op.why);
	if (why !== undefined && "error" in why) return { error: why.error };
	// The lane the remaining facts derive: an approval that still speaks is an executing card, and
	// one that does not is a card being planned again.
	const target = speaks(card, "approve") !== undefined ? "execute" : "plan";
	// The proof a resume into `execute` needs, handed in the way a move's is: this verb answers the
	// question, and the lane's own gates still ask what they always asked.
	const moved = move(
		card,
		{
			kind: "move",
			lane: target,
			...(op.artifact === undefined ? {} : { artifact: op.artifact }),
			...(op.ownerLabel === undefined ? {} : { ownerLabel: op.ownerLabel }),
		},
		actor,
		board,
		config,
		now,
	);
	if ("error" in moved) return moved;
	if (moved.fields === null || why === undefined) return moved;
	return {
		...moved,
		fields: { ...moved.fields, ...appendNote(card, actor.label, now, `decided: ${why.text}`) },
	};
}

/**
 * The one-line ruling a `resume` may carry, or the refusal for one that cannot be kept.
 *
 * Its own function because two callers ask it — this step, and the call that reads the tool's
 * argument before the write — and a sentence a card cannot hold is worth refusing before the lock.
 */
export function normalizeRuling(raw: unknown): { text: string } | { error: string } {
	if (typeof raw !== "string") {
		return { error: "a ruling is one line: `why` is what this card moves on." };
	}
	const text = sanitizeLine(raw).trim();
	if (text === "") {
		return { error: "a ruling is one line: `why` is what this card moves on." };
	}
	if (text.length > MAX_WAITING) {
		return { error: `a ruling is one line of at most ${MAX_WAITING} characters; this one is ${text.length}.` };
	}
	return { text };
}
