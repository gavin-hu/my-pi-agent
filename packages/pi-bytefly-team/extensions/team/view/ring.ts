/**
 * The ring a card's holder wears while it is inside a turn: the fact, and the sheet that draws it.
 *
 * Both halves are here because they are one promise — a mark and the answer it stands for — and the page's
 * stylesheet interpolates {@link RING_CSS} whole. The ink is the page's success green, stroked rather than
 * filled: an 8px fill is the roster's presence dot, and a dot says "here", not "working".
 */

import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { pulled } from "@gavin-hu/pi-bytefly/lib/record/board/lane.ts";
import { liveRequest } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { recordOf } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import { reducedMotion } from "@gavin-hu/pi-bytefly/lib/surface/web/media.ts";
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

export const RING_CSS = `
/* The box is reserved in both states, so a turn starting never moves the name beside it. */
.board-row__spin{flex:0 0 auto;align-self:center;inline-size:8px;block-size:8px;border-radius:50%;border:1.5px solid transparent;border-top-color:var(--success);visibility:hidden}
.board-row[data-working] .board-row__spin{visibility:visible;animation:turn-rotate 1.1s linear infinite}
@keyframes turn-rotate{to{transform:rotate(360deg)}}
/* A reader who asked for no motion still gets the fact: the arc closes into a ring, which states a turn
   without moving and cannot be read as the roster's filled dot at the same size. */
${reducedMotion(".board-row[data-working] .board-row__spin{animation:none;border-color:var(--success)}")}
/* A frame is a snapshot, so a turn's motion says nothing on paper: the ring goes with it. */
@media print{.board-row__spin{display:none}}
`;
