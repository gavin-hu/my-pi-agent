/**
 * The desk's keyboard: one column of threads to walk, and two columns to cross.
 *
 * Two columns made the old rule simpler than it was: j and k walk the threads, and the pane follows the
 * selection, so a step never has to ask which column the reader is in — the desk has one list. h and l
 * still move between the two columns, and each column is entered at its own tab stop, so a keyboard
 * reader crosses the desk without tabbing through every row in between. Escape is the way back to the row
 * a reader came from, and it lives with the desk's own state (`desk.ts`), not with the keys.
 *
 * The desk's state is published by `desk.ts` (`showThread`, `deskShown`, `deskThread`); this module
 * decides only which key moves what.
 */

/** The desk's keyboard client, spliced into the page's bundle beside the desk's. */
import { browserSource } from "./browser-source.ts";

export function deskKeysJs(): string {
	return deskKeysTemplate;
}

const deskKeysTemplate = browserSource("desk-keys.js");
