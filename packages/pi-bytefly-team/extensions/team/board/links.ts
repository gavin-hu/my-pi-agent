/**
 * The dependency graph: which card waits for which, answered over an index of the
 * whole board.
 *
 * A link is one id in the waiting card's own file — `#4 dependsOn ["2"]` — and the
 * reverse edge is never stored, because a second copy of one edge is a copy that can
 * drift. Questions that need the other cards (is this blocker finished, would this
 * link close a loop, who waits on this card) are answered here, and `rules.ts` calls
 * in with the index it was given, so the tool, the page, and `team` refuse the same
 * link for the same reason.
 *
 * The graph is bounded by the store, not here: a card file is read through `isCard`,
 * so every id is numeric and unique, and a dependency that names a card which is not
 * on the board is refused when the link is written — and a card cannot be dropped
 * while another waits on it.
 *
 * Pure: no I/O, no clock, and no state.
 */

import { type Card, type FieldError, dependsOf, MAX_DEPENDS } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { cardRef, normalizeCardId } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";

/** The board as the graph reads it: every card, by its unpadded id. */
export type BoardIndex = ReadonlyMap<string, Card>;

/** Index `cards` by id, which is what every graph question is asked against. */
export function indexOf(cards: readonly Card[]): BoardIndex {
	return new Map(cards.map((card) => [card.id, card]));
}

/**
 * The same board, read backwards: the cards that wait on a given id.
 *
 * {@link dependentsOf} answers the question for one card, which is a scan of the board; a
 * reader drawing every card — the page's snapshot — would make that scan once per card,
 * which is the board squared. One pass builds the whole answer instead, and each bucket is
 * in the same id order the one-card scan returns.
 */
export type DependentIndex = ReadonlyMap<string, readonly Card[]>;

/** Build every reverse edge in one pass, each bucket in the order {@link dependentsOf} prints. */
export function dependentIndexOf(cards: readonly Card[]): DependentIndex {
	const index = new Map<string, Card[]>();
	for (const card of cards) {
		// A file can name one dependency twice; the edge is still one, and the card is one row.
		for (const id of new Set(dependsOf(card))) {
			const waiting = index.get(id);
			if (waiting === undefined) index.set(id, [card]);
			else waiting.push(card);
		}
	}
	for (const waiting of index.values()) waiting.sort((a, b) => Number(a.id) - Number(b.id));
	return index;
}

/**
 * The cards `card` waits for that are not finished, in the order it names them.
 *
 * A finished dependency is what a link is for: it has stopped explaining why the
 * card cannot start, so it stops counting here, and `readiedBy` is where the card says so.
 */
export function blockersOf(card: Card, board: BoardIndex): Card[] {
	return dependsOf(card)
		.map((id) => board.get(id))
		.filter((other): other is Card => other !== undefined && other.lane !== "done");
}

/**
 * A list of cards as a reader meets it: `#2 (execute), #3 (blocked)`.
 *
 * The lane is what turns ids into a decision — a finished card is about to start, a
 * `execute` one is to leave alone — so it is never left out. One formatter serves the
 * refusal sentence, the page's reason line, and the mirror question of what a card is
 * holding up: every one of them is a list of cards read to decide something, so a second
 * formatter would be a second way for the same list to read.
 *
 * `titles` adds the card's own title after its lane, for the one audience with the room
 * and the reason for it: a card's face on the page is where a reader decides what to do
 * next, and an id alone would send them into the dialog to find out which card it is. A
 * refusal stays ids and lanes — it is read in a transcript row, and a title there would
 * push the sentence it belongs to off the line.
 */
export function lanesText(cards: readonly Card[], options: { titles?: boolean } = {}): string {
	return cards
		.map((card) => `${cardRef(card.id)} (${card.lane})${options.titles === true ? ` ${card.title}` : ""}`)
		.join(", ");
}

/**
 * A list of ids as a reader meets it: `#2, #3`.
 *
 * The flat half of {@link lanesText}: a surface that already knows the lane — every card here
 * is finished, or every one is held by the same reader — would spend the width on one word
 * repeated. One formatter, because a list of ids is one thing however it is asked for.
 */
export function cardRefs(ids: readonly string[]): string {
	return ids.map(cardRef).join(", ");
}

/** The cards that wait on `id`, oldest id first, from an index built once. */
export function dependentsIn(dependents: DependentIndex, id: string): Card[] {
	return [...(dependents.get(id) ?? [])];
}

/** The same answer for a caller holding one card and the board it was read from. */
export function dependentsOf(id: string, board: BoardIndex): Card[] {
	return dependentsIn(dependentIndexOf([...board.values()]), id);
}

/**
 * The cards still waiting on `id`: the work this card is holding up.
 *
 * The mirror of {@link blockersOf}, and for the same reason — a finished dependent has
 * stopped waiting, so it stops counting here and a card whose only dependents are done
 * reads as one nothing waits on. `dependentsOf` keeps every edge, because the drop
 * refusal is about a link that would be stranded rather than about work that is held up.
 *
 * The index-taking form is what the page's snapshot reads: it draws every card, so the
 * question is asked once per card and the reverse edges are built once, not per card.
 */
export function openDependentsIn(dependents: DependentIndex, id: string): Card[] {
	return dependentsIn(dependents, id).filter((card) => card.lane !== "done");
}

/** The same answer for a caller holding one card and the board it was read from. */
export function openDependentsOf(id: string, board: BoardIndex): Card[] {
	return openDependentsIn(dependentIndexOf([...board.values()]), id);
}

/** The sentence a claim, a move, or an assignment is refused with while `card` waits, or undefined. */
export function waitingOn(card: Card, board: BoardIndex): string | undefined {
	const blockers = blockersOf(card, board);
	if (blockers.length === 0) return undefined;
	return `${cardRef(card.id)} waits on ${lanesText(blockers)}.`;
}

/**
 * The dependencies a card has finished waiting on, as `#2, #3`, or undefined when none is met.
 *
 * The mirror of {@link waitingOn} over the same edges, and the question `claim` answers when it
 * lets a pool card through: a card that named dependencies and has none blocking has met its
 * order. `undefined` covers both the card that recorded no dependency and the one still waiting
 * — a card that never waited was always takeable, so it has nothing to announce.
 *
 * It names every id the card holds, not only the finished ones: a link whose card has left the
 * board is inert (`blockersOf` filters it, which is why `claim` allows it), and a reader is owed
 * the list it waited on rather than the leftovers of it.
 */
export function readiedBy(card: Card, board: BoardIndex): string | undefined {
	const dependencies = dependsOf(card);
	if (dependencies.length === 0) return undefined;
	if (blockersOf(card, board).length > 0) return undefined;
	return cardRefs(dependencies);
}

/** The sentence a drop is refused with while another card waits on `id`, or undefined. */
export function dependedOn(id: string, board: BoardIndex): string | undefined {
	const dependents = dependentsOf(id, board);
	if (dependents.length === 0) return undefined;
	const named = cardRefs(dependents.map((card) => card.id));
	const which = dependents.length === 1 ? "that card" : "those cards";
	return `${cardRef(id)} is waited on by ${named}; drop ${which} first.`;
}

/**
 * Whether making `id` wait on `dependsOn` would close a loop, and the sentence saying so.
 *
 * A loop is nothing a reader could act on: every card in it would wait forever, and
 * the rollup would keep calling the whole ring blocked. It is checked through the
 * existing edges rather than by counting depth, so a chain of any length is refused.
 */
export function wouldCycle(id: string, dependsOn: readonly string[], board: BoardIndex): string | undefined {
	for (const dependency of dependsOn) {
		if (reaches(dependency, id, board)) {
			return `${cardRef(id)} cannot wait on ${cardRef(dependency)}: that would make a loop.`;
		}
	}
	return undefined;
}

/**
 * The dependency list as stored: existing card ids, no repeats, no self, no loop.
 *
 * `[]` is a legal answer and means "waits on nothing", so an edit can remove a link
 * — the caller decides whether an absent list means "leave it alone" or "none".
 *
 * A link the card already carries is kept even when the card it names has left the board:
 * `archive` moves a finished card's file rather than deleting its record, the link is inert
 * (a finished dependency stops blocking), and refusing it would make `edit` unable to
 * reproduce what the card says. A link the card does not already carry still has to name a
 * card on the board, so an id nobody can see cannot be added.
 */
export function normalizeDepends(
	raw: unknown,
	card: Pick<Card, "id" | "dependsOn">,
	board: BoardIndex,
): { dependsOn: string[] } | FieldError {
	if (!Array.isArray(raw)) return { error: "dependsOn must be a list of card ids." };
	const held = dependsOf(card);
	const dependsOn: string[] = [];
	for (const entry of raw) {
		// An id is canonical at this boundary, so `#04` and `4` are one card.
		const dependency = normalizeCardId(entry);
		if (dependency === undefined) return { error: `${JSON.stringify(entry)} is not a card id.` };
		if (dependency === card.id) return { error: `${cardRef(card.id)} cannot wait on itself.` };
		if (!board.has(dependency) && !held.includes(dependency)) {
			return { error: `${cardRef(dependency)} does not exist.` };
		}
		if (!dependsOn.includes(dependency)) dependsOn.push(dependency);
	}
	if (dependsOn.length > MAX_DEPENDS) return { error: `at most ${MAX_DEPENDS} dependencies are allowed.` };
	const loop = wouldCycle(card.id, dependsOn, board);
	if (loop !== undefined) return { error: loop };
	return { dependsOn };
}

/** Whether `from` reaches `target` along the graph's edges. */
function reaches(from: string, target: string, board: BoardIndex): boolean {
	const seen = new Set<string>();
	const pending = [from];
	while (pending.length > 0) {
		const id = pending.pop();
		if (id === undefined || seen.has(id)) continue;
		if (id === target) return true;
		seen.add(id);
		const card = board.get(id);
		if (card !== undefined) pending.push(...dependsOf(card));
	}
	return false;
}
