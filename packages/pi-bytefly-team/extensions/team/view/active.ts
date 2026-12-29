/**
 * The Active work column: the seat's own queue, over the four lanes that hold open cards.
 *
 * Agents say *who*, Activity says *what arrived*; neither says what is waiting on the seat and
 * what is moving. So the middle column is the board's working half: the moves only the seat can
 * finish — sign a contract nobody has read, send a notice that never landed, free a card whose
 * owner is gone, chase one nobody has written to — above the `blocked`, `execute`, `plan` and
 * `backlog` swimlanes. `done` stays on the Board tab.
 *
 * Membership is a capability rule, not a grouping: a row is here because nobody else can finish
 * that move. A card that owes somebody else's work is the lanes' business — a missing contract is
 * on the plan card's own reason line, `waits on #X` on the backlog card's, "nobody holds it" on
 * the lane's count — so the queue never restates another person's obligation, and a tally of 14
 * asks can no longer sit over a board where the seat owes nothing. The four kinds that remain, in
 * `DECISION_KINDS`' rank order, are `gone`, `untold`, `approval` and `untouched`; the bands they
 * used to be filed under are gone with `DECISION_BAND`.
 *
 * Every ask is two lines: the id and the title it changes, then the facts it is read for — the
 * pill it wears, the kind, the sentence the queue exists for (printed rather than hovered, and
 * carried by `aria-describedby` for a reader who never hovers), who holds it with their state's
 * dot, and one age. The list shows five rows and counts the rest behind one fold.
 *
 * A mission card under the queue is the board's own card, unchanged: a lane bar, a reference,
 * one line of title, and who holds it with their state's dot.
 *
 * The reasons themselves are not decided here: `board.reasonFor` is the one rule the page,
 * the card face and the terminal share, so a blocked card is described one way everywhere.
 */

import { fillSource } from "@gavin-hu/pi-bytefly/lib/base/page-source.ts";
import { browserSource } from "./browser-source.ts";

export function activeJs(rules: {
	decisionLabels: string;
	sameWord: string;
	labelKey: string;
	handWords: string;
	penHand: string;
}): string {
	return fillSource(activeTemplate, [
		["__DECISION_LABEL__", rules.decisionLabels],
		["__SAME_LABEL__", rules.sameWord],
		["__LABEL_KEY__", rules.labelKey],
		["__HAND_WORDS__", rules.handWords],
		["__PEN_HAND__", rules.penHand],
	]);
}

const activeTemplate = browserSource("active.js");
