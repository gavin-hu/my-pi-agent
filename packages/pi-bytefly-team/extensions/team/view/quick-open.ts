/**
 * The quick open: the board's filter, opened as a palette over the cards a frame already carries.
 *
 * It is the filter, not a second one. Typing writes board.query, and the lanes behind the
 * palette narrow through the same spliced `matchRank` that `board read`'s `query` answers with, so
 * the list and the board cannot come to find two different sets. What the palette adds is what a
 * filter box could not: an order (the rank), a way to walk it (↑/↓), and a card to open (Enter).
 *
 * The shell is the kit's dialog and `dialogScript` owns it — modal in the markup, Tab trapped,
 * closed by Esc, the backdrop or a click away, focus returned to the bar's trigger. The board's own
 * half is here: the ranked rows, what an arrow moves, and what Enter does.
 *
 * Two rules the page depends on:
 *
 * - Closing the palette keeps the query. The board behind is already narrowed and the trigger says
 *   so, which is why a close is not an undo; Esc again on the page clears it, as it always has.
 * - Enter opens a card the narrow layout may not be showing. `reveal` makes it drawn before the
 *   dialog opens, because the dialog counts its position over the cards on screen and a card in a
 *   hidden lane or a folded one would otherwise announce "card 0 of N".
 *
 * Every value a frame carries is written as text (never parsed): a title is model-written, and the
 * one node built from it here is a a mark node around the letters the reader typed.
 */

import { browserSource } from "./browser-source.ts";

export const BOARD_QUICK_OPEN_JS = browserSource("quick-open.js");
