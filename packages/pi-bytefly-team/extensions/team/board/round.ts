/**
 * The rollup: the lead's view of a board, computed from the cards alone.
 *
 * This is what `board read round: true` returns and what the page's Team tab draws, so
 * the two cannot disagree about who holds what. It deliberately reads nothing but
 * the cards: a session's liveness is `team status`'s answer, and the board has
 * to work when `session-bus` is not loaded. `untouched` therefore means what a card can
 * know — nobody has written its file in half an hour — not that its owner's process is
 * gone, and not that a session is free: a session holding nothing is the roster's `idle`,
 * which is a bus fact this rollup never reads.
 *
 * The groups overlap on purpose. A `plan` card with no contract and no writes for half
 * an hour is both `unplanned` and, once it is executing, `untouched`; hiding it in one of
 * the two would lose half the reason a lead should look at it. The same holds for
 * `unreviewed` and `untouched`: one says the lead owes a look, the other that nobody has
 * written the card.
 *
 * It also owns the gate each of its three queues is about — the contract, the approval, the
 * spot-check — because a group and the word for it are one fact: the transcript's rows and
 * `board read`'s line ask here for the word they print, rather than deciding it from `planPath`
 * a second time.
 *
 * Pure: no I/O and no clock of its own.
 */

import { type Card, dependsOf } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { missingContractFields } from "@gavin-hu/pi-bytefly/lib/record/board/contract.ts";
import { type BoardIndex, blockersOf, indexOf } from "./links.ts";
import { isUntold, landOwed, liveRequest, speaks } from "@gavin-hu/pi-bytefly/lib/record/board/sign.ts";
import { labelKey } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";

/** How long an `execute` card may go without a write before the rollup calls it `untouched`. */
export const UNTOUCHED_MS = 30 * 60 * 1_000;

/**
 * What a card still owes in the lane it is in, or `undefined` when it owes no route gate.
 *
 * This was two rules: the round read `planPath` plus a complete contract while the transcript's
 * row read `planPath` alone, so a card with a plan file and half a contract printed "planned" in
 * a row and was counted `unplanned` here. Only the two lanes a card is worked in answer — the
 * pool owes a plan nobody has started and a blocked card owes a decision, and both are their own
 * groups — and the spot-check asked about is `currentReview`'s, the one that speaks for the
 * execution the card is in now.
 *
 * The spot-check is owed from the **presentation**, not from the lane (#1274). A card that has just
 * entered `execute` has nothing to review, and the sign OWED invited would be refused on an empty
 * tree: `verifySpotCheck` reads the tree before it starts a process and answers "carries no commit
 * past the base" for a branch with no work of its own. So the fact that makes this gate true is the
 * one a card records when a session asks for the signature — `contract.request` — and "has not
 * started" is a fact this module cannot hold: the tree is git's and the round reads no I/O. The cost
 * is stated rather than hidden: a card whose review a park or a release dropped leaves this group
 * until its holder presents again, and `untouched` is what names it.
 */
export function gateOf(card: Card): Gate | undefined {
	if (card.lane === "plan") {
		// A complete contract still needs a file to execute against: a card planned before the
		// artifact rule has neither, and what it owes is the contract itself, not a signature.
		if (missingContractFields(card.contract).length > 0 || card.planPath === undefined) return "contract";
		// The approval gate is the sign that speaks, not the record the file keeps: a re-planned contract
		// outgrows its signature while the record stays, and a raw read here made the card vanish from
		// every count, queue and index line that inherits this answer (#1532).
		return speaks(card, "approve") === undefined ? "approval" : undefined;
	}
	if (card.lane !== "execute") return undefined;
	// Nothing presented is nothing to sign: the card is in flight, and a `review` word here would
	// invite a signature the gate refuses. A request the sign already answered is gone, so presence
	// is the whole fact; `speaks` stays the second half for a card carrying both.
	if (liveRequest(card) === undefined) return undefined;
	return speaks(card, "review") === undefined ? "review" : undefined;
}

/**
 * Whether a pool card is ready to execute: the handoff a night session can take whole.
 *
 * A card released after its approval keeps the contract and the signature (`steps.ts`), so the pool
 * already holds tonight's work and only the read could not say which. A contract that is whole, one
 * a person approved — by a sign that still speaks for it, since a re-planned contract outgrows the
 * record it kept — a plan file to execute against, and nothing open the card still waits on. That
 * last fact is asked through {@link blockersOf} rather than decided again here, because a count that
 * called a card ready and a `claim` that then refused it would be one board disagreeing twice.
 *
 * The shelf is not asked: `buildRound` splits the pool on it before this is reached, and a card set
 * aside is not work to pick up whatever its contract says.
 */
function isReady(card: Card, board: BoardIndex): boolean {
	if (card.contract === undefined || card.planPath === undefined) return false;
	if (missingContractFields(card.contract).length > 0) return false;
	if (speaks(card, "approve") === undefined) return false;
	return blockersOf(card, board).length === 0;
}

/**
 * One owner, the open cards it holds, and the ones it finished.
 *
 * `T` is what the caller handed in: the rollup never builds a card, so a snapshot whose
 * cards carry derived facts hands them back on the same terms it received them.
 */
export interface RoundGroup<T extends Card = Card> {
	/**
	 * The session's id, when the card recorded one: what a join keys on now that a name may repeat.
	 *
	 * Absent for a card written before ids existed, which is why every reader keeps the label as its
	 * fallback rather than assuming one.
	 */
	id?: string;
	label: string;
	cards: T[];
	/** This owner's finished cards: kept so a teammate who is done is not erased. */
	done: T[];
	/**
	 * Set by the snapshot when the bus holds no record for this owner and it holds no open card: the
	 * owner is history, and no surface draws it. Decided once, where the roster is read, so a painter
	 * never re-derives absence from a name.
	 */
	absent?: true;
}

/** The lead's rollup of one board. */
export interface RoundSummary<T extends Card = Card> {
	/** Every owner the board names, ordered by label, with its open cards and the ones it finished. */
	owners: RoundGroup<T>[];
	/**
	 * `backlog` cards whose contract is complete and approved and which nothing open still waits
	 * on: the pool work a session can start without a signature from anybody.
	 *
	 * The pool splits three ways — this, `unassigned` and `shelved`, exactly one per card — and the
	 * split is the whole point of the count: `unassigned` says what nobody has taken, this says what
	 * may be started, and a card that a claim would refuse is in the first, never here.
	 */
	ready: T[];
	/** `backlog` cards nobody has taken, which are not {@link ready}, and nobody has set aside. */
	unassigned: T[];
	/**
	 * `backlog` cards set aside: nobody's, still on the board, and not work to pick up.
	 *
	 * A shelf is a fact about a pool card rather than a lane, so the three groups partition the pool
	 * — every `backlog` card is in exactly one of them — and this count is the only thing that says a
	 * card was set aside rather than forgotten. A shelf wins over ready: what a card's contract keeps
	 * is a fact about the card, and a person setting it aside is a statement about the work.
	 */
	shelved: T[];
	/**
	 * `plan` cards whose contract is still missing a line, or whose plan was never recorded:
	 * work started before it was agreed, and either one refuses `execute`.
	 */
	unplanned: T[];
	/** `plan` cards whose contract is complete and nobody has approved: the lead's queue. */
	unapproved: T[];
	/**
	 * `execute` cards a session has presented and nobody has spot-checked: the lead's other
	 * signature, owed from the **presentation** rather than from the lane (#1274).
	 *
	 * A presentation is a session saying "here is my run, sign it", so it is the moment a sign exists
	 * to give — and it is the moment `gateOf` answers `review`. A card that has only just entered the
	 * lane owes nothing here: the sign would be refused on a tree that carries no work (`present`
	 * reads the tree before it starts a process), and the round cannot tell the two apart by asking
	 * git, because it reads cards and no I/O. Such a card is still visible — in its owner's row, in
	 * the lane's count, and in `untouched`, which is what names work that has gone quiet.
	 *
	 * The sign asked about is `execute`'s own: a spot-check a reclaim carried back into the pool
	 * speaks for the execution it was made in, not this one.
	 */
	unreviewed: T[];
	/** `blocked` cards, and the note that says why. */
	blocked: T[];
	/**
	 * `execute` cards whose spot-check speaks and which nothing has landed: the seat's own move.
	 *
	 * The sign says the work was looked at; the landing is the push that records it, and the one hand
	 * that can make it is the seat's or the keyboard's — never the session holding the card (#1746,
	 * #1747). A card here is the fact that was carried by hand until this group existed. One predicate,
	 * three readers ({@link landOwed}), so the seat's `OWED:` line, the card's row and the landing
	 * door's refusal cannot disagree about which card waits for a push. `landed` is absent by the rule
	 * itself, not by the lane: a card closed by instruction keeps a `done` lane with no landing, and
	 * the lane check is what stops that card reading as owed.
	 */
	landable: T[];
	/**
	 * Cards whose current sign was recorded and never announced: the gate is signed and the owner
	 * has not heard, so the only retry is the signer signing again.
	 *
	 * The lane decides which sign: `plan` reads the approval, `execute` the spot-check. A finished
	 * card owes nobody a message, and a pool or blocked card has no current sign to send.
	 */
	untold: T[];
	/**
	 * Cards a session presented and a person has not signed: the queue a keyboard can clear now.
	 *
	 * It overlaps `unapproved` and `unreviewed` on purpose — those say a sign is owed, this says one is
	 * ready — so a reader can tell "five cards need me" from "two of them are waiting on my hand".
	 */
	requested: T[];
	/** `execute` cards with no write for {@link UNTOUCHED_MS}: possibly a dead owner. */
	untouched: T[];
	/** Finished cards, in the board's own order — priority, then age — kept as history. */
	done: T[];
	/**
	 * The finished cards a sweep may fold away: the ones no open card still waits on.
	 *
	 * Archiving is one way — nothing un-archives — so a finished card an open card names in
	 * `dependsOn` stays on the board: the link survives the archive but the record loses the
	 * card it names, and `#7 waits on #2` would point at a card no read of the board opens.
	 */
	archivable: T[];
}

/**
 * The rollup of `cards` at `now`.
 *
 * `cards` holds the unfinished cards only: a finished one is also in `done` and
 * counting it twice would make the tallies disagree with the lanes. A finished card
 * still names its owner, in the group's `done`, because an owner whose last card is
 * done has not left the board — dropping the group erased a teammate the round had
 * just finished. Two owners
 * whose labels differ only by case are one owner — a name is case-insensitive when
 * it is a send target, so it is here too — and the first spelling seen is kept.
 */
export function buildRound<T extends Card = Card>(cards: readonly T[], now: number): RoundSummary<T> {
	const groups = new Map<string, RoundGroup<T>>();
	const ready: T[] = [];
	// The first group a label ever named, which is the only handle a card written before ids existed has:
	// two id'd sessions may share that label, and only one of them can own the id-less card.
	const firstOfLabel = new Map<string, RoundGroup<T>>();
	const unassigned: T[] = [];
	const shelved: T[] = [];
	const unplanned: T[] = [];
	const unapproved: T[] = [];
	const unreviewed: T[] = [];
	const blocked: T[] = [];
	const landable: T[] = [];
	const untold: T[] = [];
	const requested: T[] = [];
	const untouched: T[] = [];
	const done: T[] = [];
	// The graph is asked once, not per card: `blockersOf` reads the whole board for every pool card
	// and every page frame builds a round.
	const board: BoardIndex = indexOf(cards);

	for (const card of cards) {
		// The pool is what nobody holds, in three parts: work a session can start, work nobody has
		// planned, and work somebody set aside. A shelf is a person's statement about the card and
		// wins over its contract; a ready card is the one thing a claim would be admitted for.
		// The pool splits on one fact: a shelved card is nobody's too, and counting it as work nobody
		// has picked up is the nagging the shelf exists to stop.
		if (card.lane === "backlog") {
			if (card.waiting !== undefined) shelved.push(card);
			else if (isReady(card, board)) ready.push(card);
			else unassigned.push(card);
		}
		if (card.lane === "done") done.push(card);
		if (card.lane === "blocked") blocked.push(card);
		// The route gate a card owes, from the one rule the transcript's rows read too: a contract
		// still being written, the approval of one nobody has read, or the spot-check of the
		// execution the card is in now. This grouping used to be a second opinion.
		const gate = gateOf(card);
		if (gate === "contract") unplanned.push(card);
		else if (gate === "approval") unapproved.push(card);
		else if (gate === "review") unreviewed.push(card);
		if (card.lane === "execute" && now - card.updatedAt >= UNTOUCHED_MS) untouched.push(card);
		// The signed execution nobody has published: the seat's next move, read off the one predicate the
		// reason line and the landing door ask too.
		if (landOwed(card)) landable.push(card);
		// Every owed notice is one predicate, so the row that prints `untold` and this group cannot
		// disagree about a card: a handoff the bus never took, and the sign this lane is waiting on.
		if (isUntold(card)) untold.push(card);
		// The ask a person can answer now, read off the one staleness rule a request has.
		if (liveRequest(card) !== undefined) requested.push(card);

		if (card.owner === undefined) continue;
		const owner = card.owner;
		// The join keys on the id (#925), with the label as the fallback a card written before ids needs:
		// an id'd card joins its own group, a card that recorded no id joins the group its label names,
		// and two id'd sessions that share a name stay two groups.
		const byId = owner.id === undefined ? undefined : groups.get(owner.id);
		const first = firstOfLabel.get(labelKey(owner.label));
		const shared =
			byId === undefined && first !== undefined && (owner.id === undefined || first.id === undefined)
				? first
				: undefined;
		const group = byId ??
			shared ?? {
				...(owner.id === undefined ? {} : { id: owner.id }),
				label: owner.label,
				cards: [],
				done: [],
			};
		if (card.lane === "done") group.done.push(card);
		else group.cards.push(card);
		groups.set(group.id ?? labelKey(group.label), group);
		if (first === undefined) firstOfLabel.set(labelKey(group.label), group);
	}

	return {
		owners: [...groups.values()].sort(
			(a, b) => a.label.localeCompare(b.label) || (a.id ?? "").localeCompare(b.id ?? ""),
		),
		ready,
		unassigned,
		shelved,
		unplanned,
		unapproved,
		unreviewed,
		blocked,
		landable,
		untold,
		requested,
		untouched,
		done,
		archivable: archivableOf(cards, done),
	};
}

/**
 * The finished cards nothing open still waits on.
 *
 * The whole board is read, not just the finished cards: a `done` card that another finished
 * card names is nobody's blocker, and a `done` card an open one names is what a sweep must
 * leave where it is.
 */
export function archivableOf<T extends Card = Card>(cards: readonly T[], done: readonly T[]): T[] {
	const waited = new Set<string>();
	for (const card of cards) {
		if (card.lane === "done") continue;
		for (const id of dependsOf(card)) waited.add(id);
	}
	return done.filter((card) => !waited.has(card.id));
}

/**
 * The route gates a card can owe, in the order a card meets them.
 *
 * A card in flight owes at most one: the contract of a `plan` card, that contract's approval, or
 * the spot-check that lets an execution close. {@link gateOf} is the rule that answers which — this is
 * the closed list and the words, so the transcript's row, `board read`'s line and the Team queue cannot
 * spell one state two ways. Here since #1553, because the round groups by it and the board prints it.
 */
export const GATES = ["contract", "approval", "review"] as const;

/** One gate a card still owes. */
export type Gate = (typeof GATES)[number];

/**
 * Every kind of reason a card can wait on the lead, in the order a lead reads them.
 *
 * One list for every fact a row needs: the position is the rank (a `gone` owner outranks a card
 * merely sitting still), and the tone beside it — in the extension that draws it — is the colour. They
 * were two lists — a `KIND_RANK` object in the bundle and a hand-written set of `[data-kind]` rules in
 * the stylesheet — which is how `gone` came to be ranked second and drawn quietest.
 *
 * The page's queue files four of these — `gone`, `untold`, `requested`, `untouched` — because a
 * row is a move only the seat can finish; the others are what a card owes its own holder, and
 * the transcript's rollup is the surface that counts them. The table stays whole: the rank is one
 * order whichever subset a surface draws, and a kind that files again needs no new word.
 *
 * Here since #1553: the groups {@link buildRound} fills and the queue's rows are one vocabulary, and
 * both entries read it.
 */
export const DECISION_KINDS = [
	"blocked",
	"gone",
	"untold",
	"requested",
	"approval",
	"review",
	"waiting",
	"untouched",
	"unplanned",
	"unassigned",
] as const;

/** One reason a card can wait on the lead. */
export type DecisionKind = (typeof DECISION_KINDS)[number];

/**
 * The pill a decision wears, one phrase per kind, beside the rank and the tone it already has.
 *
 * The row's sentence says why in full and is one hover away; this is what a reader scans by.
 * A label that repeats its kind ("blocked" for `blocked`) is the right answer rather than a
 * wasted entry: the pill is the shape, and the word is what a colour alone cannot say.
 *
 * A kind's own name is not always the pill's word: `gone` reads `owner gone` and `requested` reads
 * `presented`, because a pill is what a reader scans and the row's sentence says why. `untouched` keeps
 * its own name, and no pill borrows the roster's words for a session — `quiet`, `gone` — because one
 * word for two facts is what a pill must not do.
 */
export const DECISION_LABEL: Record<DecisionKind, string> = {
	blocked: "blocked",
	gone: "owner gone",
	untold: "not told",
	requested: "presented",
	approval: "needs approval",
	review: "needs review",
	waiting: "waits",
	untouched: "untouched",
	unplanned: "no contract",
	unassigned: "unassigned",
};

/** The word a gate wears, taken from the table the queue's pills read. */
export const GATE_WORD: Record<Gate, string> = {
	contract: DECISION_LABEL.unplanned,
	approval: DECISION_LABEL.approval,
	review: DECISION_LABEL.review,
};

/** {@link DECISION_LABEL} as the browser bundle's own source, spliced in like the rank. */
export const DECISION_LABEL_JS = JSON.stringify(DECISION_LABEL);

/**
 * {@link DECISION_KINDS} as the browser bundle's own source.
 *
 * The page ranks its queue by this list, and the bundle is a string, so the order travels as
 * data the way `reasonFor` and `matchesQuery` do: one list in `lib/`, spliced in, never a
 * second copy in the browser. `test` parses it back to the tuple.
 */
export const DECISION_RANK_JS = JSON.stringify(DECISION_KINDS);
