/**
 * The session address: the one name another session addresses this one by.
 *
 * Two vocabularies share this module, and neither copies the other. `session-bus` addresses
 * a session by the title Pi holds for it, else by its id: a name a person typed, or the one
 * fact that cannot be forgotten, guessed or shared (card #1077). The board names a session
 * for the team instead: the standing's slot, or the id-derived `team-agent-` name when the
 * session has none of its own — one name on every surface, and one that cannot drift on a
 * rename. The rules are here rather than in either extension because a label is a shared
 * vocabulary: it is displayed, it is a send target, and it is stored in a card file that
 * outlives one session.
 *
 * No state and no I/O: every reader is handed the facts it compares, so a footer, a page and a card
 * file can each ask the same question about a name without this module opening anything.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { pageSource, sanitizeLine } from "./format.ts";

/** Longest label, in characters, that a session may be addressed by. */
export const MAX_LABEL = 40;

/**
 * A safe label, used both for display and as a target.
 *
 * Flattened to one line and capped, so a name can never wrap a row or open a
 * second line in a page; an empty one falls back rather than leaving a blank chip.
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
 * The one body for "how an id reads" — a session row, a claim's owner and the team's name for a
 * session all take their tail from here, so a card note and a terminal row cannot disagree. Neutralized and closed up, because the same tail both reaches a terminal and
 * ends a name: an id is another session's text, and a break in one would split a label.
 */
export function shortId(id: string): string {
	return sanitizeLine(id.slice(-6)).replace(/\s+/g, "");
}

/**
 * The key two labels meet under in a Map or a Set: a label is addressed without case.
 *
 * The round's owner groups, the bus's held names and a page's label maps all key by label, and
 * each was its own `toLowerCase()`. A key is the comparison's other half — a map keyed one way
 * and looked up another is the same drift as two comparisons — so it is here, beside the compare.
 */
export function labelKey(label: string): string {
	return label.toLowerCase();
}

/**
 * Whether `a` and `b` are one name: a label is a send target without case, wherever it is compared.
 *
 * Written out rather than through {@link labelKey} because a comparison and a map key are
 * different questions: this one is a line, and it reads as itself wherever it is called.
 */
export function sameLabel(a: string, b: string): boolean {
	return a.toLowerCase() === b.toLowerCase();
}

/** The same body, as the browser receives it: one comparison for the page and the terminal. */
export const SAME_LABEL_JS = pageSource(sameLabel);

/**
 * The same body, as the browser receives it: the key a page's label map is written under.
 *
 * A fragment keys its maps by label — the owners a round groups, the sessions whose process is
 * gone — so it needs the key half too. Splice both and the page cannot spell a label map one way
 * and look it up another.
 */
export const LABEL_KEY_JS = pageSource(labelKey);

/**
 * Whether a card's owner and a roster row are one session.
 *
 * The two vocabularies meet here with different words on each side: a card records the word its write
 * knew — the team's name for a claim (`actorOf`), the bus's address for a resolved handoff — while a
 * roster row carries both words and the id. So the id decides when both sides have one, because a
 * name is a word two sessions may hold (#925); a label decides only by being one of the row's two
 * words. Comparing the row's address against a card's name is the comparison that never matched
 * (#1081): a card held by name drew `absent`, and its holder was never read as being at work.
 */
export function sameOwner(
	owner: { id?: string; label: string },
	row: { id?: string; name?: string; label: string },
): boolean {
	if (owner.id !== undefined && row.id !== undefined) return owner.id === row.id;
	if (row.name !== undefined && sameLabel(owner.label, row.name)) return true;
	return sameLabel(owner.label, row.label);
}

/** The same body, as the browser receives it: the join the page's owner dot reads. */
export const SAME_OWNER_JS = pageSource(sameOwner);

/** The prefix of the team's name for a session that is not the page's seat. */
export const TEAM_AGENT_PREFIX = "team-agent-";

/**
 * The team's name for a session: the prefix and the id's tail.
 *
 * A team is addressed by id, not by a name a user chose: an id is unique, so two
 * sessions cannot settle on one name, and a rename cannot strand the card that
 * recorded it. The seat is the one name that is a role instead, and the board draws a free
 * `team.teammates` name first, so this is what a team that gives nobody leaves — a stated
 * `[]`, or every name it lists held by another session.
 */
export function agentLabel(id: string): string {
	// The prefix alone is already a name, so the fallback `normalizeLabel` wants is that prefix
	// rather than a second spelling of it: the label can never be empty.
	return normalizeLabel(`${TEAM_AGENT_PREFIX}${shortId(id)}`, TEAM_AGENT_PREFIX);
}

/** The most names a team may hold: the bar compares a session's name against each one. */
export const MAX_TEAMMATES = 20;

/**
 * The names a file states as a team: the labels it wrote, in the order it says them.
 *
 * The project's list is the whole vocabulary — the loader's default roster fills a file that says
 * nothing, and a stated list replaces it — so a name is
 * kept as one line, the way every label is, and a name stated twice is dropped because a team is
 * a set. An empty list is an answer and stays empty: it is a project saying nobody is on its
 * team, which is not the same as a file that said nothing, and it is how a project clears the
 * default names. Past {@link MAX_TEAMMATES} the rest is
 * not a team a bar can keep.
 */
export function normalizeTeammates(raw: unknown, base: readonly string[] = []): readonly string[] {
	if (!Array.isArray(raw)) return base;
	const kept: string[] = [];
	for (const value of raw) {
		if (typeof value !== "string") continue;
		const name = labelKey(normalizeLabel(value, ""));
		if (name === "" || kept.includes(name)) continue;
		kept.push(name);
		if (kept.length === MAX_TEAMMATES) break;
	}
	return kept;
}

/** Whether `name` is one of the team's, compared without case the way a label is addressed. */
export function isTeammate(name: string | null | undefined, team: readonly string[]): boolean {
	if (name === null || name === undefined) return false;
	return team.some((member) => sameLabel(member, name));
}
/**
 * Pi's session name, which is the first choice for a label.
 *
 * A host that has no session name, or refuses the call, yields `undefined` rather
 * than an error: a label is a convenience, and a session that cannot name itself
 * still works under the fallback chain above.
 */
export function sessionNameOf(ctx: Pick<ExtensionContext, "sessionManager">): string | undefined {
	try {
		return ctx.sessionManager.getSessionName();
	} catch {
		return undefined;
	}
}

/**
 * The session's id, or undefined when the host does not report one.
 *
 * Read beside the name because they are the same fact from two sides: a name is how a
 * person reads a session, an id is how one is filed — a bus record, a card's owner, a
 * resume. A host that refuses the call is a session with no id, not an error.
 */
export function sessionIdOf(ctx: Pick<ExtensionContext, "sessionManager">): string | undefined {
	try {
		const id = ctx.sessionManager.getSessionId();
		return typeof id === "string" && id !== "" ? id : undefined;
	} catch {
		return undefined;
	}
}

/**
 * The address a session is reached by: the title Pi holds for it, else its id.
 *
 * Two facts, and neither belongs to the bus: a title is a person's name for the session
 * (`--name`), and an id is the one word that cannot be forgotten, guessed or shared. The
 * repository's directory is deliberately not one of them: every session in one checkout
 * derives the same word from it, so that name said where a session *is* rather than which
 * one it is, and only a yield loop could tell the two apart (card #1077).
 *
 * The id is answered whole rather than through {@link normalizeLabel}'s cap: a truncated id
 * is an address `send` cannot resolve, and an id has no space in it to wrap a row.
 */
export function defaultLabel(sessionName: string | undefined, id: string | undefined): string {
	const named = normalizeLabel(sessionName, "");
	if (named !== "") return named;
	const own = sanitizeLine(id ?? "").trim();
	return own === "" ? "session" : own;
}
