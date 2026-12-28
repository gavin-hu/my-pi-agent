/**
 * The two hosts a frame fills on the works: the band at the top, and the roster sheet's column.
 *
 * Until #1689 these were three columns of one grid inside one tab — the members, the asks and the mail —
 * and the tab filtered them. Two tabs ended that: the asks are the band, the members are a sheet behind the
 * chrome's presence line, and the mail is the desk, which draws itself (`desk.ts`). So this module owns the
 * two hosts and the frame hands the desk its own turn.
 *
 * **A frame must not take the reader's place.** Every host is a fixed element whose contents are rebuilt
 * only when the facts it prints have moved — a signature per column — so a peer's heartbeat, a fold the
 * reader opened, the scroll offset, and whatever has focus survive a repaint. That is why each host is
 * emptied of its own children once and never again, and why the folds live in `board.collapsed` rather than
 * in the DOM.
 *
 * Same rule as the rest of the client: every value arrives as `textContent`.
 */

import { browserSource } from "./browser-source.ts";

export function teamJs(): string {
	return teamTemplate;
}

const teamTemplate = browserSource("team.js");
