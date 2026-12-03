/**
 * The `/sessions` Store tab: every thing on the bus that no live session owns.
 *
 * The bus's four parts each have one owner that ends them — a record its `/team leave`, its mail its
 * reader or the TTL, a claim its release or the prune, a machine nothing — and two of those owners
 * are the clock, which is a wait rather than a door. This is the tab where a person sees what the
 * clock is still holding: a record whose process is gone, and mail whose record is gone with it.
 *
 * Both are rows the board already draws and one key already ends — `x` removes a dead record and
 * discards unheld mail — so the tab is a selection, not a new vocabulary: records first (they are
 * what makes mail unheld), oldest first inside each kind, so the thing that has waited longest is
 * the one a reader meets first.
 *
 * A claim a dead owner left is deliberately not here: the prune takes it on the next action, and the
 * one release the board offers is a session's own. A row that could only answer "not yours" would be
 * the dead key this board exists not to have.
 */

import { sessionRows, type SessionRow } from "../rows.ts";
import type { BoardRow } from "./verbs.ts";
import type { BusMessage, SessionStatus } from "../types.ts";

/** The oldest first: the one that has waited longest is the one a reader meets first. */
function byAge<T>(of: (item: T) => number, tie: (item: T) => string) {
	return (a: T, b: T): number => of(a) - of(b) || tie(a).localeCompare(tie(b));
}

/**
 * What the tab holds: the two lists both the rows and the key that ends them read.
 *
 * One selection, because a batch that chose its own rows could end a message the tab never drew, or
 * leave one it did. The order is the drawn order, and the counts its summary prints are these
 * lengths, so the three cannot disagree.
 */
export interface StoreItems {
	/** The records nothing owns: a process that is gone, oldest first. */
	records: SessionRow[];
	/** The mail no record holds, oldest first. */
	messages: BusMessage[];
}

/** Every thing on this tab, in the order it is drawn: the dead records, then the mail they left. */
export function storeItems(status: SessionStatus | undefined): StoreItems {
	if (!status) return { records: [], messages: [] };
	const records = sessionRows(status)
		.filter((row) => row.session.state === "gone")
		.sort(
			byAge(
				(row: SessionRow) => row.session.lastSeen,
				(row) => row.session.label,
			),
		);
	const messages = (status.unaccounted?.messages ?? [])
		.slice()
		.sort(
			byAge(
				(entry) => entry.at,
				(entry) => entry.message.id,
			),
		)
		.map((entry) => entry.message);
	return { records, messages };
}

/** Every row the Store tab draws: the dead records, then the mail their loss left unheld. */
export function storeRows(status: SessionStatus | undefined): BoardRow[] {
	const items = storeItems(status);
	return [
		...items.records.map((row): BoardRow => ({ kind: "session", row })),
		...items.messages.map((message): BoardRow => ({ kind: "message", message, held: false })),
	];
}

/** What the tab holds, as the two counts its summary prints. */
export function storeCounts(status: SessionStatus | undefined): { records: number; messages: number } {
	const items = storeItems(status);
	return { records: items.records.length, messages: items.messages.length };
}
