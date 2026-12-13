/**
 * The fact a card's ring states: whether a live session is inside a turn with this card in hand.
 *
 * The mark itself is the kit's (`components/turn.ts`, `bf-spin` + `bf-spin--on`): it was this page's
 * sheet until the plan review needed the same ring for a parked round, and two pages drawing one
 * mark is what moved it (#1738). What stays here is the rule that decides the fact — three rules and
 * no fourth.
 *
 * An owner answers the join, asked through the floor's `recordOf` so an id outranks a label a later
 * session took (#925). The record's own lane decides whether the card is work in flight at all. And
 * a presentation beats the turn: a card waiting on a signature is a hand's to answer, so its
 * holder's turn says nothing about it — the rule #1274 gave the round, read here rather than
 * re-decided. Never "wrote recently": that is `laneDebt`'s stranded read, and it would turn a ring
 * for a session that crashed mid-run.
 */

import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { pulled } from "@gavin-hu/pi-bytefly/lib/record/board/lane.ts";
import { liveRequest } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { recordOf } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import type { ViewTeammate } from "../roster/tab.ts";

/**
 * Whether a live session is inside a turn with this card in hand.
 *
 * Three rules and no fourth. An owner answers the join, asked through the floor's `recordOf` so an id
 * outranks a label a later session took (#925). The record's own lane decides whether the card is work in
 * flight at all. And a presentation beats the turn: a card waiting on a signature is a hand's to answer, so
 * its holder's turn says nothing about it — the rule #1274 gave the round, read here rather than
 * re-decided. Never "wrote recently": that is `laneDebt`'s stranded read, and it would turn a ring for a
 * session that crashed mid-run.
 */
export function workingOf(card: Card, rows: readonly ViewTeammate[] | undefined): boolean {
	if (card.owner === undefined || rows === undefined) return false;
	if (!pulled(card.lane)) return false;
	if (liveRequest(card) !== undefined) return false;
	return recordOf(rows, card.owner)?.working === true;
}
