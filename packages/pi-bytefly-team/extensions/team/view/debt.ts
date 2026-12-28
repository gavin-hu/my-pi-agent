/**
 * What is wrong with a lane, as the three facts a foot prints.
 *
 * The lane head counts what is here; this says what is wrong with it, which is the one thing a
 * column of cards cannot answer for itself. Three facts and no fourth: the pen a lane owes is the
 * head's own (`unsigned`), so nothing is printed twice.
 *
 * Two rules make it a judgement rather than a tally:
 *
 * - **Only claimed work in flight** — `plan` and `execute`. A backlog of twenty untouched cards is
 *   what a backlog is, and a parked card's reason is its own sentence, so neither is a fault a foot
 *   may raise. `unclaimed` therefore names an anomaly the record forbids (a claimed lane with no
 *   owner) rather than the pool.
 * - **No age the record did not record.** `oldest` is the *earliest* lane entry among the cards that
 *   carry one — the view's own field, filled from `laneSince` — and `undefined` when a lane's cards
 *   all predate the transition log. Earliest, because the age the foot prints is how long the
 *   longest-sitting card has been here, so the moment has to be the smallest one; the same sense as
 *   `extensions/team/roster/tab.ts`'s "the oldest one's age". `updatedAt` is a different fact and would be
 *   wrong exactly when a card is being worked on (`extensions/team/board/card.ts:275-282` says so in the
 *   same words).
 *
 * Pure, clockless and argument-fed: `now` and `untouchedMs` come in, so the transcript can ask it
 * its own clock's question and the body carries no import to drift from.
 */

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/page-source.ts";

/** A card, as this rule reads it: the lane, the owner, and the two moments. */
export interface DebtCard {
	/** The lane the card sits in, by the record's own name. */
	lane: string;
	/** Who holds it; absent is the pool, and in `plan` or `execute` it is an anomaly. */
	owner?: unknown;
	/** The last write, which is what "stranded" counts from. */
	updatedAt: number;
	/** When it entered its lane, from the transition log; absent when the log is silent. */
	since?: number;
}

/** One lane's debt: the counts a foot prints, and the moment it may print as an age. */
export interface LaneDebt {
	/** Claimed cards with no write for `untouchedMs`. */
	stranded: number;
	/** Cards in a claimed lane that nobody holds — an anomaly, not the pool. */
	unclaimed: number;
	/** The earliest lane entry among the cards that record one, as that moment; absent when none does. */
	oldest?: number;
}

/** One lane's debt, from its cards, the two numbers the caller owns, and the in-flight lane keys. */
export function laneDebt(
	cards: readonly DebtCard[],
	now: number,
	untouchedMs: number,
	inFlight: readonly string[],
): LaneDebt {
	let stranded = 0;
	let unclaimed = 0;
	let oldest: number | undefined;
	for (const card of cards) {
		// The in-flight lanes arrive as a fact from the snapshot: this body is spliced into the
		// browser, so it names no module constant and keeps no second lane table.
		if (!inFlight.includes(card.lane)) continue;
		if (card.owner === undefined) {
			unclaimed++;
		} else if (now - card.updatedAt >= untouchedMs) {
			stranded++;
		}
		if (card.since === undefined) continue;
		if (oldest === undefined || card.since < oldest) oldest = card.since;
	}
	return { stranded, unclaimed, ...(oldest === undefined ? {} : { oldest }) };
}

/** The same body, as the browser receives it: one rule for the page and any later reader. */
export const LANE_DEBT_JS = pageSource(laneDebt);
