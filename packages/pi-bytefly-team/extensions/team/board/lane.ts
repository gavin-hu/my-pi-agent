/**
 * The board's lanes, and what the record holds about them: the five, and one park.
 *
 * Five lanes, and a card is in exactly one of them: `backlog` is the pool nobody holds,
 * `plan` is where a contract is written and approved, `execute` is where the work happens,
 * `blocked` is a card waiting on a decision, and `done` is closed. A lane is not a status
 * among others — an approval and a review are facts about a card, not places it can be — so
 * the page receives {@link LANES} in the snapshot and the tool's schema is generated from it.
 *
 * The lane a card is in is derived from those facts by {@link laneOf}, and never stored: a
 * card file says who holds it, what it is waiting on, and the merge that closed it, and the
 * lane is what those say together. That is why one {@link Waiting} record replaces the old
 * `blocked` and `shelved` pair: a park is a park whether the card is owned or in the pool.
 *
 * This is the record's half. The word a lane prints and the colour it wears are
 * `workflow/tone.ts`'s.
 *
 * Value-only: no I/O, no clock. A caller that has a card reads {@link laneOf}.
 */

import type { Card } from "./card.ts";
import { isEscalationMark, type EscalationMark } from "./escalation.ts";
import { speaks } from "./sign.ts";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { overLimit } from "@gavin-hu/pi-bytefly/lib/base/copy.ts";

/** The lanes, in the order the page, the rollup, and the transcript read them. */
export const LANES = ["backlog", "plan", "execute", "blocked", "done"] as const;

/** One lane a card can sit in. */
export type Lane = (typeof LANES)[number];

/** Whether `value` is one of the lanes, so an untrusted lane is a refusal and not a crash. */
export function isLane(value: unknown): value is Lane {
	return typeof value === "string" && LANES.includes(value as Lane);
}

/**
 * The one lane a card can sit in without a holder.
 *
 * A record's own invariant, so it is the floor's: the pool is the lane nobody holds, and a card in
 * it is the card no session owns.
 */
export const OWNERLESS_LANES: readonly Lane[] = ["backlog"];

/** Longest sentence saying what a parked card is waiting on: one line, so it fits a row. */
export const MAX_WAITING = 200;

/**
 * Why a card is parked: who set it aside, when, why, and — when the caller said so — until when.
 *
 * One record for the lane and the pool, because a park is one decision: an owned card waits on a
 * decision, and a card in the pool is set aside, and neither is work anybody can pick up. `why`
 * is what a reader acts on; `until` is a moment, computed by the write from the caller's `30d`,
 * never a spelling — a passed moment moves nothing and is only what the card's own line prints.
 * `person` is the one brake a session cannot lift: a person at the keyboard parked it.
 */
export interface Waiting {
	/** Why it is parked, in one line: the reason a reader acts on, and what the round prints. */
	why: string;
	/** The label of whoever parked it. */
	by: string;
	/** When it was parked, on the board's clock; kept when a repeat fixes the reason. */
	at: number;
	/** The moment it was bounded to, when the caller gave one; a passed moment moves nothing. */
	until?: number;
	/**
	 * Whether a person's own word is what parked it: the human brake (#1133).
	 *
	 * A label cannot say this — a person's actor is a name like any other — and the difference is the
	 * whole rule: the pen may lift a park it made or a session made, and never one a human did.
	 */
	person?: true;
	/** The escalation this park recorded, when it asked the person rather than the lead. */
	escalation?: EscalationMark;
}

/**
 * The lane a card's own facts put it in.
 *
 * One pure function, no table and no flags: the merge closes it, an owned card that is parked is
 * blocked, an owned card whose approval still speaks is executing, an owned card is being planned,
 * and nobody's card is in the pool. `speaks` is the sign's own rule, so an approval the card has
 * outgrown leaves it in `plan` by arithmetic rather than by a second comparison.
 */
export function laneOf(
	card: Pick<Card, "owner" | "waiting" | "landed" | "contract" | "planPath" | "planDigest" | "review">,
): Lane {
	if (card.landed !== undefined) return "done";
	if (card.owner !== undefined && card.waiting !== undefined) return "blocked";
	if (card.owner !== undefined && speaks(card, "approve") !== undefined) return "execute";
	if (card.owner !== undefined) return "plan";
	return "backlog";
}

/** Whether `lane` is the end of the line: nothing moves out of it. */
export function terminal(lane: Lane): boolean {
	return lane === "done";
}

/** Whether a card is pulled into `lane`, and so held to a WIP limit. */
export function pulled(lane: Lane): boolean {
	return lane === "plan" || lane === "execute";
}

/** Where a lane sits in {@link LANES}: the order a listing, a tray, and a rollup share. */
export function laneIndex(lane: Lane): number {
	return LANES.indexOf(lane);
}

/**
 * A park as stored: one line saying why, who and when, and the bound when one was given.
 *
 * A hand-edited file that lost any of the three is not a park: the reason is the whole point of the
 * record, and a card that reads as "parked for no reason" is worse than one that reads as work
 * nobody has picked up yet.
 */
export function isWaiting(value: unknown): value is Waiting {
	if (typeof value !== "object" || value === null) return false;
	const waiting = value as Record<string, unknown>;
	if (typeof waiting.why !== "string" || waiting.why === "" || waiting.why.length > MAX_WAITING) return false;
	if (typeof waiting.by !== "string" || waiting.by === "") return false;
	if (typeof waiting.at !== "number" || !Number.isInteger(waiting.at)) return false;
	if (waiting.until !== undefined && !Number.isInteger(waiting.until)) return false;
	if (waiting.person !== undefined && waiting.person !== true) return false;
	if (waiting.escalation !== undefined && !isEscalationMark(waiting.escalation)) return false;
	return true;
}

/**
 * The park a `park` records: one line saying why, the bound the door resolved, and who did it.
 *
 * The refusals name the tool's parameters (`why`, `until`) rather than the record's fields, because
 * this is the boundary the model's arguments pass. `until` is a width in milliseconds: the door reads
 * `30d` and this adds it to the write's own clock, so the record carries a moment rather than a
 * spelling. A repeat fixes the reason and keeps `at`: the card has been aside since it went aside.
 */
export function normalizeWaiting(
	rawWhy: unknown,
	rawUntil: unknown,
	parkedBy: string,
	byPerson: boolean,
	at: number,
	previous?: Waiting,
	escalation?: EscalationMark,
): { waiting: Waiting } | { error: string } {
	if (typeof rawWhy !== "string") return { error: "why is required: say what the card is parked on." };
	const why = sanitizeLine(rawWhy).trim();
	if (why === "") return { error: "why is required: say what the card is parked on." };
	if (why.length > MAX_WAITING) return { error: overLimit("why", why.length, MAX_WAITING) };
	if (rawUntil !== undefined && (typeof rawUntil !== "number" || !Number.isInteger(rawUntil) || rawUntil <= 0)) {
		return { error: "until must be a length of time in whole milliseconds." };
	}
	const waiting: Waiting = {
		why,
		by: parkedBy,
		at: previous?.at ?? at,
		...(rawUntil === undefined ? {} : { until: at + rawUntil }),
		...(byPerson ? { person: true as const } : {}),
		...(escalation === undefined ? {} : { escalation }),
	};
	return { waiting };
}
