/**
 * The board's moves: which exist, what each one requires, and where a card may go next.
 *
 * {@link TRANSITIONS} is the rule: every lane change a `move` may make, and the gates in front of
 * it. `rules.ts` enforces the requirements and the tool stops carrying a second copy of the list,
 * which is how one surface came to offer a move another refused. {@link LANE_RULES} is the standing
 * half of the same judgement — which lane has no owner, which is the end of the line, and which
 * admits cards by pull — and the lane it describes is `board/lane.ts`'s record.
 *
 * Value-only: no I/O, no clock. A route is a sentence about `card.lane` rather than something the
 * caller invents.
 */

import type { Card } from "../board/card.ts";
import { LANES, type Lane } from "../board/lane.ts";
import { LANE_WORDS, type LaneWords } from "./tone.ts";

/**
 * How a card records its plan again, which depends on the lane it is in.
 *
 * `contract` is written in `plan` and nowhere else, so a refusal that names it from `execute` would
 * send a reader into another refusal — and from the pool the missing step is the claim. A finished
 * card cannot be re-planned at all; that branch is unreachable through a gate, and says the fact
 * rather than a route so the table is complete for its type.
 *
 * Here rather than beside the plan gates, because it is a lane rule and every refusal that names a
 * door has to agree: `noVerifyCommand` in `lead.ts` used to spell the route itself, and named
 * `contract` to a card in `execute`, where `contract` is refused (#602).
 */
export function contractRoute(card: Pick<Card, "lane">): string {
	switch (card.lane) {
		case "plan":
			return "record it with `contract`.";
		case "backlog":
			return "claim it, then record it with `contract`.";
		case "blocked":
		case "execute":
			return "move it back to plan, then record it with `contract`.";
		case "done":
			return "a finished card's plan cannot change.";
	}
}

/**
 * When the card's work began: its first entry into `execute`, or its creation.
 *
 * A landing is a merge that landed *after* the work started, and the board reads that window off
 * the card. The lane's own entry is the wrong end of it: a card put back through the pool and
 * re-claimed after its branch merged is the same work continued, and `laneSince` — which answers
 * how long the card has been where it is — would put the merge before the window and make the
 * close impossible (#670).
 *
 * The first entry can be gone: the log is capped, and its oldest lines are the first to drop. The
 * fallback is creation, which is earlier rather than later, so the window is never *narrower* than
 * the work — and a merge is only ever named when it carries the reviewed commit, which is a commit
 * of this card's own branch and cannot predate the card.
 */
export function workStartedAt(card: Pick<Card, "log" | "createdAt">): number {
	const first = card.log?.find((entry) => entry.lane === "execute");
	return first?.at ?? card.createdAt;
}

/**
 * What one lane is held to: the words `tone.ts` prints for it, and the three flags a rule reads.
 */
export interface LaneRule extends LaneWords {
	/**
	 * Whether a card in this lane has no owner.
	 *
	 * `backlog` is the pool, so a card nobody has taken belongs there; every other lane is
	 * somebody's, which is what a claim, a release, and `isCard`'s invariant turn on.
	 */
	ownerless: boolean;
	/** Whether the lane is the end of the line: nothing moves out of it. */
	terminal: boolean;
	/** Whether the lane admits cards by pull, and so is held to a WIP limit. */
	pulled: boolean;
}

/**
 * One rule per lane, keyed by the lane itself so a lane cannot arrive without one.
 *
 * The words are `tone.ts`'s, spread in rather than typed a second time, so a lane's label has one
 * source: a surface prints {@link LANE_WORDS}, and only a rule reads this table.
 */
export const LANE_RULES: Record<Lane, LaneRule> = {
	backlog: { ...LANE_WORDS.backlog, ownerless: true, terminal: false, pulled: false },
	plan: { ...LANE_WORDS.plan, ownerless: false, terminal: false, pulled: true },
	execute: { ...LANE_WORDS.execute, ownerless: false, terminal: false, pulled: true },
	blocked: { ...LANE_WORDS.blocked, ownerless: false, terminal: false, pulled: false },
	done: { ...LANE_WORDS.done, ownerless: false, terminal: true, pulled: false },
};

/**
 * What a move must satisfy before it is allowed.
 *
 * Each name is one gate `rules.ts` can answer from the card, the board, and the fact the
 * caller handed in: `contract` is the four lines being present, `approval` is somebody who
 * does not hold the card having read them, `review` is the same for the finished work,
 * `artifact` is the plan file the card is executed against — recorded, and proved to be in
 * this repository's plan store — `blocker` is the recorded reason and kind, and `waiting` is
 * no unfinished dependency. The blocker's own kind is a label: where a blocked card may go is
 * decided by what it has, not by what it was blocked on.
 */
export const REQUIREMENTS = ["contract", "approval", "review", "landing", "artifact", "blocker", "waiting"] as const;

/** One requirement a transition may carry. */
export type Requirement = (typeof REQUIREMENTS)[number];

/** One lane change a `move` may make, and the gates in front of it. */
export interface Transition {
	from: Lane;
	to: Lane;
	/** Checked in this order, so a card missing two things hears about the first. */
	needs: readonly Requirement[];
}

/**
 * The lane changes a `move` may make.
 *
 * Absent pairs are refused, and the two absences that matter are deliberate: nothing moves
 * *into* `backlog` (a card nobody holds is `release`'s or `reclaim`'s decision, not a
 * move's), and nothing moves *out of* `done` (finished work is history). Re-planning is
 * `execute → plan`, and a blocked card goes back to `plan` or resumes in `execute` — either
 * one into a lane that has room for it, since a block frees a slot rather than reserving one.
 *
 * The dependency gate is not one of these: it belongs to the pull out of the pool, which
 * `claim` asks itself, and to `execute` and `done`. Planning is where a wait is read against
 * the contract, so a card may be planned before the work it waits on is finishable.
 *
 * `execute` has two doors and asks the same gates at both: no unfinished dependency, the
 * contract's four lines, the plan file the card is executed against, and the approval a
 * session that does not hold the card gave. The plan joins the contract rather than `done`
 * because a plan recorded after the work began is a note about what happened, not the
 * agreement the work was done against. So the way out of a block follows the card's state
 * rather than the block's kind — a card blocked from `plan` cannot enter `execute` until it
 * has been planned, proved, and approved, and one blocked from `execute` already carries all
 * three and resumes.
 */
export const TRANSITIONS: readonly Transition[] = [
	{ from: "backlog", to: "plan", needs: [] },
	{ from: "plan", to: "execute", needs: ["waiting", "contract", "artifact", "approval"] },
	{ from: "plan", to: "blocked", needs: ["blocker"] },
	{ from: "execute", to: "plan", needs: [] },
	{ from: "execute", to: "blocked", needs: ["blocker"] },
	{ from: "execute", to: "done", needs: ["waiting", "review", "landing", "artifact"] },
	{ from: "blocked", to: "plan", needs: [] },
	{ from: "blocked", to: "execute", needs: ["waiting", "contract", "artifact", "approval"] },
];

/** The one transition from `from` to `to`, or `undefined` when a move may not make it. */
export function transitionOf(from: Lane, to: Lane): Transition | undefined {
	return TRANSITIONS.find((transition) => transition.from === from && transition.to === to);
}

/** Where a lane sits in {@link LANES}: the order a listing, a tray, and a rollup share. */
export function laneIndex(lane: Lane): number {
	return LANES.indexOf(lane);
}

/** The lanes a `move` may name, in lane order: everything but `backlog`, which `release` reaches. */
export function movableLanes(): Lane[] {
	return LANES.filter((lane) => lane !== "backlog");
}

/**
 * The lanes a `move` from `lane` may reach, in lane order.
 *
 * `steps.ts` reads this for one question, which is also the sentence its refusal prints. The
 * tool's `lane` description names `movableLanes()` instead: it has no card, so it cannot ask
 * which targets exist from a lane it does not know.
 */
export function targetsFrom(lane: Lane): Lane[] {
	return LANES.filter((to) => transitionOf(lane, to) !== undefined);
}
