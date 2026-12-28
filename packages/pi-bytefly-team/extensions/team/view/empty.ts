/**
 * The board's two empty states: no cards at all, and a filter that matches none.
 *
 * Both reuse the one block the document already carries (`#board-no-cards`), because the
 * difference between them is a sentence and one button, not a second layout. They live in
 * their own fragment so the renderer stays the painter of cards and lanes: an empty board is
 * a statement about the whole board, and it is the one part of the page that says a thing
 * instead of drawing one.
 *
 * Same rule as the rest of the client: every value arrives as `textContent`, and the query
 * the reader typed is one of them.
 */

import { browserSource } from "./browser-source.ts";

export const BOARD_EMPTY_JS = browserSource("empty.js");
