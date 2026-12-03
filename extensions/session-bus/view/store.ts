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
import type { SessionStatus } from "../types.ts";

/** The oldest first: the one that has waited longest is the one a reader meets first. */
function byAge<T>(of: (item: T) => number, tie: (item: T) => string) {
	return (a: T, b: T): number => of(a) - of(b) || tie(a).localeCompare(tie(b));
}

/** Every row the Store tab draws: the dead records, then the mail their loss left unheld. */
export function storeRows(status: SessionStatus | undefined): BoardRow[] {
	if (!status) return [];
	const records = sessionRows(status)
		.filter((row) => row.session.state === "gone")
		.sort(
			byAge(
				(row: SessionRow) => row.session.lastSeen,
				(row) => row.session.label,
			),
		);
	const mail = (status.unaccounted?.messages ?? []).slice().sort(
		byAge(
			(entry) => entry.at,
			(entry) => entry.message.id,
		),
	);
	return [
		...records.map((row): BoardRow => ({ kind: "session", row })),
		...mail.map((entry): BoardRow => ({ kind: "message", message: entry.message, held: false })),
	];
}

/** What the tab holds, as the two counts its summary prints. */
export function storeCounts(status: SessionStatus | undefined): { records: number; messages: number } {
	if (status === undefined) return { records: 0, messages: 0 };
	return {
		records: status.sessions.filter((session) => session.state === "gone").length,
		messages: status.unaccounted?.messages.length ?? 0,
	};
}
