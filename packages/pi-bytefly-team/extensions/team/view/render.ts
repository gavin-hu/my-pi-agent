/**
 * The client's renderer, assembled: snapshot in, DOM out — the toolbar, the lanes, the cards, and
 * the card dialog's contents.
 *
 * The script is four chunks beside this file, joined here inside one IIFE and in load order:
 * [`vocabulary.ts`](./vocabulary.ts) is the head and the shared vocabulary, [`chrome.ts`](./chrome.ts) the
 * toolbar, the footer and the ages, [`lanes.ts`](./lanes.ts) the columns, the narrow rail and the
 * fold, and [`frame.ts`](./frame.ts) `board.render` with the publications that hand those helpers to
 * the other fragments. One template behind one fragment — `client.ts` still declares a single
 * `render` host — because the bundle refuses a body spliced into a body, and the runtime has to
 * stay in this IIFE's scope rather than become page globals. What this module owns is the skeleton,
 * the order, and the five values it fills.
 *
 * The rule the whole script holds to, in whichever chunk it lives: this code runs in the browser,
 * where no type checker sees it, so **every value from the snapshot is set as `textContent`** —
 * never as `innerHTML`, never into a template string. A card title is model-written and a note can
 * be anything a person typed, so the only safe renderer is one that never parses them.
 *
 * A frame replaces what changed and leaves the rest alone: a lane is rebuilt only
 * when what its cards draw has moved — a revision of their own, or a blocker or a
 * dependent the rest of the board decides — so the filter input, a collapsed lane, the
 * scroll offset, and an open dialog all survive a peer's write.
 *
 * The client modules share one namespace, `window.bfBoard`: this template paints the whole
 * frame, `card.ts` draws one card's face, `team.ts` draws the round, `dialog.ts` fills and
 * opens a card, `keys.ts` binds, and `live.ts` owns the frame stream and the wiring. The
 * browser runtime (`el`, `typing`, …) is spliced into `vocabulary.ts`'s head, because a page's one
 * global body is the runtime every fragment reads through `board.`; the note renderer a dialog
 * reads with is spliced into that fragment instead, so nothing reaches `window` that this page
 * does not place on `board.`.
 *
 * `plural`, `tabTitle`, `matchRank`, `reasonFor`, `el`, `typing`, and `paintStatus` are
 * not written here. Their one bodies live in `lib/` beside the rules they express, and the
 * assembler hands the source in — a second copy in the bundle is a second wording for
 * `1 card`, a second shape for the tab, a filter that finds a different card than the tool
 * does, a second reason for the same lane, or an element builder and a typing test that
 * drift from the review page's.
 */

import { fillSource } from "@gavin-hu/pi-bytefly/lib/base/page-source.ts";
import { VOCABULARY_JS } from "./vocabulary.ts";
import { CHROME_JS } from "./chrome.ts";
import { LANES_JS } from "./lanes.ts";
import { FRAME_JS } from "./frame.ts";

/**
 * The renderer's source, with its seven values filled in: the change period, the lane count, the
 * queue's order, the two colour tables, and the footer's two key hints.
 *
 * Its body holes are left standing for `board/client.ts` to splice, because a body is decided
 * with the assembler that holds every fragment — this module owns the skeleton, the order and the
 * template, and the chunks own the code that goes in it.
 */
export function renderSource(values: {
	changeMs: string;
	untouchedMs: string;
	lanes: string;
	decisions: string;
	decisionTones: string;
	reasonTones: string;
	keysWorks: string;
	keysMails: string;
}): string {
	return fillSource(renderTemplate, [
		["__CHANGE_MS__", values.changeMs],
		["__UNTOUCHED_MS__", values.untouchedMs],
		["__LANE_COUNT__", values.lanes],
		["__DECISION_RANK__", values.decisions],
		["__DECISION_TONES__", values.decisionTones],
		["__REASON_TONES__", values.reasonTones],
		["__KEYS_WORKS__", values.keysWorks],
		["__KEYS_MAILS__", values.keysMails],
	]);
}

/** The one template: the skeleton, then the four chunks in load order, with the body holes standing. */
const renderTemplate = String.raw`(function () {
${VOCABULARY_JS}

${CHROME_JS}

${LANES_JS}

${FRAME_JS}
})();`;
