/**
 * The shapes the `board` tool registers and reports.
 *
 * `details` is the result's state: the card an action produced, the cards a list
 * read, the rollup when it was asked for, what an archive did, the sentence a sign's
 * message produced, and — on a refusal — the card as it was,
 * so a retry starts from the truth rather than from what the model thought it
 * knew. The renderer and the tool share these types, and nothing else.
 */

import type { Card } from "../board/card.ts";
import { toolError } from "../tool-result.ts";
import type { BoardAction } from "./actions.ts";
import type { RoundSummary } from "./round.ts";
import type { Actor } from "../board/contract.ts";

/** A result the transcript renders and the page's routes mirror. */
export interface BoardDetails {
	action: BoardAction;
	/** The serving session: the id Pi knows, and the name a card records. */
	me: Actor;
	/**
	 * Whether the read was narrowed to this session's own cards.
	 *
	 * Kept because the transcript says so: a listing that answers "what am I holding" draws
	 * those rows in the accent, and a listing that answers "what is on the board" does not
	 * pretend every row is the reader's.
	 */
	mine?: boolean;
	/** The board a `list` read, in lane order: the slice its filters asked for. */
	cards?: Card[];
	/**
	 * Whether a filter made that read a slice rather than the board.
	 *
	 * Kept because the rows say so: a slice is drawn above the rollup that covers it, and a
	 * read that asked for the board draws no listing beside one.
	 */
	narrowed?: boolean;
	/** The card an action produced, or the one a refusal left untouched. */
	card?: Card;
	/** The lead's rollup, only for `list` with `round`. */
	round?: RoundSummary;
	/** The id a `drop` removed. */
	dropped?: string;
	/** What an `archive` did, card by card: the outcome the collapsed line states. */
	archive?: ArchiveOutcome;
	/**
	 * What a sign's message to the card's owner produced: `told api-core`, that sentence with the
	 * peer's watch in it, or the one saying it was not told. Absent when nothing was sent — no
	 * owner, or a sign that wrote no fresh stamp.
	 */
	told?: string;
	/**
	 * What the bus's path claims did as this write crossed a lane — `claimed 2 paths`, a path
	 * another session holds, or the sentence saying the claim could not be made. Absent when the
	 * write stayed in its lane, the card names no paths, or no bus is loaded.
	 */
	held?: string;
	/** A refusal's reason, which the renderer draws instead of the details. */
	error?: string;
}

/**
 * What an `archive` did, in every answer a call can give.
 *
 * One shape for the single card and the sweep, because they are the same question asked
 * over one card or the board: a result that stated its own outcome in the text and
 * nothing in the details drew a listing count instead, and a sweep that failed on a card
 * read as if it had not. It is also the sweep's own return shape, so the sentence a model
 * reads and the line a reader sees are drawn from one record rather than two.
 */
export interface ArchiveOutcome {
	/** The ids it set aside, in the order it moved them. */
	moved: string[];
	/** Finished cards a live link kept on the board: an open card still waits on them. */
	kept: string[];
	/** Finished cards a bound left on the board, because they finished more recently than it. */
	held: string[];
	/** The bound as it was written, so `held` can be read against it; absent from a sweep of everything. */
	bound?: string;
	/** The cards it could not set aside, and why: a move that changed underneath it. */
	failed: Array<{ card: string; error: string }>;
	/** The one card a repeated call found already aside: a no-op, not a failure. */
	already?: string;
}

/**
 * One refusal: the reason for the model, the state for the renderer.
 *
 * A refusal carries the card it left alone, because the store hands one back for a refused write:
 * the next call starts from the truth rather than from the caller's guess.
 */
export function refusal(action: BoardAction, me: BoardDetails["me"], message: string, card?: BoardDetails["card"]) {
	return toolError(message, {
		action,
		me,
		error: message,
		...(card === undefined ? {} : { card }),
	});
}
