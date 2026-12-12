/**
 * The round as text: what `/team` prints, and the row it answers about one member.
 *
 * Pure over `(cards, now, roster)`, and that is the claim a reader can check from this header alone:
 * nothing here imports a store, asks the bus, takes a `pi`, or composes a notice — so every line is a
 * fact about what the board and the roster already say, and a case can hold it without a temp
 * directory or a mount.
 *
 * The first section is the team: one row per member, carrying the state the bus gives it and the
 * holding the board does. `/team` is named for the people, and the board already has three card
 * surfaces, so the round leads with who is here and follows with the decisions only a lead makes.
 * `lib/record/workflow/round-text.ts` owns the decision groups and the history line, and the one budget
 * they take (`SCREEN_REFS`); this module owns the member rows, the fold, and the reclaim door
 * `/team` adds to them.
 *
 * No headline: every count it carried is a queue line above it, and once each queue is one bounded
 * line the screen already prints what a reader acts on. `board read round: true` still opens with it.
 *
 * One cap, one elision. The print used to hold two numbers — one for the rollup and one for the
 * reclaim verbs — and a reader had to know which part they were in to know what the second `…` line
 * counted. It is one number now, and the elision says which surface draws the rest.
 *
 * `commands.ts` reaches it with an `import()` inside the handler, so the registration graph never
 * pays for it.
 */

import { formatAge, plural } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { presenceOf, rosterStateOf, type SessionPresence } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { labelKey } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import { type TeammateRow, teammateOf } from "@gavin-hu/pi-bytefly/lib/record/team/teammate.ts";
import { type Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { cardRef } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { buildRound, type RoundSummary } from "@gavin-hu/pi-bytefly/lib/record/board/round.ts";
import {
	formatDecisions,
	historyLines,
	holdingLine,
	SCREEN_REFS,
	withLiveOwner,
} from "@gavin-hu/pi-bytefly/lib/record/team/round-text.ts";

/**
 * Lines a reader gets before the rest is one elided count.
 *
 * One number for the whole print: the members, the decisions a lead acts on, the history, and the
 * reclaim verbs. A notify is a message and not a screen, so past this the round says how many lines
 * it left out and which surfaces draw the rest, instead of pushing the session up the screen.
 *
 * One row of the thirteen is the break between the people and the queues: without it a member's row
 * and a group's heading are the same shape of line, and the reader has to be told where the team
 * stops. The cap rose by that row rather than spending a queue on it.
 */
export const MAX_ROUND_LINES = 13;

/** What a round says when there is neither a card nor a member to report. */
const NOTHING = "team: nothing to report — the board is empty";

/**
 * One session as the round prints it.
 *
 * `line` is the phrase every listing shares (`holdingLine`: `helen — #162 plan`); the state rides
 * beside it rather than heading a section, so a reader never matches a row to a group name above it.
 */
export interface PresenceRow {
	/** The bus's address for the session, which is what a `/team <label>` question matches. */
	label: string;
	/**
	 * The session's id, when the caller has one: two records may hold one address (#925), so a
	 * question a name cannot settle is answered by naming the ids rather than by picking the first row.
	 */
	id?: string;
	/** The name this session's record carries; absent draws its label instead. */
	name?: string;
	/** `billing-core — #4 execute`, from `holdingLine`: the phrase both the round and one answer print. */
	line: string;
	/** What the bus says about it, or `absent` for an owner the board names and no record answers. */
	state: SessionPresence;
	/** How long it has held that state — `20m` — or absent for a live row, whose age is not news. */
	age?: string;
	/** Its record says `watching.armed === false`, so mail waits for its next turn. */
	silent: boolean;
}

/** The word each state carries after its holding, and the rank the round prints them in. */
const STATES: Readonly<Record<SessionPresence, { word: string; rank: number }>> = {
	live: { word: "live", rank: 0 },
	quiet: { word: "quiet", rank: 1 },
	absent: { word: "not on the bus", rank: 2 },
	gone: { word: "gone", rank: 3 },
};

/**
 * The round as the lines a person reads: the team, then the board's decisions.
 *
 * An empty board with a bus is the team and nothing else: the people are the round's first fact, and
 * a session that joins an empty board should still be able to see who else is here. An empty board
 * and an empty bus is one sentence, the way it always was.
 */
export function roundText(cards: readonly Card[], now: number, roster?: readonly TeammateRow[]): string {
	// The name an owner is shown by is the one the bus holds now, resolved before anything groups or
	// compares labels: a rename moves the record and no card, so every line below speaks of owners by
	// the word the roster answers to.
	const named = cards.map((card) => withLiveOwner(card, roster));
	const round = buildRound(named, now);
	const members = roster === undefined ? [] : membersOf(round, roster, now);
	if (named.length === 0 && members.length === 0) return NOTHING;
	// No headline on the screen: the queues below carry every count it had, and the two history lines
	// are the tail — the done count, and the one list a card's cap would otherwise hide.
	const lines: string[] = named.length === 0 ? ["no cards on the board"] : [];
	const memberLines = members.map(memberLine);
	const queues = linesOf(formatDecisions(round, SCREEN_REFS));
	lines.push(...memberLines);
	// The people and the board are two kinds of row, and this one blank is what says so: without it a
	// member's name and a queue's heading read as the same list, and a reader has to work out where
	// the team stops. It is spent only when both halves are there to separate.
	if (memberLines.length > 0 && queues.length > 0) lines.push("");
	lines.push(...queues);
	lines.push(...linesOf(historyLines(named, round, SCREEN_REFS)));
	lines.push(...stalledLines(named, roster, now));
	return fold(lines);
}

/**
 * One member as both the round and a single answer print it.
 *
 * A live member is the ordinary case and carries no word for it; the other three say what they are,
 * because that is the fact a lead acts on. `not listening` rides the row too: a paragraph named such
 * a peer twice — once under `live:` and once under `not listening:` — and one row cannot.
 */
function memberLine(row: PresenceRow): string {
	// The age rides the state word rather than a column of its own: the page prints `quiet 9m`, and one
	// wording for one fact is the rule the two surfaces already share.
	const state = row.age === undefined ? STATES[row.state].word : `${STATES[row.state].word} ${row.age}`;
	const clauses = row.state === "live" ? [] : [state];
	if (row.silent) clauses.push("not listening");
	return clauses.length === 0 ? row.line : `${row.line} · ${clauses.join(" · ")}`;
}

/**
 * Who is here, from the round and the bus: the one grouping this module has.
 *
 * Two sources, because the board knows owners the bus has never recorded — a card written by a
 * session that never joined names one — and the bus knows sessions holding nothing. The owner groups
 * are where the board already decided which label a card belongs to, so a member's holding is the one
 * the board counted. `rosterStateOf` is asked here and nowhere else in this module, so no two surfaces
 * can read one record two ways. The name a row draws is the one on its record (#1099): the label stays
 * the row's key, so a name cannot reorder the round or lose a lookup.
 */
function membersOf(round: RoundSummary, roster: readonly TeammateRow[], now: number): PresenceRow[] {
	const held = new Map(round.owners.map((group) => [labelKey(group.label), group.cards] as const));
	const row = (
		label: string,
		state: SessionPresence,
		id?: string,
		silent = false,
		word?: string,
		age?: string,
	): PresenceRow => ({
		label,
		...(id === undefined ? {} : { id }),
		...(word === undefined ? {} : { name: word }),
		line: holdingLine(word ?? label, held.get(labelKey(label)) ?? []),
		state,
		...(age === undefined ? {} : { age }),
		silent,
	});
	const members: PresenceRow[] = [];
	const recorded = new Set(roster.map((record) => labelKey(record.label)));
	for (const record of roster) {
		const state = rosterStateOf(record, now);
		// Only a live peer can be told it is not listening: a quiet or gone record says nothing about a
		// watch, and the flag would be a claim its row cannot support.
		members.push(
			row(
				record.label,
				state,
				record.id,
				state === "live" && record.watching?.armed === false,
				teammateOf(record.details)?.name,
				// A live row needs no age — it is here now — while a quiet or gone one is only useful with
				// the how long beside it. `absent` rows have no record to read one from.
				state === "live" ? undefined : formatAge(now, record.lastSeen),
			),
		);
	}
	// The owners the bus holds no record of, as the board knows them: every one is `absent`, and one
	// holding nothing is history rather than a member, because no record says it is a session at all.
	for (const group of round.owners) {
		if (group.cards.length === 0 || recorded.has(labelKey(group.label))) continue;
		members.push(row(group.label, "absent"));
	}
	// The order a reader scans: who can take work, who may, who the board names, who has stopped.
	return members.sort((left, right) => STATES[left.state].rank - STATES[right.state].rank);
}

/**
 * `team: <row>` — the question `/team <label>` asks, answered from the same rows the round prints.
 *
 * Either word answers: a lead who types the member's name and one who types the bus's address are
 * asking about one session, and a lookup that took only the address would deny the name the round had
 * just printed. Two records may hold one name (#925), and answering with the first row would be
 * answering a different question: that sentence names both ids, the way a session's own row prints
 * one.
 */
export function oneMember(
	cards: readonly Card[],
	now: number,
	roster: readonly TeammateRow[] | undefined,
	label: string,
): string {
	// A bus directory that does not exist is a fact, not an empty team: nobody has joined, so there is
	// nobody to ask about, and a word that printed nothing would look broken.
	if (roster === undefined) return "team: no session bus on this repository — nobody has joined";
	const named = cards.map((card) => withLiveOwner(card, roster));
	const asked = labelKey(label);
	const matches = membersOf(buildRound(named, now), roster, now).filter(
		(row) => labelKey(row.label) === asked || labelKey(row.name ?? "") === asked,
	);
	const found = matches[0];
	if (found === undefined) return `team: no session or owner named "${label}" — /team lists the team`;
	if (matches.length > 1) {
		const ids = matches.flatMap((row) => (row.id === undefined ? [] : [row.id]));
		const how = ids.length === matches.length ? `use one of their ids: ${ids.join(", ")}` : "/team lists them";
		return `team: "${label}" names ${plural(matches.length, "session")} — ${how}`;
	}
	return `team: ${memberLine(found)}`;
}

/**
 * The cards a lead can take back, as the line that says who from.
 *
 * One line per owner whose record says it has stopped, naming every unfinished card it holds —
 * including one that waits on another, since the board's dependency rule refuses a claim and a move
 * but `reclaim` is neither. Quiet is here because the rule lets a peer take a quiet owner's card. An
 * owner the bus has no record of is not: a live session that never joined writes no record either, so
 * the member row states that as a fact instead of offering the verb.
 *
 * The verb the line prints is `board`'s, and it names it: `/team` writes nothing, and a bare
 * `reclaim` here would send a lead to a tool that no longer has one.
 */
function stalledLines(cards: readonly Card[], roster: readonly TeammateRow[] | undefined, now: number): string[] {
	if (roster === undefined) return [];
	const byOwner = new Map<string, { label: string; state: "quiet" | "gone"; refs: string[] }>();
	for (const card of cards) {
		if (card.owner === undefined || card.lane === "done") continue;
		const state = presenceOf(roster, card.owner, now);
		if (state !== "quiet" && state !== "gone") continue;
		const key = labelKey(card.owner.label);
		const entry = byOwner.get(key) ?? { label: card.owner.label, state, refs: [] };
		entry.refs.push(cardRef(card.id));
		byOwner.set(key, entry);
	}
	return [...byOwner.values()].map(({ label, state, refs }) => {
		const why = state === "gone" ? "is not running" : "has gone quiet";
		return `card release ${refs.join(", ")} from ${label} — ${label} ${why}`;
	});
}

/** A round's lines, folded to one elision that names what draws the rest. */
function fold(lines: readonly string[]): string {
	if (lines.length <= MAX_ROUND_LINES) return lines.join("\n");
	const shown = lines.slice(0, MAX_ROUND_LINES - 1);
	const left = lines.length - shown.length;
	return [...shown, `… ${plural(left, "line")} more — /mails names the people, board draws the rest`].join("\n");
}

/** A block's lines, with the paragraph breaks dropped: each one is already a whole line here. */
function linesOf(block: string): string[] {
	return block === "" ? [] : block.split("\n");
}
