/**
 * The Team board client, served as the `/app.js` ES module.
 *
 * The page's own fragments are assembled in load order into one module entry that imports the
 * shared kit from `./kit/*.js`; their browser bodies live as real `.js` files under `browser/`,
 * loaded through `browser-source.ts`, and the fragments still share `window.bfBoard`, while the
 * outer wrapper is the browser module itself. The renderer's helpers are filled into its closure once,
 * and the dialog's four bodies are filled into its template by `dialogJs`.
 *
 * Load order is a dependency: `card` and `team` take helpers from `render`, and `live` starts
 * last, after every `board.*` handler it wires exists. The two periods cross the string boundary
 * as numbers so a suite can drive a short one.
 */

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/page-source.ts";
import { AGE_WORDS_JS, FORMAT_AGE_JS, PLURAL_JS } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { MATCH_RANK_JS } from "../board/card.ts";
import { HAND_WORDS_JS } from "../board/contract.ts";
import { LANES } from "../board/lane.ts";
import { PEN_HAND_JS, SPEAKS_JS } from "../board/sign.ts";
import { LABEL_KEY_JS, SAME_WHO_JS } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import { TAB_TITLE_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/atoms.ts";
import { dialogScript, keysDialogScript } from "@gavin-hu/pi-bytefly/lib/surface/page/dialog.ts";
import { tablistScript } from "@gavin-hu/pi-bytefly/lib/surface/page/tabs.ts";
import { THEME_TOGGLE_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/theme.ts";
import { skippedText } from "../card/skipped.ts";
import { REASON_FOR_JS } from "../card/reason.ts";
import { DECISION_LABEL_JS, DECISION_RANK_JS, DECISION_TONE_JS, REASON_TONE_JS } from "../card/tone.ts";
import { unreadableText } from "../inbox/mail.ts";
import { HELD_SENTENCE_JS } from "../roster/round-text.ts";
import { UNTOUCHED_MS } from "../board/round.ts";

import { activeJs } from "./active.ts";
import { BOARD_CARD_JS } from "./card.ts";
import { LANE_DEBT_JS } from "./debt.ts";
import { dialogJs } from "./dialog.ts";
import { cardsJs } from "./desk-cards.ts";
import { deskKeysJs } from "./desk-keys.ts";
import { readJs } from "./desk-read.ts";
import { deskJs } from "./desk.ts";
import { BOARD_EMPTY_JS } from "./empty.ts";
import { fleetJs } from "./fleet.ts";
import { BOARD_KEY_HINTS, BOARD_KEYS_JS } from "./keys.ts";
import { liveJs } from "./live.ts";

import { BOARD_QUICK_OPEN_JS } from "./quick-open.ts";
import { renderSource } from "./render.ts";
import { rosterJs } from "./roster.ts";
import { PICKER_MQ } from "./styles.ts";
import { teamJs } from "./team.ts";

/** The page's two clocks, in milliseconds. */
export interface BoardPeriods {
	/** How long a moved card wears its mark. */
	changeMs: number;
	/** How often the page redraws the ages and the freshness badge. */
	ageTickMs: number;
}

/** How long a moved card wears its mark, in milliseconds: one breath, not a state. */
export const CHANGE_MS = 1500;

/** How often the page redraws what time changes, in milliseconds: the ages and the freshness badge. */
export const AGE_TICK_MS = 1000;

/** The periods the shipped page runs on: news wears one breath, and the ages tick once a second. */
export const SHIPPED_PERIODS: BoardPeriods = { changeMs: CHANGE_MS, ageTickMs: AGE_TICK_MS };

const BOARD_CLIENT_IMPORTS = [
	'import { N } from "./kit/classes.js";',
	'import { pageBase } from "./kit/base.js";',
	'import { chipNode, drawKeyed, el, getJson, liveBind, liveStream, next, paintLive, paintLiveState, paintStatus, postJson, tabItemNode, typing } from "./kit/runtime.js";',
	'import { renderInline } from "./kit/inline.js";',
	'import { shape } from "./kit/shape.js";',
].join("\n");

/** Replace each token in declaration order, without interpreting `$` in a body. */
function fillSource(source: string, fills: ReadonlyArray<readonly [string, string]>): string {
	return fills.reduce((text, [token, value]) => text.replace(token, () => value), source);
}

const START = `(function () {
  "use strict";
  var board = window.bfBoard;
  if (!board) return;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { board.start(); });
  else board.start();
})();`;

/** The whole client module, as the page serves it. */
export function boardClientJs(periods: BoardPeriods = SHIPPED_PERIODS): string {
	const render = fillSource(
		renderSource({
			changeMs: String(periods.changeMs),
			untouchedMs: String(UNTOUCHED_MS),
			lanes: String(LANES.length),
			decisions: DECISION_RANK_JS,
			decisionTones: DECISION_TONE_JS,
			reasonTones: REASON_TONE_JS,
			keysWorks: JSON.stringify(BOARD_KEY_HINTS.works),
			keysMails: JSON.stringify(BOARD_KEY_HINTS.mails),
		}),
		[
			["__RUNTIME__", ""],
			["__PLURAL__", PLURAL_JS],
			["__SKIPPED__", pageSource(skippedText)],
			["__TAB_TITLE__", TAB_TITLE_JS],
			["__MATCH_RANK__", MATCH_RANK_JS],
			["__SPEAKS__", SPEAKS_JS],
			["__REASON__", REASON_FOR_JS],
			["__LANE_DEBT__", LANE_DEBT_JS],
			["__HELD__", HELD_SENTENCE_JS],
			["__AGE__", FORMAT_AGE_JS],
			["__AGE_WORDS__", AGE_WORDS_JS],
		],
	);
	return [
		BOARD_CLIENT_IMPORTS,
		render,
		rosterJs({ sameWord: SAME_WHO_JS, labelKey: LABEL_KEY_JS, unreadable: pageSource(unreadableText) }),
		fleetJs(),
		activeJs({
			decisionLabels: DECISION_LABEL_JS,
			sameWord: SAME_WHO_JS,
			labelKey: LABEL_KEY_JS,
			handWords: HAND_WORDS_JS,
			penHand: PEN_HAND_JS,
		}),
		teamJs(),
		BOARD_CARD_JS,
		BOARD_EMPTY_JS,
		BOARD_QUICK_OPEN_JS,
		dialogJs(),
		BOARD_KEYS_JS,
		tablistScript({ rootId: "board-view", globalName: "bfTabs" }),
		liveJs({ picker: String(PICKER_MQ), ageTick: String(periods.ageTickMs) }),
		THEME_TOGGLE_JS,
		dialogScript({ dialogId: "board-card-dialog", closeId: "card-dialog-close", globalName: "bfCard" }),
		dialogScript({
			dialogId: "board-filter-dialog",
			triggerId: "board-quick-open",
			pageOpens: true,
			globalName: "bfPalette",
		}),
		dialogScript({
			dialogId: "board-roster-sheet",
			closeId: "board-roster-close",
			triggerId: "board-presence",
			globalName: "bfRosterSheet",
		}),
		keysDialogScript("keys-open"),
		START,
	].join("\n\n");
}

/** The Mails desk module, imported only when the reader opens that tab. */
export function boardDeskJs(): string {
	return ['import { N } from "./kit/classes.js";', cardsJs(), deskJs(), readJs(), deskKeysJs()].join("\n\n");
}

/** The shipped client: the page `/board` serves, on {@link SHIPPED_PERIODS}. */
export const BOARD_CLIENT_JS = boardClientJs();

/** The shipped desk module. */
export const BOARD_DESK_JS = boardDeskJs();
