/**
 * The `/board` surface's shared contract: the flags, the parse, the line and the door's seams.
 *
 * A leaf so the word bodies `sign.ts`, `hold.ts` and `land.ts` can name the surface without importing
 * the command module that loads them.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { VerifyRun } from "../card/answer.ts";
import type { BoardSession } from "../card/session.ts";
import type { BoardDeferred } from "../deferred.ts";
import type { BoardPage } from "../page/lifecycle.ts";
import type { Deliver } from "../session/client.ts";

/** One flag a word accepts: its spelling, what it takes, and what a missing value says. */
export interface BoardFlag {
	/** The flag itself, lowercased: what the parser folds a typed flag to. */
	name: string;
	/** Whether it takes the next word, or owns the rest of the line. */
	arg: "value" | "rest";
	/** The value as the usage line spells it, and as the sentence refusing an empty one says it. */
	slot: string;
	/** The value as the refusal names it, when a value went missing. */
	needs: string;
}

/** The reason flag: a lift records its ruling. */
export const WHY_FLAG: BoardFlag = {
	name: "--why",
	arg: "rest",
	slot: "<sentence>",
	needs: "the one line saying why",
};

/**
 * The person's brake on one card: the reason is required, because a hold nobody explained is a card
 * that stops moving for no stated cause — and the sentence is what a peer reads months later.
 */
export const HOLD_FLAG: BoardFlag = {
	name: "--why",
	arg: "rest",
	slot: "<sentence>",
	needs: "the reason a person holds it",
};

/** A line's words, once its row has read them: the card, the term, the flags, and what nothing claimed. */
export interface WordParse {
	/** The card a sign names, folded to lowercase; absent when the line names none. */
	card?: string;
	/** The one bare word after the card, on a row that takes one. */
	tail?: string;
	/** The row's flags, by name, each with the value it was given. */
	flags: ReadonlyMap<string, string>;
	/** Words nothing claimed: a stray token, or a card on a word that takes none. */
	extra: readonly string[];
}

/** A line for the person, and the tone it is shown in: a failure is not the same news as a sign. */
export type Line = { text: string; tone: "info" | "warning" | "error" };

/** Everything a word acts on: the page, the session behind it, and the two seams a suite hands in. */
export interface Door {
	pi: ExtensionAPI;
	session: BoardSession;
	page: BoardPage;
	notify?: Deliver;
	verify?: VerifyRun;
	/** The entry's record, so a leaf below loads its module through the same memo (#1208). */
	defer: BoardDeferred;
}
