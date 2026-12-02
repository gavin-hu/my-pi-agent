/**
 * Answering the decision a parked card waits on: the pen's one ruling, and the lane it resumes in.
 *
 * A `move` by another name — the delegation is the design, not a shortcut: the transition table, the
 * wip limits, the crossing, the notice and the lock are the lane's, and a second machine into
 * `execute` is exactly the drift `rules.ts` exists to prevent. What this adds is the *reason*: a
 * decision nobody wrote down is the silent unblock the brake exists to stop (#1133), so the ruling
 * is required, one line, and it lands as a note the round and `show` print.
 *
 * Its own module because {@link decide} is a step with a grammar (the ruling) and `steps.ts` is at its
 * line bar: one job, named by it, and `rules.ts` dispatches to it like any other step.
 */

import type { Card } from "../board/card.ts";
import { cardRef } from "../board/card.ts";
import { MAX_BLOCKED } from "../board/lane.ts";
import { sanitizeLine } from "../core/text.ts";
import type { Actor } from "../board/contract.ts";
import type { CardOp, Prepared } from "./answer.ts";
import type { BoardIndex } from "./links.ts";
import type { BoardConfig } from "./config.ts";
import { penRefusal } from "./lead.ts";
import { appendNote } from "./signs.ts";
import { move } from "./steps.ts";

/**
 * Answer the decision a parked card waits on: the pen's ruling, and the lane it resumes in.
 *
 * A `move` by another name — the delegation is the design, not a shortcut: the transition table, the
 * wip limits, the crossing, the notice and the lock are the lane's, and a second machine into
 * `execute` is exactly the drift `rules.ts` exists to prevent. What this adds is the *reason*: a
 * decision nobody wrote down is the silent unblock the brake exists to stop (#1133), so the ruling
 * is required, one line, and it lands as a note the round and `show` print.
 *
 * Three refusals are this verb's own. A card that is not blocked waits on nothing. A block of
 * another kind is a different errand with its own door — a contract to fix, or a dependency to
 * finish — and answering it here would make `decide` the generic unblock. And the pen alone may
 * answer: the holder is not asked first, because a card waiting on a decision is not its holder's
 * to rule on, whatever the holder has the tools to do.
 */
export function decide(
	card: Card,
	op: Extract<CardOp, { kind: "decide" }>,
	actor: Actor,
	board: BoardIndex,
	config: BoardConfig,
	now: number,
): Prepared {
	const refused = penRefusal(actor, config.authority);
	if (refused !== undefined)
		return { error: `${cardRef(card.id)} waits on a decision only the pen answers: ${refused}` };
	if (card.lane !== "blocked") {
		return {
			error: `${cardRef(card.id)} is in ${card.lane}; \`decide\` answers a card parked in \`blocked\`.`,
		};
	}
	const kind = card.blocked?.kind;
	if (kind !== "decision") {
		return {
			error: `${cardRef(card.id)} is blocked on ${kind ?? "a record with no kind"}, not on a decision: a contract is fixed with \`contract\` and a dependency finishes, so this card's door is \`move\`.`,
		};
	}
	const why = normalizeRuling(op.why);
	if ("error" in why) return { error: why.error };
	// The proof a resume into `execute` needs, handed in the way a move's is: this verb answers the
	// question, and the lane's own gates still ask what they always asked.
	const moved = move(
		card,
		{
			kind: "move",
			lane: op.lane,
			...(op.artifact === undefined ? {} : { artifact: op.artifact }),
			...(op.ownerLabel === undefined ? {} : { ownerLabel: op.ownerLabel }),
		},
		actor,
		board,
		config,
		now,
	);
	if ("error" in moved) return moved;
	if (moved.fields === null) return moved;
	return {
		...moved,
		fields: { ...moved.fields, ...appendNote(card, actor.label, now, `decided: ${why.text}`) },
	};
}

/**
 * The one-line ruling a `decide` carries, or the refusal for one that cannot be kept.
 *
 * Its own function because two callers ask it — this step, and the call that reads the tool's
 * argument before the write — and a sentence a card cannot hold is worth refusing before the lock.
 */
export function normalizeRuling(raw: unknown): { text: string } | { error: string } {
	if (typeof raw !== "string") {
		return { error: "`decide` needs a reason: `why` is the ruling this card moves on, one line." };
	}
	const text = sanitizeLine(raw).trim();
	if (text === "") {
		return { error: "`decide` needs a reason: `why` is the ruling this card moves on, one line." };
	}
	if (text.length > MAX_BLOCKED) {
		return { error: `a ruling is one line of at most ${MAX_BLOCKED} characters; this one is ${text.length}.` };
	}
	return { text };
}
