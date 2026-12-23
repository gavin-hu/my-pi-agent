/**
 * The model-facing text for one card or one listing.
 *
 * Text is the model's channel, so it carries the facts a next decision needs — the
 * id, the lane, who holds it, what it still owes, how urgent it is, and what it
 * waits for — and the renderer carries the styling. Ages and sizes stay out: a note is
 * read for what it says, and the page is where "3m ago" belongs.
 *
 * `board` is optional because a single card's answer sometimes comes without the rest
 * of the board: the ids are still named, and only the lane of each dependency is lost.
 * The rollup's text is `lib/record/workflow/round-text.ts`, because `team` prints it too.
 */

import { type Card, CLOSE_BY_INSTRUCTION, dependsOf } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { cardRef } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { DEFAULT_PRIORITY, priorityOf } from "@gavin-hu/pi-bytefly/lib/record/board/mark.ts";
import { LANES, type Lane, type Waiting } from "@gavin-hu/pi-bytefly/lib/record/board/lane.ts";
import { type SignRecord, speaks } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { CONTRACT_LINE_OWED } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { gateOf } from "../board/round.ts";
import { terminal } from "@gavin-hu/pi-bytefly/lib/record/board/lane.ts";
import { GATE_WORD, LANE_WORDS } from "./tone.ts";
import { type BoardIndex, cardRefs, lanesText, openDependentsOf } from "../board/links.ts";
import { skippedText } from "./skipped.ts";
import type { Skip } from "@gavin-hu/pi-bytefly/lib/record/board/mark.ts";
import { ageWords, formatAge, plural, sanitizeLine, shortenPath } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { clip } from "@gavin-hu/pi-bytefly/lib/surface/tui/fit.ts";

import { ranClause } from "../round/round-text.ts";
import type { RepoState } from "@gavin-hu/pi-bytefly/lib/host/git/read.ts";

/**
 * What a claim adds to the card: the next step, in the order its resulting lane enforces.
 *
 * A claim is the one call that commits a session to a card, and the board will not record
 * that card's plan until one exists — so the call that opens the work is the one place the
 * order has to be said. A card an approval already speaks for lands in `execute` and owes the
 * spot-check instead. It is a line of the transcript, not a field: nothing reads it back.
 */
export function claimNext(card: Pick<Card, "lane">): string {
	return card.lane === "execute"
		? "  next: `card present` for the spot-check the merge needs"
		: "  next: design it in plan mode, `plan` action `write`, `plan` action `present` for the plan's approval (not `card present`), then `contract` with the path `write` returned";
}

/**
 * What the tree a session works in adds to a claim when it is not the tree a card's branch wants.
 *
 * The worktree and unborn preconditions are named here, where a card is taken, rather than met at the
 * review or the landing after the work was done in the main checkout or in a repository with no commit.
 * `undefined` is the ordinary answer for a linked worktree in a commit-bearing repository.
 */
export function claimTreeNote(state: Pick<RepoState, "kind" | "inWorktree">): string | undefined {
	if (state.kind === "unborn") return "  tree: no commit yet — `git commit` before `worktree enter` or a landing";
	if (state.kind === "repo" && state.inWorktree !== true)
		return "  tree: main checkout — `worktree enter <name>` before executing so the card lands from its own branch";
	return undefined;
}

/**
 * One card: the headline, then the state a reader needs in order to act on it.
 *
 * `planGone` is the one fact a read can have and a card cannot say: the caller stat'ed the plan it
 * recorded, and the line that names the file is where a reader acts on it.
 */
export function formatCard(card: Card, board?: BoardIndex, now?: number, planGone = false): string {
	return [`${cardRef(card.id)} ${card.lane} · ${card.title}`, ...detailLines(card, board, now, planGone)].join("\n");
}

/**
 * What a listing cannot show, and therefore has to say.
 *
 * A footnote is the difference between a listing and the board: an omission nobody
 * accounted for reads as a smaller board — or as history that was deleted.
 */
export interface ListingNotes {
	/** Finished cards the board holds that a lane-less listing left out. */
	hiddenDone: number;
	/** Cards set aside in the archive, which no board read opens. */
	archived: number;
	/** Card files this build could not read. */
	skipped: readonly Skip[];
	/**
	 * Whether a filter made this a slice rather than the board.
	 *
	 * An empty slice is the reader's own question answered with nothing, which is not the same
	 * statement as a board with no cards — the page draws the two apart for the same reason.
	 */
	narrowed?: boolean;
}

/**
 * What an empty listing says: the board's own state, or the reader's filter answered with nothing.
 *
 * Exported because the screen is a second body and the four sentences are the one thing it must
 * not word again: a reader who narrowed the board and a reader whose board is empty are two facts.
 */
export function emptyListing(notes: ListingNotes): string {
	if (notes.narrowed === true) {
		// A filter can be answered with nothing by the lane rule rather than by the query: a
		// card that matched and was left out because it is finished is not a card that did not
		// match, and "No cards match." beside the hidden count below contradicted it.
		return notes.hiddenDone > 0 ? "No open cards match." : "No cards match.";
	}
	// Only a board holding nothing at all is empty: a finished card, one set aside, or a file this
	// build refused is still on it, and the notes under this line account for each.
	const nothing = notes.hiddenDone === 0 && notes.archived === 0 && notes.skipped.length === 0;
	return nothing ? "The board is empty." : "No open cards.";
}

/**
 * A board's listing: the cards, then the footnotes a reader cannot see.
 *
 * One body, because the footnotes belong to the listing: a card file this build cannot
 * read, the finished cards a plain listing left out, and the cards an `archive` set aside.
 */
export function formatBoard(shown: readonly Card[], notes: ListingNotes): string {
	const lines = shown.length === 0 ? [emptyListing(notes)] : shown.map(listLine);
	// A finished card is history rather than work, so a listing that names no lane leaves
	// them out; the count is what keeps the omission from reading as a smaller board.
	if (notes.hiddenDone > 0) {
		const them = notes.hiddenDone === 1 ? "it" : "them";
		lines.push(`${plural(notes.hiddenDone, "done card")} hidden; pass lane: "done" to read ${them}.`);
	}
	for (const note of [archiveNote(notes.archived), skippedText(notes.skipped)]) {
		if (note !== "") lines.push(note);
	}
	return lines.join("\n");
}

/**
 * The columns a screen's body is drawn to: Pi's transcript at 80, less the two columns a notify's
 * own padding takes.
 *
 * A constant rather than a width, because this body is a string handed to `notify` and no width
 * reaches it. That is why a row loses its tail to `…` instead of wrapping: a wrapped row starts at
 * column 0, where it reads as the next card. `SCREEN_REFS` in `round-text.ts` is the same kind of
 * number, with the same reason.
 */
const SCREEN_WIDTH = 78;

/**
 * The body rows a screen draws before the rest is one count.
 *
 * The same budget `/team` spends (`MAX_ROUND_LINES`), because the two doors print one board and a
 * reader should not have to learn two folds. A lane heading spends one of them.
 */
export const SCREEN_ROWS = 12;

/** How much of a park's sentence a row keeps: the read takes the record's own, a screen a clause. */
const SCREEN_BLOCK = 40;

/** One lane's heading: the word the page prints, and how many cards the lane holds. */
function screenHead(lane: Lane, count: number): string {
	return `${LANE_WORDS[lane].label} · ${count}`;
}

/**
 * One card as a screen prints it: its number, who holds it, what it owes — then the title in what
 * is left of the row.
 *
 * The title is last on purpose. It is the one unbounded field, so it is the field a narrow terminal
 * may lose, while the id and the verdict stay where the next verb takes them. Every other field is
 * the listing's own (`listLine`'s facts), sanitized here because this boundary reaches a person's
 * terminal rather than a model's read: a title carrying a newline would be a row that is two.
 */
function screenRow(card: Card): string {
	const facts: string[] = [card.owner === undefined ? "unassigned" : sanitizeLine(card.owner.label)];
	if (priorityOf(card) !== DEFAULT_PRIORITY) facts.push(priorityOf(card));
	const gate = gateOf(card);
	if (gate !== undefined) facts.push(GATE_WORD[gate]);
	if (dependsOf(card).length > 0) facts.push(`waits on ${cardRefs(dependsOf(card))}`);
	if (card.lane === "blocked" && card.waiting !== undefined)
		facts.push(`blocked: ${clip(sanitizeLine(blockText(card.waiting)), SCREEN_BLOCK)}`);
	if (card.owner === undefined && card.waiting !== undefined)
		facts.push(`shelved: ${clip(sanitizeLine(card.waiting.why), SCREEN_BLOCK)}`);
	return clip(`  ${cardRef(card.id)} ${facts.join(" · ")} · ${sanitizeLine(card.title)}`, SCREEN_WIDTH);
}

/**
 * A screen's footnotes: the omissions the report accounts for, each naming this door's remedy.
 *
 * `pass lane: "done"` and `archived: true` are a tool call's fields, which nobody types at a
 * keyboard — so the same two facts end in `/board open` here. One fact, two doors, two ways out,
 * which is why the sentences sit beside `archiveNote` rather than inside it.
 */
function screenNotes(notes: ListingNotes): string[] {
	const lines: string[] = [];
	if (notes.hiddenDone > 0) lines.push(`${plural(notes.hiddenDone, "done card")} hidden — /board open draws them too.`);
	if (notes.archived > 0)
		lines.push(`${plural(notes.archived, "card")} set aside in the archive — /board open reads it.`);
	const unreadable = skippedText(notes.skipped);
	if (unreadable !== "") lines.push(unreadable);
	return lines;
}

/**
 * The board as a screen: one heading per lane, one row per card, one fold.
 *
 * This is the body bare `/board` prints, and it is a second body beside `formatBoard` on purpose:
 * the report is the model's read and names every card in full, while a screen is scanned by a
 * person who then opens one. The lanes are `LANES`' order — the one the page, the rollup and the
 * transcript already read — so a lane cannot be drawn in a house order of its own, and `done` is
 * left out because a finished card is history the footnotes count.
 *
 * Bounded by construction: a heading earns its row only when one of its cards can follow it, the
 * body stops at `SCREEN_ROWS`, and what is left is one line naming where the rest is drawn.
 */
export function formatBoardScreen(shown: readonly Card[], notes: ListingNotes): string {
	if (shown.length === 0) return [emptyListing(notes), ...screenNotes(notes)].join("\n");
	const lines: string[] = [];
	let drawn = 0;
	for (const lane of LANES) {
		// A finished card is history the footnotes count, and the report already has a `done` lane for
		// whoever asks for one; a screen spends its rows on work.
		if (lane === "done") continue;
		const cards = shown.filter((card) => card.lane === lane);
		// A heading with no row left under it is a word about nothing: the fold counts those cards.
		if (cards.length === 0 || lines.length + 2 > SCREEN_ROWS) continue;
		lines.push(screenHead(lane, cards.length));
		for (const card of cards) {
			if (lines.length >= SCREEN_ROWS) break;
			lines.push(screenRow(card));
			drawn += 1;
		}
	}
	const left = shown.length - drawn;
	if (left > 0) {
		// The row that reached the budget makes way for the count, so the body keeps its height:
		// a fold that grows the screen is a budget that does not hold.
		lines.pop();
		lines.push(`… ${plural(left + 1, "card")} more — /board open draws the whole board`);
	}
	lines.push(...screenNotes(notes));
	return lines.join("\n");
}

/**
 * The archive's listing: what is set aside, and the files there this build refused.
 *
 * The archive is read on request only, so this has no lane footnote of its own — every
 * card in the pile is finished, and a `done` lane would be a second way to say it.
 */
export function formatArchive(shown: readonly Card[], skipped: readonly Skip[]): string {
	const lines = shown.length === 0 ? ["The archive is empty."] : shown.map(listLine);
	const unreadable = skippedText(skipped);
	if (unreadable !== "") lines.push(unreadable);
	return lines.join("\n");
}

/**
 * The one sentence a board listing adds so its archive is not mistaken for deleted history.
 *
 * Empty when nothing is set aside, so the ordinary board says nothing new.
 */
export function archiveNote(count: number): string {
	if (count === 0) return "";
	return `${plural(count, "card")} ${count === 1 ? "is" : "are"} set aside in the archive; pass archived: true to read ${count === 1 ? "it" : "them"}.`;
}

/** The dropped id, which is the only thing left of the card. */
export function formatDropped(id: string): string {
	return `${cardRef(id)} dropped, with its notes.`;
}

/**
 * The ids an archive set aside, and how to read them again.
 *
 * A move has to name the way back or it reads like a deletion: the card is out of the
 * board and its notes and plan are still in its file.
 */
export function formatArchived(ids: readonly string[]): string {
	const theirs = ids.length === 1 ? "its" : "their";
	return `${plural(ids.length, "card")} archived: ${cardRefs(ids)} — out of the board, ${theirs} notes and plan still readable with archived: true.`;
}

/**
 * ` · not told` on a sign whose message was never settled, for a card that can still be told.
 *
 * A gate that is open and an owner who never heard is the state a reader has to catch, so the block
 * says it. A finished card draws nothing: every sign written before the field existed has no record
 * of its message, and calling a closed card's sign "not told" would be a fact about the migration
 * rather than about the card.
 */
function notTold(sign: SignRecord | undefined, card: Card): string {
	return sign !== undefined && sign.told === undefined && card.lane !== "done" ? " · not told" : "";
}

/**
 * ` · the wording changed` on a sign the card has outgrown.
 *
 * A sign is a judgement about one promise, so the line that prints its name prints the one still
 * speaking: a re-planned contract keeps the record (`mergedContract`) and the old name would read
 * as a live signature the gate then refuses (#1532). The history is kept and the signature is not
 * claimed — the alternative, hiding the name, would lose the fact that anybody signed at all.
 */
function staleMark(record: SignRecord | undefined, current: SignRecord | undefined): string {
	return record !== undefined && current === undefined ? " · the wording changed" : "";
}

/**
 * ` · not told` on a handoff whose message the bus never took.
 *
 * The same fact as a sign's, read off the ownership record instead: present `handoff` is what says a
 * message was owed, so a claim draws nothing, and a released card carries neither because the owner
 * it lived on is gone. A finished card says nothing, for the reason a sign's does not.
 */
function unresolvedMark(card: Card): string {
	return card.owner?.handoff?.unresolved === true && card.lane !== "done" ? " · unresolved" : "";
}

/** ` · not told` on a handoff whose message the bus never took. */
function handoffNotTold(card: Card): string {
	const handoff = card.owner?.handoff;
	return handoff !== undefined && handoff.told === undefined && card.lane !== "done" ? " · not told" : "";
}

/** A park as one line: the sentence saying why. */
export function blockText(waiting: Waiting): string {
	return waiting.why;
}

/**
 * The shelf's bound, as a clause on its own line: how long is left, or that the moment has passed.
 *
 * The board has no janitor, so an expired shelf changes nothing — the card waits exactly where it
 * is, and this sentence is the whole effect a wake date has. `formatAge` takes the earlier moment
 * first, so the remaining width is the age of now measured from the bound.
 */
function untilClause(until: number | undefined, now: number | undefined): string {
	if (until === undefined || now === undefined) return "";
	if (until <= now) return " · its date has passed";
	const left = formatAge(until, now);
	return left === "now" ? " · due any moment" : ` · due in ${left}`;
}

/** A one-line listing: the id, the lane, the title, who holds it, and what it owes. */
function listLine(card: Card): string {
	const holder = card.owner === undefined ? "unassigned" : card.owner.label;
	const urgency = priorityOf(card) === DEFAULT_PRIORITY ? "" : ` · ${priorityOf(card)}`;
	// The gate a card still owes, in the word the transcript's row prints for the same fact: a
	// listing without it read a card waiting for a signature like one that had it.
	const gate = gateOf(card);
	const owed = gate === undefined ? "" : ` · ${GATE_WORD[gate]}`;
	const waits = dependsOf(card).length === 0 ? "" : ` · waits on ${cardRefs(dependsOf(card))}`;
	// The blocked lane carries a fact of its own, and it says it here: the sentence is one short
	// phrase, so a listing stays one line.
	const blocked = card.lane === "blocked" && card.waiting !== undefined ? ` · blocked: ${blockText(card.waiting)}` : "";
	// A park is the one fact a pool card carries that its holder word cannot: the card still reads
	// unassigned, and the reason it is not work is here.
	const shelved =
		card.owner === undefined && card.waiting !== undefined ? ` · shelved: ${sanitizeLine(card.waiting.why)}` : "";
	return `${cardRef(card.id)} ${card.lane} · ${card.title} · ${holder}${urgency}${owed}${waits}${blocked}${shelved}`;
}

/** The state lines under a card's headline. */
function detailLines(card: Card, board?: BoardIndex, now?: number, planGone = false): string[] {
	const lines: string[] = [];
	if (card.owner !== undefined)
		lines.push(`  owner: ${card.owner.label}${unresolvedMark(card)}${handoffNotTold(card)}`);
	// An offer's age is the fact a reader acts on, which is the one place an age belongs in
	// this text: the value is whether anybody has had time to answer.
	if (card.offeredAt !== undefined && now !== undefined) {
		lines.push(`  offered: ${ageWords(formatAge(now, card.offeredAt))}, and nobody took it`);
	}
	if (card.lane === "blocked" && card.waiting !== undefined) lines.push(`  blocked: ${blockText(card.waiting)}`);
	// A park's reason is the line a reader acts on, and its bound is the one thing a clock is
	// needed for: an expired park is a sentence here, never a write, because nothing wakes a card.
	if (card.owner === undefined && card.waiting !== undefined) {
		lines.push(`  shelved: ${sanitizeLine(card.waiting.why)}${untilClause(card.waiting.until, now)}`);
	}
	if (priorityOf(card) !== DEFAULT_PRIORITY) lines.push(`  priority: ${priorityOf(card)}`);
	// The card stores the path resolved, so the line is shortened the way the `write` action shows
	// it: an absolute home directory is noise in every read of the same card. A path whose file is
	// gone says so here, because the next move this reader takes is the one that would refuse.
	if (card.planPath !== undefined) {
		lines.push(`  plan: ${shortenPath(card.planPath)}${planGone ? " · gone" : ""}`);
	}
	// The contract is what a reader is asked to agree to, so the block says it in full and
	// says who signed it: an approval is a fact about that wording, and a review about the
	// work, and neither is inferable from the lane.
	if (card.contract !== undefined) {
		// A line the contract still owes says so rather than trailing off: the transcript has no
		// reason line beside the block, so this is the only place the fact can be said.
		const owed = (text: string) => (text === "" ? CONTRACT_LINE_OWED : text);
		lines.push(`  goal: ${owed(card.contract.goal)}`);
		lines.push(`  acceptance: ${owed(card.contract.acceptance)}`);
		lines.push(`  scope out: ${owed(card.contract.scopeOut)}`);
		// The command sits with the promise it proves, not with the sign: it is what the card asks
		// for, and a reader deciding whether to run it is reading the contract. A card that still owes
		// one says so, because the refusal that would tell its holder is a move away.
		if (card.contract.verify !== undefined) lines.push(`  verify: ${card.contract.verify}`);
		else if (!terminal(card.lane)) lines.push(`  verify: ${CONTRACT_LINE_OWED}`);
		if (card.contract.authority !== undefined) lines.push(`  authority: ${card.contract.authority}`);
		if (card.contract.deps !== undefined) lines.push(`  deps: ${card.contract.deps}`);
		if (card.contract.tests !== undefined) lines.push(`  tests: ${card.contract.tests}`);
		if (card.contract.paths !== undefined) lines.push(`  paths: ${card.contract.paths}`);
		const approved = card.contract.approved;
		// The sign that speaks for the lines above, never the record alone: the whole point of the
		// block is that the promise and the name are one fact.
		const current = speaks(card, "approve");
		lines.push(
			`  approved: ${
				approved === undefined ? "nobody yet" : `${approved.by}${notTold(current, card)}${staleMark(approved, current)}`
			}`,
		);
	}
	if (card.review !== undefined) {
		// The sign says what ran and what it exited with, in the one sentence the person's line and the
		// page's dialog print too: `round-text.ts` owns the words, so three surfaces cannot disagree
		// about which tree a spot-check proved.
		const happened = ranClause(card.review.verified);
		const review = speaks(card, "review");
		lines.push(`  reviewed: ${card.review.by}${happened}${notTold(review, card)}${staleMark(card.review, review)}`);
	}
	// The merge the review became, beside the sign it came from: the one question a finished card
	// could not answer before — which commit is this — is answered without leaving the transcript.
	if (card.landed !== undefined && card.landed.sha !== CLOSE_BY_INSTRUCTION)
		lines.push(`  landed: ${card.landed.sha.slice(0, 7)}`);

	if (card.paths.length > 0) lines.push(`  paths: ${card.paths.join(", ")}`);
	if (dependsOf(card).length > 0) lines.push(`  waits on: ${waitingOf(card, board)}`);
	// The mirror question, for the same board: what leaving this card undone holds up. Only
	// a card with the board in hand can answer it, which is why a bare card read omits it.
	if (board !== undefined) {
		const dependents = openDependentsOf(card.id, board);
		if (dependents.length > 0) {
			const which = dependents.length === 1 ? "card" : "cards";
			lines.push(`  waited on by ${dependents.length} ${which}: ${lanesText(dependents)}`);
		}
	}
	if (card.notes.length > 0) {
		const last = card.notes.at(-1);
		if (last) lines.push(`  last note (${last.by}): ${last.text}`);
	}
	const dropped = card.notesDropped > 0 ? ` (${card.notesDropped} earlier dropped)` : "";
	lines.push(`  ${plural(card.notes.length, "note")}${dropped}`);
	// The lane history has its own cap, and a card that lost transitions to it says so: the
	// rollup names the card, and this is the line that says what it lost.
	if ((card.logDropped ?? 0) > 0) lines.push(`  ${card.logDropped} earlier lane changes dropped`);
	return lines;
}

/**
 * The cards a card waits on, each with its lane when the board is there to say it.
 *
 * The lane is what turns a list of ids into a decision: `#2 (done)` is a card about to
 * start, and `#2 (execute)` is one to leave alone.
 */
function waitingOf(card: Card, board: BoardIndex | undefined): string {
	return dependsOf(card)
		.map((id) => {
			const blocker = board?.get(id);
			return blocker === undefined ? cardRef(id) : `${cardRef(id)} (${blocker.lane})`;
		})
		.join(", ");
}
