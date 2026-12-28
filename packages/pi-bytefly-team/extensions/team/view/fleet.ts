/**
 * The Agents column: one card per session, the lead pinned first.
 *
 * The card answers three questions in the order a lead asks them — *who*, *how are they*,
 * *what are they holding* — and answers each as a shape rather than a sentence: a monogram
 * and a name, a state pill whose word is always spelled out beside the dot, and one line per
 * mission with the lane as a bar.
 *
 * Two of the card's facts are the reason it exists rather than a bare list:
 *
 * - **A lead's card counts what waits for it.** The eye starts top-left while the queue is in
 *   the middle column, so the first card points at it: `1 needs you`.
 * - **A quiet session's pill carries its age.** "quiet" alone does not tell a lead whether to
 *   reclaim the card a session dropped; the heartbeat age does — and a working session's does the
 *   same for its turn, so a long think reads differently from a stuck one.
 *
 * A label the bus has no record of, holding nothing, is history — not a row, and not a fold: the
 * column is about who is here, so the row that stated those labels once each is gone with them.
 */

import { browserSource } from "./browser-source.ts";

export function fleetJs(): string {
	return fleetTemplate;
}

const fleetTemplate = browserSource("fleet.js");
