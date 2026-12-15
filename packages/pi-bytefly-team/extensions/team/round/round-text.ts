/**
 * The lead's rollup, as the lines a reader gets.
 *
 * Two surfaces want the same sentences: `board`'s tool returns them, because the model's
 * next decision is taken from the counts and the ids, and `team`'s `/team` prints them,
 * because a lead in a terminal should not have to open a browser to see what needs a
 * decision. One text, so the two cannot describe one board differently — and one number,
 * `refs`: the read is a report and prints every id, `/team` is a screen and prints
 * {@link SCREEN_REFS} of a queue before `+N more`. The counts, their order and their words
 * are the same on both.
 *
 * It reads the cards, the round, and — when a caller has one — the roster, and never a clock
 * or a store: the group lines are pure and a caller supplies what it already read. The roster
 * is what says whether an owner is a session at all, which is why a group holding nothing is
 * left out rather than listed, and it is optional because a board works with `session-bus`
 * unloaded.
 *
 * It also carries what a session is holding, because both surfaces that name one say so: the
 * terminal's presence line prints the pair, and the page's teammate row prints its second
 * half beside the label. And it carries the name itself, because a label is a word a record
 * can move: {@link withLiveOwner} resolves a card's owner through the roster's record for its
 * id, so a session that renamed after the write is still one name wherever a card is read.
 */

import { clipText, pageSource, plural } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { recordOf } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import { type Card, CLOSE_BY_INSTRUCTION } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { cardRef } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import type { Verification } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import type { DecisionKind, RoundSummary } from "../board/round.ts";
import type { TeamState } from "../roster/who.ts";

/** What the skip needs of a roster row: the page's `ViewTeammate` and the bus's record both answer it. */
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
 * Groups name their cards by id and state, because the ids are what the next action takes, and an
 * empty group is left out rather than drawn empty — including an owner the bus holds no record for
 * and that holds no open card, which is nobody's row.
 *
 * `roster` is what says whether an owner is a session at all; without one nothing is called absent,
 * which is the honest answer for a machine where the bus has recorded nobody.
 */
export function formatRound(cards: readonly Card[], round: RoundSummary, roster?: readonly RosterLabel[]): string {
	// The rows the block names, and the headline with them: a count of owners a reader cannot find a
	// line for is the fold's arithmetic without its sentence.
	const owners = round.owners.filter((group) => !(group.cards.length === 0 && noRecordOf(group, roster)));
	const lines = [roundHeadline(cards, { ...round, owners })];
	for (const group of owners) {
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
	const decisions = formatDecisions(round);
	if (decisions !== "") lines.push(...decisions.split("\n"));
	const history = historyLines(cards, round);
	if (history !== "") lines.push(...history.split("\n"));
	return lines.join("\n");
}

/**
 * The rollup's headline: the counts in one line, in the order a lead reads them.
 *
 * The first line `formatRound` has always printed: the report's own summary, and the tally's words in
 * the round's order. `/team` no longer prints it — once every queue is one bounded line the screen
 * already carries the counts it acts on, and `0 shelved · 0 blocked` is a column saying nothing —
 * so a count on the screen is one a queue line above it owns.
 */
export function roundHeadline(cards: readonly Card[], round: RoundSummary): string {
	return roundTally(cards, round)
		.map((entry) => entry.word)
		.join(" · ");
}

/**
 * How many refs a screen prints before the rest are one count.
 *
 * A queue exists to be pulled from, so it needs ids — but only a lineful: eight refs of `#1234, ` is
 * about 56 columns, and a heading like `unassigned (23): ` about 17 more, so the line lands inside a
 * 100-column terminal without wrapping. A count rather than a column budget because the printer has no
 * terminal, and a width would truncate mid-id, which reads worse than a count. The read takes no budget.
 */
export const SCREEN_REFS = 8;

/**
 * How long the block a card waits on may read, on a line a screen prints.
 *
 * The record already bounds the sentence (`MAX_WAITING`, one line of 200 characters), which is room a
 * card face has and a queue line does not: {@link SCREEN_REFS} refs carrying 200 characters each is not
 * a line any terminal shows. The read passes no budget — a report is read once and a round is scanned —
 * the same split `droppedHistory` makes with its `refs`.
 */
const MAX_BLOCKED_CLAUSE = 60;

/**
 * The groups a lead acts on, one line each, in the order a card waits: ready, then the pool, then the
 * gates, then the lanes.
 *
 * Split from {@link formatRound} for the surface that prints the people first: `/team` lists the team
 * and then these, where the page prints its owners and then these. Both read this one body, so a group
 * added to a lane appears on both or on neither. `refs` is how many ids a line keeps: unbounded for the
 * read, {@link SCREEN_REFS} for the screen.
 */
export function formatDecisions(round: RoundSummary, refs = Number.POSITIVE_INFINITY): string {
	const lines: string[] = [];
	lines.push(...group("ready", round.ready, refs));
	lines.push(...group("unassigned", round.unassigned, refs));
	// Beside the pool it came out of, and never instead of it: the shelf is a count a reader can
	// act on, so a card set aside is one line away rather than gone.
	lines.push(...group("shelved", round.shelved, refs));
	lines.push(...group("unplanned", round.unplanned, refs));
	lines.push(...group("unapproved", round.unapproved, refs));
	lines.push(...group("unreviewed", round.unreviewed, refs));
	// The one group a card reaches from two lanes, so this is where a ref keeps its lane word.
	lines.push(...group("untold", round.untold, refs));
	lines.push(...group("requested", round.requested, refs));
	// The group whose ref carries what the card waits on, because a park is the one lane whose reason is
	// a decision somebody else takes: the read takes the record's whole sentence, a screen a clause.
	lines.push(...group("blocked", round.blocked, refs, Number.isFinite(refs) ? MAX_BLOCKED_CLAUSE : Infinity));
	lines.push(...group("untouched", round.untouched, refs));
	return lines.join("\n");
}

/**
 * The history, as a count and — for the cards that lost text — the one list the rollup alone keeps.
 *
 * `done` is a count and never a list: a finished card has surfaces of its own (`board read lane: done`,
 * the page), so ids are the one thing its line does not need. The dropped-history clause is the
 * opposite case, and the reason this is a body rather than a deletion: a cap on a card's notes is a
 * decision nobody reads where it is kept, so the refs stay and the budget bounds them instead.
 */
export function historyLines(cards: readonly Card[], round: RoundSummary, refs = Number.POSITIVE_INFINITY): string {
	const lines: string[] = [];
	if (round.done.length > 0) lines.push(doneWord(cards, round));
	const dropped = droppedHistory(cards, refs);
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
/**
 * The cards that lost text to the note or lane cap, in one line, or the empty string.
 *
 * A cap is a decision that history is worth less than a bounded file, and it is only honest
 * while a reader is told: the count lives on the card, which is a place nobody looks until
 * they have already decided to open it. So the refs stay and `refs` bounds them — the
 * breakdown of what each lost is the card's own line's, which already prints it.
 */
function droppedHistory(cards: readonly Card[], refs: number): string {
	const lost = cards
		.filter((card) => (card.notesDropped ?? 0) > 0 || (card.logDropped ?? 0) > 0)
		.map((card) => cardRef(card.id));
	if (lost.length === 0) return "";
	const shown = lost.slice(0, refs);
	const left = lost.length - shown.length;
	const listed = left > 0 ? `${shown.join(", ")}, +${left} more` : shown.join(", ");
	// The screen prints the index; the report prints the why beside it. Eight refs is about 60 columns and
	// that sentence another 40, which is the whole of a screen line's budget.
	const why = Number.isFinite(refs) ? "" : " — the card keeps the count, not the text";
	return `dropped history: ${listed}${why}`;
}

/**
 * Whether the bus holds no record for an owner: the one question every surface asks before it draws
 * one, and the reason a group holding nothing has no row.
 *
 * `roster` absent is "no bus here", not "no record" — a machine that has recorded nobody cannot call
 * an owner absent. The walk is the floor's `recordOf`, so an id answers before a word and a label a
 * different session took cannot stand in.
 */
export function noRecordOf(owner: RosterLabel, roster: readonly RosterLabel[] | undefined): boolean {
	return roster !== undefined && recordOf(roster, owner) === undefined;
}
/**
 * What a sign's run was, as one clause: ``· `bun run check` passed in the checkout (main @ 3ccd9cda)``.
 *
 * Three surfaces print it — the transcript's card, the person's `/board sign` line, and the page's
 * dialog — and all three read the one record, so the sentence is here rather than a third time
 * beside the third printer. The verdict is a word (`passed`, or `failed (exit N)`) rather than an
 * exit code, and the commit is its short form, as `landedClause` prints it. `checkout` replaces the
 * path it was derived from: the checkout is the tree everybody knows, while a worktree shortens to
 * its `.pi/worktrees/<name>` path — the name a reviewer types to enter it — and keeps the branch.
 * A record written before the tree was named has neither, and prints its path and short commit.
 *
 * The repository's size gate rides at the end **only when it was skipped** (#481): a gate that did not
 * run is a fact the sign owes its reader, while `passed` is the answer in every repository that keeps
 * the gates — a constant segment trains a reader to skip the one that carries news.
 *
 * Its source crosses as `RAN_CLAUSE_JS`, so a spliced body may spell none of `.replace`'s
 * replacement patterns.
 */
export function ranClause(run: Verification | undefined): string {
	if (run === undefined) return "";
	const marker = "/.pi/worktrees/";
	const cut = run.root === undefined ? -1 : run.root.indexOf(marker);
	const place = run.root === undefined || cut < 0 ? run.root : ".pi/worktrees/" + run.root.slice(cut + marker.length);
	const where = run.checkout === true ? " in the checkout" : place === undefined ? "" : " in " + place;
	const sha = run.sha === undefined ? undefined : run.sha.slice(0, 7);
	const tree = run.branch === undefined ? sha : run.branch + (sha === undefined ? "" : " @ " + sha);
	const verdict = run.exit === 0 ? "passed" : "failed (exit " + run.exit + ")";
	const atTree = tree === undefined ? "" : " (" + tree + ")";
	const gates =
		run.sizeGates === undefined || !("skipped" in run.sizeGates)
			? ""
			: " · size gates: skipped (" + run.sizeGates.skipped + ")";
	// The landing's warning, and the reason it is here rather than in a sentence of its own: this is the
	// one clause every surface prints, so a sync owed costs the holder nothing to discover. The base's
	// own name is printed, because it is whatever the remote calls it, and nothing here calls a helper
	// the page's splice does not carry. `clean` is the fact that decides *which* sync: `landCard` refuses
	// a trunk past the sign (`baseMovedPast`), so a clean answer is no licence to land as signed — the
	// accepted recipe is one merge on the branch, the gate on it, then a fresh spot-check and sign. A
	// conflict is the one sync worth taking first (card #1073).
	const moved =
		run.behind === undefined
			? ""
			: " · " +
				run.behind.base +
				" moved to " +
				run.behind.sha +
				(run.clean === true
					? ", and merges clean: merge `" +
						run.behind.base +
						"` into the branch, run `" +
						run.cmd +
						"` on that merge, then `card resign` and `card present` to sign it"
					: run.clean === false
						? ", and does not merge clean: sync before the sign, then present again"
						: ": sync before the merge, or the sign names a tree the landing will not reproduce");
	return " · `" + run.cmd + "` " + verdict + where + atTree + gates + moved;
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
	return landed === undefined || landed.sha === CLOSE_BY_INSTRUCTION ? "" : " · landed " + landed.sha.slice(0, 7);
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

/** One rollup group, or nothing when it is empty: its refs, capped at `refs`. */
function group(label: string, cards: readonly Card[], refs: number, block?: number): string[] {
	if (cards.length === 0) return [];
	return [`${label} (${cards.length}): ${refsOf(cards, refs, block)}`];
}

/**
 * A group's refs: bare ids, the lane on each only when the cards disagree about it, and `+N more` past
 * the budget.
 *
 * The lane rides a ref when a reader cannot infer it from the heading, which is one group (`untold`, a
 * card reached from two lanes) — so five single-lane queues lose a word that said the heading twice.
 * Not `namesOf`: that one is three, for prose about people, and this is a queue a verb is pulled from.
 */
function refsOf(cards: readonly Card[], refs: number, block: number | undefined): string {
	const lanes = new Set(cards.map((card) => card.lane));
	const shown = cards.slice(0, refs).map((card) => briefOf(card, lanes.size > 1, block));
	const left = cards.length - shown.length;
	return left > 0 ? `${shown.join(", ")} +${left} more` : shown.join(", ");
}

/**
 * One ref as a group prints it: `#4`, or `#4 done` where the heading cannot say the lane — beside the
 * block it waits on, in the words the card face prints, when the group is the lane of parks.
 *
 * The sentence is `reasonFor`'s, the one body the page, the dialog and the lead's queue read, so a park
 * cannot read one way on the page and another in the round (#1327). A card's note is its history and is
 * printed by `card show` alone; this line is the record's block, and a record with none says so.
 */
function briefOf(card: Card, lane: boolean, block: number | undefined): string {
	const brief = lane ? `${cardRef(card.id)} ${card.lane}` : cardRef(card.id);
	if (block === undefined) return brief;
	const why = heldSentence(card);
	return why === undefined ? brief : `${brief} — ${clipText(why, block)}`;
}

/**
 * What a blocked card waits on, in one sentence: who holds it, whether a person's hand is the brake,
 * and the record's own reason.
 *
 * One body, because two surfaces print it: the card face, through `reasonFor`, and the round, which
 * names each blocked ref. A park that read one way on the page and another in the round is the drift
 * card 1327 exists to stop. The record bounds the sentence (`MAX_WAITING`), and the round bounds it
 * again for a screen. Absent when the card records no block at all, which is a file somebody edited
 * rather than a state this build makes.
 */
export function heldSentence(card: Card): string | undefined {
	const waiting = card.waiting;
	if (waiting === undefined) return undefined;
	const held = waiting.person === true ? "a person" : "a session";
	return `held by ${waiting.by} (${held}): ${waiting.why}`;
}

/** The same body, as the browser receives it: one wording for the card face and the round. */
export const HELD_SENTENCE_JS = pageSource(heldSentence);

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
