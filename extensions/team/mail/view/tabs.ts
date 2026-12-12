/**
 * The board's three scopes, and the strip that names them.
 *
 * A person opens `/mails` to ask three things in this order — what is waiting on me (`Mail`), who
 * else is here and what they hold (`Here`), and what nobody owns (`Unheld`) — and the board shows one
 * of them at a time. The strip sits on the summary row the frame already spends, so a scope costs no
 * row of its own: it is a cell list, and the base fits it with the same drop the summary uses, so a
 * narrow terminal loses a whole tab to `…` rather than clipping one in half.
 *
 * A count is what its tab lists, not the rows beneath it: `Here` counts sessions, though a claim is a
 * row under its owner. `Mail` counts what this inbox holds, which the bus caps at `MAX_LIMIT`, so a
 * full tab reads as "at least this many" — and the tab is the only place the number appears, because
 * the row's own `unread` is the told count, which is a different question.
 *
 * The board opens on the first scope that has rows, else `Here`. That is the first row the one-scroll
 * board draws, so a quiet inbox still opens on who is here and an empty bus still says how to join.
 *
 * The vocabulary that reads the table is `lib/surface/tui/strip.ts`'s: this file owns the words, the
 * rows each scope lists and the door its empty line names.
 */

import { plainDoor } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { ScreenHint } from "@gavin-hu/pi-bytefly/lib/surface/tui/frame.ts";
import { type PlaceTable, placeEmpty, type TabPlace, tabPlaces } from "@gavin-hu/pi-bytefly/lib/surface/tui/strip.ts";
import { sessionRows, watchWords } from "../rows.ts";
import type { BoardSnapshot, BusMessage, SessionStatus } from "../types.ts";
import type { BoardRow } from "./verbs.ts";
import { unheldMessages } from "./store.ts";

/** One scope of the board. */
export type BoardScope = "mail" | "here" | "unheld";

/** The scopes, in the order a reader asks for them, with the words the tab, the rule and the empty line share. */
export const BOARD_PLACES: PlaceTable<BoardScope> = {
	keys: ["mail", "here", "unheld"],
	label: {
		mail: "Mail",
		here: "Here",
		unheld: "Unheld",
	},
	empty: {
		mail: "No mail waiting. A peer writes here with session send.",
		here: "No sessions on this bus yet. `/team join` puts you on it.",
		unheld: "Nothing here is nobody's: every record and every message has an owner.",
	},
};

/** The scopes, in the order a reader asks for them: the table's ring, which `Tab` turns. */
export const BOARD_SCOPES = BOARD_PLACES.keys;

/** The line a scope shows in place of its body, spelled for the terminal it is read in. */
export function scopeEmpty(scope: BoardScope): string {
	return plainDoor(placeEmpty(BOARD_PLACES, scope));
}

/** This inbox, oldest first: the order the clock takes it in, and the order a reader meets it. */
function mailMessages(board: BoardSnapshot | undefined): BusMessage[] {
	return [...(board?.messages ?? [])].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}

/**
 * What one scope lists: the rows the screen draws for it, and nothing else on the board.
 *
 * `Here` keeps a claim under the session that holds it — a claim has no owner of its own to draw —
 * so its rows outnumber its count, which is why the two are asked separately.
 */
export function scopeRows(board: BoardSnapshot | undefined, scope: BoardScope): BoardRow[] {
	const status = board?.status;
	switch (scope) {
		case "mail":
			return mailMessages(board).map((message) => ({ kind: "message", message, held: true }));
		case "here":
			return sessionRows(status).flatMap((row): BoardRow[] => [
				{ kind: "session", row },
				...row.claims.map((claim): BoardRow => ({ kind: "claim", claim })),
			]);
		case "unheld":
			return unheldMessages(status).map((message) => ({ kind: "message", message, held: false }));
	}
}

/** How many things a scope lists: sessions for `Here`, mail for the two that are mail. */
export function scopeCount(board: BoardSnapshot | undefined, scope: BoardScope): number {
	switch (scope) {
		case "mail":
			return board?.messages.length ?? 0;
		case "here":
			return sessionRows(board?.status).length;
		case "unheld":
			return unheldMessages(board?.status).length;
	}
}

/** The scope the board opens on: the first with a row, and `Here` when the bus is empty. */
export function firstScope(board: BoardSnapshot | undefined): BoardScope {
	return BOARD_SCOPES.find((scope) => scopeCount(board, scope) > 0) ?? "here";
}

/**
 * The strip's places: every scope with what it lists, in the order a reader asks for them.
 *
 * The count is the scope's own — a claim is a row under a session, not a scope's size — so a scope a
 * reader is not on still answers. The ink is the kit's: `accent` on the scope on screen, `faint` on
 * the rest, name and count together.
 */
export function scopePlaces(board: BoardSnapshot | undefined): TabPlace<BoardScope>[] {
	return tabPlaces(BOARD_PLACES, (scope) => scopeCount(board, scope));
}

/**
 * What the rule above the strip says at its right edge, when the bus owes a reader something.
 *
 * None of these is a scope, so none of them is a cell: a start step the bus skipped, a degraded bus,
 * and the one watch mode the footer's key cannot say — `w` switches on and off, `wake` is
 * `/team join`'s. A judgement about the whole screen belongs on the rule that names the screen,
 * where it is measured as one run and leaves whole rather than losing to a count.
 */
export function attentionSegments(board: BoardSnapshot | undefined): ScreenHint[] {
	const status: SessionStatus | undefined = board?.status;
	const segments: ScreenHint[] = [];
	if (status?.onBus === false) segments.push({ text: "not on the bus", color: "warn" });
	for (const word of status?.degraded ?? []) segments.push({ text: word, color: "warn" });
	if (status?.watching?.wake) {
		const watching = status.watching;
		segments.push({ text: `you: ${watchWords(watching)}`, color: watching.armed ? "ok" : "warn" });
	}
	return segments;
}
