/**
 * The client bundle: the modules that paint, round up, open a card, bind keys, and
 * follow the frame stream, plus the kit's own theme toggle and the two dialog scripts,
 * and the one entry point that starts them.
 *
 * Served as one string, because a page that opens six requests before it can paint
 * is a page that looks broken for a moment. Nothing here is typed — no compiler sees
 * a template string — so the split is by job and the class-contract test reads the
 * result: `render.ts` paints a whole frame, `card.ts` draws one card's face, `team.ts`
 * draws the round, `dialog.ts` opens one card, `keys.ts` binds, and `live.ts` owns the
 * tabs and the stream. The frame's own source is four chunks — `vocabulary`, `chrome`, `lanes`,
 * `frame` — which `render.ts` joins inside its one IIFE; the fragment is still one fragment,
 * because the runtime has to stay in that IIFE's scope and a body may not splice into a body.
 *
 * Load order is a dependency: `card` and `team` take helpers from `render`, and `live`
 * starts last, after every `board.*` handler it wires exists.
 */

import {
	AGE_WORDS_JS,
	FORMAT_AGE_JS,
	PLURAL_JS,
	pageSource,
	SHORTEN_PATH_JS,
} from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { MATCH_RANK_JS } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { HAND_WORDS_JS } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { LANES } from "@gavin-hu/pi-bytefly/lib/record/board/lane.ts";
import { UNTOUCHED_MS } from "@gavin-hu/pi-bytefly/lib/record/board/round.ts";
import { PEN_HAND_JS, SPEAKS_JS } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { INLINE_MARKDOWN_JS } from "@gavin-hu/pi-bytefly/lib/base/markdown/inline.ts";
import { unreadableText } from "@gavin-hu/pi-bytefly/lib/record/session/mail.ts";
import { LABEL_KEY_JS, SAME_WHO_JS } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import { TAB_TITLE_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/atoms.ts";
import { bundle, type Fragment } from "@gavin-hu/pi-bytefly/lib/surface/page/bundle.ts";
import { CLIENT_BASE_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/client/base.ts";
import { CLIENT_RUNTIME_JS, RUNTIME_PROVIDES } from "@gavin-hu/pi-bytefly/lib/surface/page/client-script.ts";
import { dialogScript, keysDialogScript, tablistScript } from "@gavin-hu/pi-bytefly/lib/surface/page/keys.ts";
import { MARKDOWN_VIEW_JS, NOTE_POLICY_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/markdown-view.ts";
import { namesScript } from "@gavin-hu/pi-bytefly/lib/surface/page/names.ts";
import { THEME_TOGGLE_JS } from "@gavin-hu/pi-bytefly/lib/surface/page/theme.ts";
import { MARKDOWN_WALK_SHAPE } from "@gavin-hu/pi-bytefly/lib/surface/web/markdown.ts";
import { REASON_FOR_JS } from "../card/reason.ts";
import { LANE_DEBT_JS } from "./debt.ts";
import { HELD_SENTENCE_JS, RAN_CLAUSE_JS } from "@gavin-hu/pi-bytefly/lib/record/team/round-text.ts";
import { skippedText } from "../card/skipped.ts";
import { DECISION_LABEL_JS, DECISION_RANK_JS, DECISION_TONE_JS, REASON_TONE_JS } from "../card/tone.ts";
import { activeJs } from "./active.ts";
import { BOARD_CARD_JS } from "./card.ts";
import { dialogFragment } from "./dialog.ts";
import { BOARD_EMPTY_JS } from "./empty.ts";
import { deskJs } from "./desk.ts";
import { cardsJs } from "./desk-cards.ts";
import { readJs } from "./desk-read.ts";
import { deskKeysJs } from "./desk-keys.ts";
import { whoJs } from "./desk-who.ts";
import { fleetJs } from "./fleet.ts";
import { BOARD_KEYS_JS } from "./keys.ts";
import { liveJs } from "./live.ts";
import { BOARD_CLASS } from "./names.ts";
import { BOARD_QUICK_OPEN_JS } from "./quick-open.ts";
import { renderSource } from "./render.ts";
import { rosterJs } from "./roster.ts";
import { PICKER_MQ } from "./styles.ts";
import { teamJs } from "./team.ts";

/**
 * The page's two clocks, in milliseconds.
 *
 * They cross the string boundary as numbers rather than literals so a case can drive a short one:
 * a suite that asserts a mark leaving, or an age moving, would otherwise wait the product's own
 * period out for every assertion. {@link SHIPPED_PERIODS} is what the page ships with, and
 * {@link BOARD_CLIENT_JS} is that page — a bundle built from any other pair is a fixture's.
 */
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

/**
 * The whole client as fragments, for `bundle()`: paint, round, the card dialog, keys, wiring,
 * start.
 *
 * Eight rules cross the boundary as source — the count's wording, the tab title's
 * shape, what a `query` matches, why a card sits where it does, what a blocked card waits on,
 * how an age reads, which owners a round may state once, how that one line reads, and what a
 * session is holding: the browser has no import graph, and a second copy of any of them is
 * exactly what this bundle is not allowed to hold. The renderer's holes and the dialog's take them, and the
 * kit's runtime and inline renderer are spliced *inside* those two closures, which is what
 * `into` declares: those names belong to one fragment's scope, not to the page.
 */
export function boardFragments(periods: BoardPeriods = SHIPPED_PERIODS): Fragment[] {
	// The renderer's holes, each declaring the names its body binds: the renderer's needs are
	// exactly these, so a body dropped from the list fails in `bun` rather than on first paint.
	const renderBodies: Fragment[] = [
		{
			name: "runtime",
			provides: RUNTIME_PROVIDES,
			source: CLIENT_RUNTIME_JS,
			into: { host: "render", at: "__RUNTIME__" },
		},
		{ name: "plural", provides: ["plural"], source: PLURAL_JS, into: { host: "render", at: "__PLURAL__" } },
		{
			name: "skipped",
			provides: ["skippedText"],
			source: pageSource(skippedText),
			into: { host: "render", at: "__SKIPPED__" },
		},
		{ name: "tabTitle", provides: ["tabTitle"], source: TAB_TITLE_JS, into: { host: "render", at: "__TAB_TITLE__" } },
		{ name: "rank", provides: ["matchRank"], source: MATCH_RANK_JS, into: { host: "render", at: "__MATCH_RANK__" } },
		{
			name: "speaks",
			provides: ["evidenceLine", "promiseDigest", "promiseEvidence", "speaks"],
			source: SPEAKS_JS,
			into: { host: "render", at: "__SPEAKS__" },
		},
		{ name: "reason", provides: ["reasonFor"], source: REASON_FOR_JS, into: { host: "render", at: "__REASON__" } },
		{ name: "laneDebt", provides: ["laneDebt"], source: LANE_DEBT_JS, into: { host: "render", at: "__LANE_DEBT__" } },
		{ name: "held", provides: ["heldSentence"], source: HELD_SENTENCE_JS, into: { host: "render", at: "__HELD__" } },
		{ name: "age", provides: ["formatAge"], source: FORMAT_AGE_JS, into: { host: "render", at: "__AGE__" } },
		{ name: "ageWords", provides: ["ageWords"], source: AGE_WORDS_JS, into: { host: "render", at: "__AGE_WORDS__" } },
	];
	return [
		{ name: "base", provides: ["pageBase"], source: CLIENT_BASE_JS },
		{ name: "classes", provides: ["N"], source: namesScript(BOARD_CLASS) },
		{
			name: "render",
			provides: [],
			needs: renderBodies.flatMap((body) => body.provides),
			source: renderSource({
				changeMs: String(periods.changeMs),
				untouchedMs: String(UNTOUCHED_MS),
				lanes: String(LANES.length),
				decisions: DECISION_RANK_JS,
				decisionTones: DECISION_TONE_JS,
				reasonTones: REASON_TONE_JS,
			}),
		},
		...renderBodies,
		{
			name: "roster",
			provides: [],
			source: rosterJs({ sameWord: SAME_WHO_JS, labelKey: LABEL_KEY_JS, unreadable: pageSource(unreadableText) }),
		},
		{ name: "fleet", provides: [], needs: ["N"], source: fleetJs() },
		{
			name: "active",
			provides: [],
			needs: ["N"],
			source: activeJs({
				decisionLabels: DECISION_LABEL_JS,
				sameWord: SAME_WHO_JS,
				labelKey: LABEL_KEY_JS,
				handWords: HAND_WORDS_JS,
				penHand: PEN_HAND_JS,
			}),
		},
		{ name: "deskWho", provides: [], needs: ["N"], source: whoJs() },
		{ name: "deskCards", provides: [], needs: ["N"], source: cardsJs() },
		{ name: "desk", provides: [], needs: ["N"], source: deskJs() },
		{ name: "deskRead", provides: [], needs: ["N"], source: readJs() },
		{ name: "deskKeys", provides: [], needs: [], source: deskKeysJs() },
		{ name: "team", provides: [], needs: ["N"], source: teamJs() },
		{ name: "card", provides: [], needs: ["N"], source: BOARD_CARD_JS },
		{ name: "empty", provides: [], source: BOARD_EMPTY_JS },
		{ name: "quickOpen", provides: [], source: BOARD_QUICK_OPEN_JS },
		dialogFragment(),
		{
			name: "inlineMarkdown",
			provides: ["renderInline"],
			source: INLINE_MARKDOWN_JS,
			into: { host: "dialog", at: "__INLINE_MARKDOWN__" },
		},
		// A note reads as the document it was typed as, drawn by the same walk the review's page
		// imports: one body of source, so a fence in a note and a fence in a plan cannot drift. The
		// vocabulary it writes is the kit's table, handed over as a value because a page's bundle is
		// fragments and a fragment cannot import a TypeScript module.
		{
			name: "markdownShape",
			provides: ["shape"],
			source: `var shape = ${JSON.stringify(MARKDOWN_WALK_SHAPE)};`,
			into: { host: "dialog", at: "__MARKDOWN_SHAPE__" },
		},
		{
			name: "markdownView",
			provides: ["renderProse"],
			needs: ["renderInline", "shape"],
			source: MARKDOWN_VIEW_JS,
			into: { host: "dialog", at: "__MARKDOWN_VIEW__" },
		},
		{
			name: "notePolicy",
			provides: ["notePolicy"],
			source: NOTE_POLICY_JS,
			into: { host: "dialog", at: "__NOTE_POLICY__" },
		},
		{
			name: "shortenPath",
			provides: ["shortenPath"],
			source: SHORTEN_PATH_JS,
			into: { host: "dialog", at: "__SHORTEN_PATH__" },
		},
		{
			name: "ranClause",
			provides: ["ranClause"],
			source: RAN_CLAUSE_JS,
			into: { host: "dialog", at: "__RAN_CLAUSE__" },
		},
		{ name: "keys", provides: [], source: BOARD_KEYS_JS },
		{
			// The tablist's own state: the kit toggles the panel and the tab stop, and this page hears
			// one `bf:tab` for what a view means — its address and the document's data-view.
			name: "tabs",
			provides: [],
			source: tablistScript({ rootId: "board-view", globalName: "bfTabs" }),
		},
		{
			name: "live",
			provides: [],
			needs: ["N", "pageBase"],
			source: liveJs({ picker: String(PICKER_MQ), ageTick: String(periods.ageTickMs) }),
		},
		{ name: "theme", provides: [], source: THEME_TOGGLE_JS },
		{
			name: "cardDialog",
			provides: [],
			source: dialogScript({ dialogId: "board-card-dialog", closeId: "card-dialog-close", globalName: "bfCard" }),
		},
		{
			// The palette's trigger opens it from the page's own handler — it sets the query, focuses the
			// field and paints the list — so the script reports the sheet's state and takes no click.
			name: "filterDialog",
			provides: [],
			source: dialogScript({
				dialogId: "board-filter-dialog",
				triggerId: "board-quick-open",
				pageOpens: true,
				globalName: "bfPalette",
			}),
		},
		{
			// The roster sheet: the members' column, kept as a sheet behind the chrome's presence line.
			name: "rosterSheet",
			provides: [],
			source: dialogScript({
				dialogId: "board-roster-sheet",
				closeId: "board-roster-close",
				triggerId: "board-presence",
				globalName: "bfRosterSheet",
			}),
		},
		{ name: "keysDialog", provides: [], source: keysDialogScript("keys-open") },
		{
			name: "start",
			provides: [],
			source: `(function () {
  "use strict";
  var board = window.bfBoard;
  if (!board) return;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { board.start(); });
  else board.start();
})();`,
		},
	];
}

/** The whole client, as the page serves it: `bundle()` orders the fragments and fills every hole. */
export function boardClientJs(periods: BoardPeriods = SHIPPED_PERIODS): string {
	return bundle(boardFragments(periods));
}

/** The shipped client: the page `/board` serves, on {@link SHIPPED_PERIODS}. */
export const BOARD_CLIENT_JS = boardClientJs();
