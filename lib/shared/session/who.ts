/**
 * The one identity: what a session is, and what makes two of them the same session.
 *
 * Every surface compares sessions — a card's owner against a roster row, a lease against the
 * session holding it, a typed word against the peers on the bus — and each of those was its own
 * function until #1100: `sameLabel` compared two words, `sameSeat` compared an id else a label,
 * `sameOwner` compared a card's word against a row's two. Three spellings of one rule, and #1081 is
 * what the third got wrong.
 *
 * The rule is here once. The id decides whenever both sides have one, because a name is a word two
 * sessions may hold (#925); otherwise a word decides, without case, because a label is addressed
 * without case wherever it is compared. A caller with two words on one side — a row carries the name
 * it wears and the word it was filed under — asks twice, or asks `isOwnedBy` in `../team/`, which is
 * where the two words come from.
 *
 * Value-only, and no host: `sameWord` and `sameWho` are spliced into a page, so this module imports
 * `format.ts` and nothing else.
 */

import { pageSource, sanitizeLine } from "../../kernel/core/text.ts";

/** Longest label, in characters, that a session may be addressed by. */
export const MAX_LABEL = 40;

/**
 * What a session is, as anything that records one knows it.
 *
 * `id` is the host's, when the host reports one. `label` is the one word a record stores: the team's
 * name when it has one, else the tail of the id — one word per session, which is what #1099 settled.
 */
export interface Who {
	/** The session's id, when the host reports one. It decides whenever both sides have one. */
	id?: string;
	/** The word a record or a write carries: a card's owner, a lease's holder, a roster row. */
	label?: string;
}

/**
 * A safe label, used both for display and as a target.
 *
 * Flattened to one line and capped, so a name can never wrap a row or open a second line in a page;
 * an empty one falls back rather than leaving a blank chip.
 */
export function normalizeLabel(raw: string | undefined, fallback: string): string {
	const text = sanitizeLine(raw ?? "")
		.replace(/\s+/g, " ")
		.trim();
	return (text || fallback).slice(0, MAX_LABEL);
}

/**
 * A short, display-only tail of a session id: its last six characters, neutralized.
 *
 * The one body for "how an id reads" — a session row, a claim's owner and the team's word for a
 * session all take their tail from here, so a card note and a terminal row cannot disagree.
 * Neutralized and closed up, because the same tail both reaches a terminal and ends a name: an id is
 * another session's text, and a break in one would split a label.
 */
export function shortId(id: string): string {
	return sanitizeLine(id.slice(-6)).replace(/\s+/g, "");
}

/**
 * The key two words meet under in a Map or a Set: a label is addressed without case.
 *
 * The round's owner groups, the bus's held names and a page's label maps all key by label, and each
 * was its own `toLowerCase()`. A key is the comparison's other half — a map keyed one way and looked
 * up another is the same drift as two comparisons — so it is here, beside the compare.
 */
export function labelKey(label: string): string {
	return label.toLowerCase();
}

/** Whether two words are one name: a label is addressed without case wherever it is compared. */
export function sameWord(a: string, b: string): boolean {
	return a.toLowerCase() === b.toLowerCase();
}

/**
 * Whether two sides are one session.
 *
 * The id when both have one (#925), because a name is a word two sessions can hold; otherwise the
 * word each carries. #1081 was this compared one way only — a card's name against a row's address —
 * so a card held by name drew `absent` and its holder was never read as being at work.
 */
export function sameWho(a: Who, b: Who): boolean {
	if (a.id !== undefined && b.id !== undefined) return a.id === b.id;
	if (a.label === undefined || b.label === undefined) return false;
	return sameWord(a.label, b.label);
}

/**
 * The row of a list that answers for one owner: the id when the owner carries one, else the word.
 *
 * Three surfaces asked this with three walks — the bus's roster, the page's teammates and the
 * rollup's label rows — and each decided a renamed session differently. The id wins whenever the
 * owner has one, so a label a later session took cannot lend this owner that session's liveness; the
 * word is the fallback for a card written before ids (#925), which is also where a label addresses.
 */
export function recordOf<T extends { id?: string; label: string }>(
	rows: readonly T[],
	owner: { id?: string; label: string },
): T | undefined {
	if (owner.id !== undefined) return rows.find((row) => row.id === owner.id);
	return rows.find((row) => sameWord(row.label, owner.label));
}

/** The comparison, as the browser receives it: `sameWho` calls `sameWord`, so both ship. */
export const SAME_WHO_JS = [sameWord, sameWho].map(pageSource).join("\n\n");

/** The key half, as the browser receives it: a page's label map is written the way it is read. */
export const LABEL_KEY_JS = pageSource(labelKey);
