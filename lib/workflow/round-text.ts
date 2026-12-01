/**
 * The lead's rollup, as the lines a reader gets.
 *
 * Two surfaces want the same sentences: `board`'s tool returns them, because the model's
 * next decision is taken from the counts and the ids, and `team`'s `/team` prints them,
 * because a lead in a terminal should not have to open a browser to see what needs a
 * decision. One text, so the two cannot describe one board differently.
 *
 * It reads the cards, the round, and — when a caller has one — the roster, and never a clock
 * or a store: the group lines are pure and a caller supplies what it already read. The roster
 * is what lets an owner who is only history be stated once instead of once per label, and it
 * is optional because a board works with `session-bus` unloaded.
 *
 * It also carries what a session is holding, because both surfaces that name one say so: the
 * terminal's presence line prints the pair, and the page's teammate row prints its second
 * half beside the label. And it carries the name itself, because a label is a word a record
 * can move: {@link withLiveOwner} resolves a card's owner through the roster's record for its
 * id, so a session that renamed after the write is still one name wherever a card is read.
 */

import { pageSource } from "../core/render.ts";
import { plural } from "../core/text.ts";
import { sameWord } from "../session/who.ts";
import { type Card } from "../board/card.ts";
import { cardRef } from "../board/card.ts";
import type { Verification } from "../board/contract.ts";
import type { TeamState } from "./join.ts";
import type { RoundSummary } from "./round.ts";
import type { DecisionKind } from "./tone.ts";

/** What the fold needs of a roster row: the page's `ViewTeammate` and the bus's record both answer it. */
export interface RosterLabel {
	/** The session's id, when the row carries one: the join's key now that a name may repeat (#925). */
	id?: string;
	label: string;
}

/**
 * The round in one line, for the two surfaces that name it: `/team`'s command description and the
 * guideline that says whose it is.
 *
 * Neither is the round itself — `formatRound` below is — but both name it, and #579 left them
 * stating it in different words. One sentence, so a rename lands in both.
 */
export const LEAD_ROUND = "The lead's round: who is here, and what needs a decision.";

/**
 * One count in the rollup's headline: the words a reader gets, and what they count.
 *
 * `kind` is set on the counts a person acts on — the six groups a card waits on somebody for. The
 * rest (the owners, the feature count, the pool's three parts, the history) are what the board is
 * made of rather than what it asks, so a surface that shows a decision drops every entry without
 * one. The word carries its own number: the headline and the block's collapsed line are one
 * sentence, and a second wording of one count is the drift this table is here to stop.
 */
export interface RoundTally {
	/** The count as a sentence — `1 awaiting approval` — which the headline and the block's line print. */
	word: string;
	/** The group's name without a count, for a heading that carries the ids instead of a number. */
	label: string;
	count: number;
	/** The cards the group holds, in the round's order; empty for the counts that are not a group. */
	cards: readonly Card[];
	kind?: DecisionKind;
}

/**
 * The rollup's counts, in the order a lead reads them.
 *
 * Read by {@link formatRound} for the headline it has always printed and by the board's block for
 * the line the index it draws, so the model's first line and the reader's cannot disagree about one
 * board — including which ids a count is made of.
 */
export function roundTally(cards: readonly Card[], round: RoundSummary): RoundTally[] {
	return [
		{ word: plural(round.owners.length, "owner"), label: "owner", count: round.owners.length, cards: [] },
		{ word: plural(cards.length, "feature"), label: "feature", count: cards.length, cards },
		{
			// The pool's first part, and the only one a claim would be admitted for: a reader who has to
			// choose tonight's work reads this rather than a list it has to filter by contract.
			word: `${round.ready.length} ready`,
			label: "ready",
			count: round.ready.length,
			cards: round.ready,
		},
		{
			word: `${round.unassigned.length} unassigned`,
			label: "unassigned",
			count: round.unassigned.length,
			cards: round.unassigned,
		},
		{ word: `${round.shelved.length} shelved`, label: "shelved", count: round.shelved.length, cards: round.shelved },
		{
			word: `${round.unplanned.length} unplanned`,
			label: "unplanned",
			count: round.unplanned.length,
			cards: round.unplanned,
			kind: "unplanned",
		},
		{
			word: `${round.unapproved.length} awaiting approval`,
			label: "awaiting approval",
			count: round.unapproved.length,
			cards: round.unapproved,
			kind: "approval",
		},
		{
			word: `${round.unreviewed.length} awaiting review`,
			label: "awaiting review",
			count: round.unreviewed.length,
			cards: round.unreviewed,
			kind: "review",
		},
		{
			word: `${round.untold.length} untold`,
			label: "untold",
			count: round.untold.length,
			cards: round.untold,
			kind: "untold",
		},
		{
			// Beside the two queues it overlaps, never instead of them: this is the part a person can
			// clear now, and the other two say how much is owed.
			word: `${round.requested.length} requested`,
			label: "requested",
			count: round.requested.length,
			cards: round.requested,
			kind: "requested",
		},
		{
			word: `${round.blocked.length} blocked`,
			label: "blocked",
			count: round.blocked.length,
			cards: round.blocked,
			kind: "blocked",
		},
		{
			word: `${round.untouched.length} untouched`,
			label: "untouched",
			count: round.untouched.length,
			cards: round.untouched,
			kind: "untouched",
		},
		{ word: doneWord(cards, round), label: "done", count: round.done.length, cards: round.done },
	];
}

/**
 * The history's count, with the two clauses that qualify it.
 *
 * The history is the one count a reader can act on without opening a card: a finished card an open
 * one still waits on stays, so `archivable` is what a sweep would take. It rides on the count it
 * qualifies, and says nothing at all when there is nothing to sweep.
 */
function doneWord(cards: readonly Card[], round: RoundSummary): string {
	const sweepable = round.archivable.length > 0 ? `, ${round.archivable.length} archivable` : "";
	return `${round.done.length} done${byInstruction(cards)}${sweepable}`;
}

/**
 * The rollup: a headline of what a lead decides on, then one line per group.
 *
 * Groups name their cards by id and state, because the ids are what the next action
 * takes, and an empty group is left out rather than drawn empty.
 *
 * `roster` decides which owners are only history: the ones a bus has no record of and that
 * hold nothing are stated in one line, because a label that ever claimed a card stays an
 * owner for good. Without a roster nothing is called absent, which is the honest answer for
 * a machine where the bus has recorded nobody.
 */
export function formatRound(cards: readonly Card[], round: RoundSummary, roster?: readonly RosterLabel[]): string {
	const lines = [roundHeadline(cards, round)];
	// The history is counted as it goes, so its one line can follow the owner lines and the
	// queue can start where a lead actually decides something.
	let history = 0;
	let finished = 0;
	for (const group of round.owners) {
		if (isHistoryOwner(group.id, group.label, group.cards.length, roster)) {
			history += 1;
			finished += group.done.length;
			continue;
		}
		// An owner who finished everything is still listed, with what it finished: the
		// count says which kind of work is left, and an empty list is a legitimate answer.
		// The noun is `cards`, never `live`: the tail two lines below counts the sessions that
		// are live, and one word for both nouns is the message a seat read as a dead session.
		const counts =
			group.done.length > 0
				? `${plural(group.cards.length, "card")}, ${group.done.length} done`
				: plural(group.cards.length, "card");
		const listed = group.cards.map((card) => brief(card)).join(", ");
		lines.push(listed === "" ? `${group.label} (${counts})` : `${group.label} (${counts}): ${listed}`);
	}
	if (history > 0) lines.push(historyLine(history, finished));
	const decisions = formatDecisions(cards, round);
	if (decisions !== "") lines.push(...decisions.split("\n"));
	return lines.join("\n");
}

/**
 * The rollup's headline: the counts in one line, in the order a lead reads them.
 *
 * The first line `formatRound` has always printed, and the team's round prints it too — one body, so
 * the page and `/team` cannot count one board two ways.
 */
export function roundHeadline(cards: readonly Card[], round: RoundSummary): string {
	return roundTally(cards, round)
		.map((entry) => entry.word)
		.join(" · ");
}

/**
 * The groups a lead acts on, one line each, in the order a card waits: ready, then the pool, then the
 * gates, then the lanes.
 *
 * Split from {@link formatRound} for the surface that prints the people first: `/team` lists the team
 * and then these, where the page prints its owners and then these. Both read this one body, so a group
 * added to a lane appears on both or on neither.
 */
export function formatDecisions(cards: readonly Card[], round: RoundSummary): string {
	const lines: string[] = [];
	lines.push(...group("ready", round.ready));
	lines.push(...group("unassigned", round.unassigned));
	// Beside the pool it came out of, and never instead of it: the shelf is a count a reader can
	// act on, so a card set aside is one line away rather than gone.
	lines.push(...group("shelved", round.shelved));
	lines.push(...group("unplanned", round.unplanned));
	lines.push(...group("unapproved", round.unapproved));
	lines.push(...group("unreviewed", round.unreviewed));
	lines.push(...group("untold", round.untold));
	lines.push(...group("requested", round.requested));
	lines.push(...group("blocked", round.blocked, true));
	lines.push(...group("untouched", round.untouched));
	lines.push(...group("done", round.done));
	const dropped = droppedHistory(cards);
	if (dropped !== "") lines.push(dropped);
	return lines.join("\n");
}

/**
 * How many finished cards were closed by instruction, as a clause on the done count.
 *
 * The cards are already in hand, so this is a rule over them rather than a field on
 * `RoundSummary`: the round counts lanes, and how a close was signed is the card's own fact.
 * Empty when nobody overrode a gate, which is every board that never needed to.
 */
function byInstruction(cards: readonly Card[]): string {
	const count = cards.filter((card) => card.lane === "done" && card.review?.byInstruction !== undefined).length;
	return count === 0 ? "" : `, ${count} by instruction`;
}

/**
 * The cards that lost text to the note or lane cap, in one line, or the empty string.
 *
 * A cap is a decision that history is worth less than a bounded file, and it is only honest
 * while a reader is told: the count lives on the card, which is a place nobody looks until
 * they have already decided to open it.
 */
function droppedHistory(cards: readonly Card[]): string {
	const lost: string[] = [];
	for (const card of cards) {
		const parts: string[] = [];
		const notes = card.notesDropped;
		if (notes > 0) parts.push(plural(notes, "note"));
		const lanes = card.logDropped ?? 0;
		if (lanes > 0) parts.push(`${lanes} ${lanes === 1 ? "lane" : "lanes"}`);
		if (parts.length > 0) lost.push(`${cardRef(card.id)} (${parts.join(", ")})`);
	}
	if (lost.length === 0) return "";
	return `dropped history: ${lost.join(", ")} — the card keeps the count, not the text`;
}

/**
 * Whether an owner is only history: the bus has no record of it, and it holds nothing.
 *
 * The Team tab and this text answer one question — which owners a board still has to show —
 * so they ask it here. A label that ever claimed a card stays an owner for good, which is why
 * the set only grows and why it is stated once.
 *
 * `roster` absent is "no bus here", not "no record": a machine that has recorded nobody
 * cannot call an owner absent, and the page says `—` for the same reason.
 */
export function isHistoryOwner(
	id: string | undefined,
	label: string,
	held: number,
	roster: readonly RosterLabel[] | undefined,
): boolean {
	if (roster === undefined || held > 0) return false;
	for (const session of roster) {
		// The id when both sides know one (#925): two sessions may hold one name, so a label match
		// would let a stranger's row keep an owner alive — or hide one the board still shows.
		if (id !== undefined && session.id !== undefined) {
			if (session.id === id) return false;
			continue;
		}
		if (sameWord(session.label, label)) return false;
	}
	return true;
}

/** The same body, as the browser receives it. */
export const HISTORY_OWNER_JS = pageSource(isHistoryOwner);

/**
 * The one line the fold prints: `18 owners with no record · 71 done`.
 *
 * The page's history row and this line are one sentence, so the count of owners and the work
 * they finished read the same on both surfaces.
 */
export function historyLine(owners: number, done: number): string {
	return plural(owners, "owner") + " with no record · " + done + " done";
}

/** The same body, as the browser receives it: it calls `plural`, which the fragment holds. */
export const HISTORY_LINE_JS = pageSource(historyLine);

/**
 * What a sign's run was, as one clause: ``· ran `bun run check` in the checkout (exit 0, main @ 3ccd9cda)``.
 *
 * Three surfaces print it — the transcript's card, the person's `/board sign` line, and the page's
 * dialog — and all three read the one record, so the sentence is here rather than a third time
 * beside the third printer. `checkout` replaces the path it was derived from: the checkout is the
 * tree everybody knows, while a worktree keeps its path, because that is the tree a reviewer has to
 * enter to reproduce a red. A record written before the tree was named has neither, and reads
 * exactly as it did.
 *
 * The repository's size gate rides at the end **only when it was skipped** (#481): a gate that did not
 * run is a fact the sign owes its reader, while `ran` is the answer in every repository that keeps the
 * gates — a constant segment trains a reader to skip the one that carries news.
 *
 * Its source crosses as `RAN_CLAUSE_JS`, so a spliced body may spell none of `.replace`'s
 * replacement patterns.
 */
export function ranClause(run: Verification | undefined): string {
	if (run === undefined) return "";
	const where = run.checkout === true ? " in the checkout" : run.root === undefined ? "" : " in " + run.root;
	const tree = run.branch === undefined ? run.sha : run.branch + (run.sha === undefined ? "" : " @ " + run.sha);
	const facts = "exit " + run.exit + (tree === undefined ? "" : ", " + tree);
	const gates =
		run.sizeGates === undefined || !("skipped" in run.sizeGates)
			? ""
			: " · size gates: skipped (" + run.sizeGates.skipped + ")";
	// The landing's warning, and the reason it is here rather than in a sentence of its own: this is the
	// one clause every surface prints, so a sync owed costs the holder nothing to discover. The base's
	// own name is printed, because it is whatever the remote calls it, and nothing here calls a helper
	// the page's splice does not carry. `clean` is the fact that decides *which* sync: the landing
	// merges these two trees with `--no-ff`, so a clean answer is the proof a tidy sync would fetch, and
	// the act it forbids is the sync after the sign; a conflict is the one sync worth taking first
	// (card #1073).
	const moved =
		run.behind === undefined
			? ""
			: " · " +
				run.behind.base +
				" moved to " +
				run.behind.sha +
				(run.clean === true
					? ", and merges clean: land reconciles it, so do not sync after the sign"
					: run.clean === false
						? ", and does not merge clean: sync before the sign, then present again"
						: ": sync before the merge, or the sign names a tree the landing will not reproduce");
	return " · ran `" + run.cmd + "`" + where + " (" + facts + ")" + gates + moved;
}

/** The same body, as the browser receives it: one wording for what ran, on both surfaces. */
export const RAN_CLAUSE_JS = pageSource(ranClause);

/**
 * The merge a review became, in the phrase the signature line carries.
 *
 * One body for the person's `/board sign` line: two surfaces that each spell a landing will spell
 * it differently the first day one of them gains a case, and the page's dialog names the merge as a
 * rung of its own rather than as a clause under a sign. Empty for a card closed by instruction,
 * which has no landing to name.
 */
export function landedClause(landed: { sha: string } | undefined): string {
	return landed === undefined ? "" : " · landed " + landed.sha.slice(0, 7);
}

/**
 * What a session is holding, in one phrase: `#162 plan`, `#162 plan +2`, or `idle`.
 *
 * The first card is named because an id and a lane are what the next verb takes, and the rest
 * are counted rather than listed: a roster row is one line, and a session holding four cards
 * should not push the other teammates off it. `idle` is the holding that is no card — the
 * fact a presence line could not say before, and the one a lead reads to tell "here and busy"
 * from "here and free".
 *
 * The `#` is inlined rather than taken from `cardRef`: the page's bundle carries this body as
 * `HOLDING_OF_JS`, and a call it could not resolve would be a served script that does not run.
 */
export function holdingOf(cards: readonly Card[]): string {
	const [first] = cards;
	if (first === undefined) return "idle";
	const brief = "#" + first.id + " " + first.lane;
	return cards.length === 1 ? brief : brief + " +" + (cards.length - 1);
}

/** The same body, as the browser receives it. */
export const HOLDING_OF_JS = pageSource(holdingOf);

/**
 * The pair: `helen — #162 plan`.
 *
 * The label and its holding are one sentence, so a reader never matches a name in one column
 * to a count in another. The page draws the label in its own element and prints
 * {@link holdingOf} beside it, which reads the same way and keeps the name a heading.
 */
export function holdingLine(label: string, cards: readonly Card[]): string {
	return label + " — " + holdingOf(cards);
}

/** What naming an owner reads of a roster row: the id a card records, and the words it answers by. */
export interface RosterName {
	id: string;
	label: string;
	/**
	 * The team's word for this session, when its record carries one (`session-teammate.ts`).
	 *
	 * Optional because most sessions never take a name: a listing reads it off the row it already has,
	 * and absent is the answer rather than a guess — a caller with no name prints the id's tail.
	 */
	name?: string;
}

/**
 * The label a card's owner answers to now, or the one the card kept when no record names its id.
 *
 * A card records the name its holder answered to when the write was made, and that name can stop
 * being true: `/team join <label>` and a rename in Pi both move the bus record and
 * touch no card. The id cannot move — it is what `holds` compares first, and what a sign is
 * addressed by — so the id is the identity and the label is the word a reader sees.
 *
 * The team's word wins over the record's when the caller supplied one: since #1077 a record's label is
 * its title or its id verbatim, so the record alone prints `my-pi-agent-51d173` where the team calls
 * the session `kate` (#1083). A caller that read no slots leaves `name` out and gets what it always got.
 */
export function liveLabelOf(owner: { id?: string; label: string }, roster?: readonly RosterName[]): string {
	if (roster === undefined || owner.id === undefined) return owner.label;
	const record = roster.find((session) => session.id === owner.id);
	return record === undefined ? owner.label : (record.name ?? record.label);
}

/**
 * `card` as a reader should see it: its owner named by the roster, and the very same card when
 * that name already agrees — identity rather than a copy in the ordinary case, because a listing
 * maps every card it shows and almost none of them were renamed.
 *
 * Deliberately not a write: a rename would rewrite every card a session holds, race whoever else
 * is writing, and still never reach a finished one. The card file stays the record of what the
 * write knew; the reader's copy carries the name.
 */
export function withLiveOwner<T extends Card>(card: T, roster?: readonly RosterName[]): T {
	const owner = card.owner;
	if (owner === undefined) return card;
	const label = liveLabelOf(owner, roster);
	return label === owner.label ? card : { ...card, owner: { ...owner, label } };
}

/**
 * `#4 execute`, the brief a rollup group needs.
 *
 * The lane only: the group's heading is what says which gate the card owes — and it says it in
 * the same words the transcript's row prints, because both read `gateOf`.
 */
function brief(card: Card): string {
	return `${cardRef(card.id)} ${card.lane}`;
}

/** One rollup group, or nothing when it is empty. */
function group(label: string, cards: readonly Card[], withReason = false): string[] {
	if (cards.length === 0) return [];
	const items = cards.map((card) => (withReason ? blockedBrief(card) : brief(card)));
	return [`${label} (${cards.length}): ${items.join(", ")}`];
}

/** A blocked card names the note that explains it, if there is one. */
function blockedBrief(card: Card): string {
	const last = card.notes.at(-1);
	return `${brief(card)}${last === undefined ? "" : ` — ${last.text}`}`;
}

/**
 * What a team state is, in the words both doors print.
 *
 * One state, one name. A session is on the team as some label, and mail either reaches it now or
 * waits — and `/board`'s line and `/team join`'s said so differently, `listening` and `listening for
 * handoffs`, which reads like a second kind of listening rather than the watch underneath. A record
 * that does not say which is left unsaid: the name alone, never an accusation.
 *
 * Here rather than in `join.ts` because this is the module of the words both surfaces print, and
 * because both entries already load it: a phrase is not worth a module of its own on the
 * registration path.
 */
export function teamPhrase(state: TeamState): string {
	if ("error" in state) return `no team (${state.error})`;
	const named = state.name === undefined ? "on the team" : `on the team as ${state.name}`;
	return state.listening === undefined ? named : `${named}, ${state.listening ? "listening" : "not listening"}`;
}
