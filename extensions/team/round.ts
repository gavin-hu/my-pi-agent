/**
 * The round as text: what `/team` prints, and what `/team who` lists.
 *
 * Pure over `(cards, now, roster)`, and that is the claim a reader can check from this header
 * alone: nothing here imports a store, asks the bus, takes a `pi`, or composes a notice — so every
 * line is a fact about what the board and the roster already say, and a case can hold it without a
 * temp directory or a mount.
 *
 * `lib/workflow/round-text.ts` owns the rollup's own lines; this module owns the notify's cap, the
 * presence listing, and the reclaim door `/team` adds to them. `commands.ts` reaches it with an
 * `import()` inside the handler, so the registration graph never pays for it.
 */

import { plural } from "../../lib/format.ts";
import { labelKey } from "../../lib/session-address.ts";
import { presenceOf, type RosterSession, rosterStateOf } from "../../lib/session-roster.ts";
import { type Card, cardRef } from "../../lib/workflow/card.ts";
import { buildRound, type RoundSummary } from "../../lib/workflow/round.ts";
import { formatRound, holdingLine, withLiveOwner } from "../../lib/workflow/round-text.ts";
import { type Standing, slotNameOf } from "../../lib/workflow/standing.ts";
import type { TeammateRow } from "../../lib/workflow/teammates.ts";

/**
 * How many of the round's own lines print before it says how many it left out.
 *
 * The round is one notify with two growing parts, each bounded at its own number: the rollup at this
 * many lines, and the verbs a lead may type at {@link MAX_STALLED_LINES}. Each elision says how many
 * it left out and which surface draws the rest, so neither part can grow into a screen.
 */
export const MAX_ROUND_LINES = 10;

/**
 * How many reclaim lines print before the rest become one elision.
 *
 * Five is the page's number, not a second one: the Team tab's queue folds its rows at five and puts
 * the rest behind a control, so a lead reading the terminal and a lead reading the tab meet the same
 * fold and the same count.
 */
export const MAX_STALLED_LINES = 5;

/**
 * The round as the lines a lead reads: the rollup, then a count of who is live.
 *
 * Capped, because a notify is a message and not a screen: past its limit the round says how many
 * lines it left out and which surface draws the rest, instead of pushing the session up the screen.
 * The tail is a count and a door, not the paragraph that named every session twice: the rows are
 * `/team who`'s.
 */
export function roundText(cards: readonly Card[], now: number, roster?: readonly TeammateRow[]): string {
	if (cards.length === 0) return "team: nothing to report — the board is empty";
	// The name an owner is shown by is the one the bus holds now, resolved before anything groups
	// or compares labels: a rename moves the record and no card, and the rollup, the stalled lines,
	// and the presence line all speak of owners by their label.
	const named = cards.map((card) => withLiveOwner(card, roster));
	const round = buildRound(named, now);
	// First of the two bounded parts: the rollup, elided at its own number.
	const lines = formatRound(named, round, roster).split("\n");
	const shown = lines.slice(0, MAX_ROUND_LINES);
	if (lines.length > MAX_ROUND_LINES) {
		shown.push(`… ${plural(lines.length - MAX_ROUND_LINES, "line")} more — /board draws the whole round`);
	}
	// The second: the verbs a lead can type, folded at the page's own number, with the rest counted
	// and a door beside the count.
	const stalled = stalledLines(named, roster, now);
	for (const line of stalled.slice(0, MAX_STALLED_LINES)) shown.push(line);
	if (stalled.length > MAX_STALLED_LINES) {
		shown.push(`… ${plural(stalled.length - MAX_STALLED_LINES, "owner")} more — /board shows them`);
	}
	// The tail is the count a reader can ask for whole as `/team who`, so both read one grouping:
	// `presenceGroups` is the only place this module asks `rosterStateOf`.
	const who =
		roster === undefined || roster.length === 0
			? undefined
			: presenceTail(presenceGroups(round, roster, now), roster.length);
	if (who !== undefined) shown.push(who);
	return shown.join("\n");
}

/**
 * The four states, in the order they print, with the word each one heads.
 *
 * `who` heads its sections with these words and `who <label>` answers with the one its row belongs
 * to, so the word a reader meets in a listing and in a single answer cannot drift apart.
 */
const SECTIONS: ReadonlyArray<{ state: keyof WhoIsHere; head: string }> = [
	{ state: "live", head: "live" },
	{ state: "quiet", head: "quiet" },
	{ state: "absent", head: "not on the bus" },
	{ state: "gone", head: "gone" },
];

/**
 * `/team who [<label>]`: the same grouping as rows, uncapped and one session per row.
 *
 * `/team` is a notify whose cap decides what a reader sees, and a paragraph that names a session
 * under its state and again under `not listening` is the shape that answers this badly. Rows answer
 * it — who is here, and what each is holding — so no line is elided and every state prints,
 * `- none` included: a group a reader has to infer from its absence is the one that gets forgotten.
 * A label asks the same grouping about one session, an owner the bus has no record of included.
 */
export function whoText(
	cards: readonly Card[],
	now: number,
	roster?: readonly RosterSession[],
	label = "",
	standings: readonly Standing[] = [],
): string {
	// A bus directory that does not exist is a fact, not an empty board: nobody has joined, so there
	// is nobody to list, and a word that printed nothing would look broken.
	if (roster === undefined) return "team: no session bus on this repository — nobody has joined";
	const here = whoIsHere(cards, now, roster, standings);
	if (label !== "") {
		const asked = labelKey(label);
		// Either word answers: a lead who types the teammate's name and one who types the bus's
		// address are asking about one session, and a lookup that took only the address would deny
		// the name the listing had just printed.
		const matches = SECTIONS.flatMap(({ state, head }) =>
			here[state]
				.filter((candidate) => labelKey(candidate.label) === asked || labelKey(candidate.name ?? "") === asked)
				.map((row) => ({ head, row })),
		);
		// Two records may hold one name (#925), and answering with the first row would be answering a
		// different question: the sentence names both ids, the way `/sessions forget` words it.
		if (matches.length > 1) {
			const ids = matches.flatMap(({ row }) => (row.id === undefined ? [] : [row.id]));
			const how = ids.length === matches.length ? `use one of their ids: ${ids.join(", ")}` : "/team who lists them";
			return `team: "${label}" names ${plural(matches.length, "session")} — ${how}`;
		}
		const found = matches[0];
		if (found !== undefined)
			return `team: ${found.row.line} · ${found.head}${found.row.silent ? " · not listening" : ""}`;
		return `team: no session or owner named "${label}" — /team who lists who is here`;
	}
	return [
		`team: ${plural(roster.length, "session")} on the bus`,
		...SECTIONS.flatMap(({ state, head }) => section(head, here[state])),
	].join("\n");
}

/** One state's rows: its head counts, and an empty group says so rather than vanishing. */
function section(label: string, rows: readonly PresenceRow[]): string[] {
	const head = `${label} (${rows.length})`;
	if (rows.length === 0) return [head, "- none"];
	return [head, ...rows.map((row) => `- ${row.line}${row.silent ? " · not listening" : ""}`)];
}

/**
 * The cards a lead can take back, as the line that says who from.
 *
 * One line per owner whose record says it has stopped, naming every unfinished card it holds —
 * including one that waits on another, since the board's dependency rule refuses a claim and a move
 * but `reclaim` is neither. Quiet is here because the rule lets a peer take a quiet owner's card.
 * An owner the bus has no record of is not: a live session that never joined writes no record
 * either, so the presence line states that as a fact instead of offering the verb.
 *
 * The verb the line prints is `board`'s, and it names it: `/team` writes nothing, and a bare
 * `reclaim` here would send a lead to a tool that no longer has one.
 */
function stalledLines(cards: readonly Card[], roster: readonly RosterSession[] | undefined, now: number): string[] {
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
		return `board reclaim ${refs.join(", ")} — ${label} ${why}`;
	});
}

/** One session as both listings print it. */
export interface PresenceRow {
	/** The bus's address for the session, which is what a `/team who <label>` question matches. */
	label: string;
	/**
	 * The session's id, when the caller has one: two records may hold one address now (#925), so a
	 * question a name cannot settle is answered by naming the ids rather than by picking the first row.
	 */
	id?: string;
	/** The teammate's name, when a slot holds this session; absent draws the address instead. */
	name?: string;
	/** `billing-core — #4 execute`, from `holdingLine`: the phrase both words print. */
	line: string;
	/** Its record says `watching.armed === false`, so mail waits for its next turn. */
	silent: boolean;
}

/** Who is here, grouped by what a lead does about it. */
export interface WhoIsHere {
	live: PresenceRow[];
	quiet: PresenceRow[];
	gone: PresenceRow[];
	/** Owners the board names, the bus has no record of, holding live cards. */
	absent: PresenceRow[];
}

/**
 * Who is here, from the round and the bus: the one grouping both words print.
 *
 * The owner groups are where the board already decided which label a card belongs to, so a
 * session's holding is the one its rollup line counted. `rosterStateOf` is asked here and nowhere
 * else in this module, so the tail and the listing cannot read one record two ways. The name a row
 * draws is its slot's when the team holds one (card #1057): the address stays the row's key, so a
 * rename of either word cannot reorder the listing or lose a lookup.
 */
function presenceGroups(
	round: RoundSummary,
	roster: readonly RosterSession[],
	now: number,
	standings: readonly Standing[] = [],
): WhoIsHere {
	const held = new Map(round.owners.map((group) => [labelKey(group.label), group.cards] as const));
	const row = (label: string, silent = false, id?: string): PresenceRow => {
		// The id when the caller has one: a slot names its holder by id, and a row matched on the label
		// alone would lose the name the moment either word changed.
		const name = slotNameOf(standings, id === undefined ? { label } : { id, label });
		return {
			label,
			...(id === undefined ? {} : { id }),
			...(name === undefined ? {} : { name }),
			line: holdingLine(name ?? label, held.get(labelKey(label)) ?? []),
			silent,
		};
	};
	const here: WhoIsHere = { live: [], quiet: [], gone: [], absent: [] };
	const recorded = new Set(roster.map((record) => labelKey(record.label)));
	for (const record of roster) {
		const state = rosterStateOf(record, now);
		// Only a live peer can be told it is not listening: a quiet or gone record says nothing about a
		// watch, and the flag would be a claim its row cannot support.
		const named = row(record.label, state === "live" && record.watching?.armed === false, record.id);
		if (state === "gone") here.gone.push(named);
		else if (state === "live") here.live.push(named);
		else here.quiet.push(named);
	}
	// The owners the bus holds no record of, as the board knows them: only the ones holding work are
	// worth a row, because an owner holding nothing is history and `formatRound` folds it.
	here.absent = round.owners
		.filter((group) => group.cards.length > 0 && !recorded.has(labelKey(group.label)))
		.map((group) => row(group.label));
	return here;
}

/**
 * The same grouping, from the cards alone: the door `/team who` and this module's suite read.
 *
 * One body with {@link presenceGroups}, so a case that compares the two surfaces against it is
 * comparing both to the grouping they actually print rather than to a restatement of its names.
 */
export function whoIsHere(
	cards: readonly Card[],
	now: number,
	roster: readonly RosterSession[],
	standings: readonly Standing[] = [],
): WhoIsHere {
	const named = cards.map((card) => withLiveOwner(card, roster));
	return presenceGroups(buildRound(named, now), roster, now, standings);
}

/**
 * The line `/team` closes with: `2 of 4 sessions live — /team who lists them`.
 *
 * A count and a door rather than a sentence per state. The old paragraph repeated a session under
 * its state and again under `not listening:` and wrapped into a wall on any narrow terminal, and
 * the part of it a lead acted on — `board reclaim …` for a dead owner's cards — already prints
 * above this line. What is left is the one number a lead cannot read elsewhere: how much of the
 * bus is live, which is who a card can be handed to now.
 */
function presenceTail(here: WhoIsHere, total: number): string {
	return `${here.live.length} of ${plural(total, "session")} live — /team who lists them`;
}
