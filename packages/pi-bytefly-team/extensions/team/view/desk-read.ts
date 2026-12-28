/**
 * The thread pane: the desk's right column, one message a row.
 *
 * The column is the thread the list is on, whole: a head that names the column and the card it is
 * about, then every message in the order they arrived — byline, what it still owes, the text, and,
 * under the text, the message's own register: the files it named, who else it reached, and the command
 * that answers it. The commands a reader can type close the thread.
 *
 * Three rules this module keeps:
 *
 * - **A message's facts are its own.** Two messages of one thread name different files and answer
 *   different asks, so nothing of that register is hoisted into a column of the thread's: it sits under
 *   the message it belongs to, one fact a line, and a path is never counted into a `+N` — the room is
 *   there, and a hidden fact is a fact the pane did not print.
 * - **The pane names the column, not the card.** The card's title is on the list's row, once; a head
 *   that repeated it would say the same sentence twice on one screen. The head carries the ref, which
 *   is three characters and ties the two columns together.
 * - **The width is given to the text.** The message takes the pane, and the pane is always the wider
 *   column, so nothing here caps a line — the person ruled that, and it is stated where it is decided.
 *
 * Same rule as the rest of the client: every value arrives as `textContent`.
 */

/** The thread pane's client, spliced into the page's bundle beside the desk's. */
import { browserSource } from "./browser-source.ts";

export function readJs(): string {
	return readTemplate;
}

const readTemplate = browserSource("desk-read.js");
