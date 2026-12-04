/**
 * The `/sessions` Unheld section: the mail no record holds.
 *
 * A person's own inbox is what `session read` marks told, and a gone record is a row of its own under
 * `Here` — the record is still a session, drawn with its word, and `x` ends it where it sits. What is
 * left is the one kind no row owns: mail whose recipient's record was pruned, so nothing can read it
 * again and only a person or the clock can end it.
 *
 * One selection, because the section draws it and one key ends one of its rows: a batch that chose its
 * own rows could end a message the list never drew.
 */

import type { BusMessage, SessionStatus } from "../types.ts";

/**
 * The mail nothing holds, oldest first — the one that has waited longest is the one a reader meets
 * first, which is the order the clock will take them in.
 *
 * The id breaks a tie, because two messages written in one millisecond must not swap places between
 * two frames: the list is re-derived on every poll, and an order that moved would move the cursor.
 */
export function unheldMessages(status: SessionStatus | undefined): BusMessage[] {
	const entries = (status?.unaccounted?.messages ?? []).slice();
	return entries.sort((a, b) => a.at - b.at || a.message.id.localeCompare(b.message.id)).map((entry) => entry.message);
}
