/**
 * The card lifecycle: every transition, as a pure function of the card, the
 * operation, who asked, the clock, the board's other cards, and the board's limits.
 *
 * One table decides who may do what — the tool, the router, the page, and `team` all
 * route through {@link applyOp} — so a lane change cannot be reachable from one
 * surface and refused from another. Nothing here touches the filesystem or the bus:
 * ownership is advisory (the bus's path claims are the lock), and the store takes the board's
 * write lock, which is what makes a concurrent writer lose.
 *
 * Two shapes of failure, and the difference matters. A refusal is `{ ok: false }` with
 * the reason, and the caller returns the card untouched. A *no-op* is `{ ok: true,
 * changed: false }`: the operation's preconditions already hold (claiming a card you
 * already hold), so nothing is written and the revision does not move.
 *
 * {@link mayOp} is the same decision without writing it, which is what `team` asks
 * before it sends a handoff: a dry run is a question — "would this be allowed" — not a
 * mutation performed as a fake session.
 *
 * The board index is a parameter rather than a lookup because three operations need a
 * *different* card: a claim or a move is refused while a dependency is unfinished, and
 * a drop is refused while somebody waits on the card. `lib/workflow/links.ts` answers those
 * questions; this module decides what to do with the answer. The board's settings — its WIP
 * limits and the name its two signatures must carry — are one parameter for the same reason:
 * the rule decides, the reader of `bytefly.json` supplies them.
 *
 * `add` is {@link createCard} rather than an operation, because it has no card to
 * transition — and because a card is born in `backlog` with no owner, which is the one
 * state the other operations never produce.
 */

import { CARD_VERSION, type Card, cardRef, MAX_LOG } from "../board/card.ts";
import type { Actor } from "../board/contract.ts";
import type { CardBlock, Lane } from "../board/lane.ts";
import { type CardType, DEFAULT_PRIORITY, type Priority } from "../board/mark.ts";
import type { CardOp, Prepared } from "./answer.ts";
import { type BoardConfig, DEFAULT_BOARD_CONFIG } from "./config.ts";
import { decide } from "./decide.ts";
import { reclaim, review } from "./lead.ts";
import type { BoardIndex } from "./links.ts";
import type { NoticeKind } from "./notice.ts";
import { announced, present } from "./signs.ts";
import {
	approve,
	archive,
	claim,
	contractOp,
	drop,
	edit,
	move,
	note,
	offer,
	recordLanding,
	release,
	shelve,
	unshelve,
} from "./steps.ts";

/**
 * The pile the card was read from: the board, or the archive beside it.
 *
 * A state the record does not carry, because the pile *is* the state — `archive` renames a
 * finished card's file and writes nothing — so the caller that looked for the card is the one
 * that can say, and it hands the fact in the way it hands in the plan proof.
 */
export type Place = "board" | "archive";

/**
 * The fields a write may set without moving the moment a signature speaks for.
 *
 * A card-shaped field is one no run could see: `title` names the card, `paths` its hints, `priority`
 * how urgent it is, `dependsOn` what it waits for — and a note is a message about the card. The
 * contract's command reads a tree, so none of them can change what a spot-check or an approval
 * covered. Everything else is state: a lane, a contract, a sign, an owner, a block, a landed merge.
 *
 * `landing` is here for the opposite reason: it holds the sign a landing consumed, so a write that
 * records it must not make that sign stale — a refused merge is retried through the same door.
 *
 * `type` is deliberately absent: it chooses the CHANGELOG section `land` writes, so an edit to it
 * keeps the write stale exactly as a lane move does. `breaking` is a marker the bullet draws, and it is
 * not named by the card that asked for this rule.
 */
const BOOKKEEPING_FIELDS: ReadonlySet<string> = new Set([
	"notes",
	"notesDropped",
	"title",
	"paths",
	"priority",
	"dependsOn",
	"landing",
]);

/**
 * What an operation did: the new card, or the reason it was refused.
 *
 * `notice` is the fact `changed` cannot carry: the write owes one message, and which transition it
 * is for. A repeat sign that stamped nothing still owes the owner its message while the card says
 * the sign was never told; a completed contract owes the lead one whether or not anything else
 * moved. The caller reads the kind off the result rather than inferring it from a write.
 */
export type OpResult = { ok: true; card: Card; changed: boolean; notice?: NoticeKind } | { ok: false; error: string };

/**
 * What a card set aside answers to a write, wherever the call came from.
 *
 * The archive is one way, so a card in it is history rather than work: `drop` is the only
 * operation that still applies, and it exists because a card archived by mistake has to have
 * some way out. The sentence is stated once, here, because `prepare` is the one place the closed
 * pile is asked about — before any step runs.
 */
export function closedArchive(card: Card): string {
	return `${cardRef(card.id)} is archived: its record is read-only, and \`drop\` removes it for good.`;
}

/** A card's first state: `backlog`, no owner, one note at most. */
export function createCard(
	id: string,
	input: { title: string; paths: string[]; note?: string; priority?: Priority; type?: CardType; breaking?: boolean },
	actor: Actor,
	now: number,
): Card {
	return {
		v: CARD_VERSION,
		id,
		title: input.title,
		lane: "backlog",
		paths: [...input.paths],
		// A new card says its priority out loud, even when it is the ordinary one, so a
		// file on disk tells a reader the whole story without a default to know.
		priority: input.priority ?? DEFAULT_PRIORITY,
		// Its type is recorded only when somebody named one: absence draws nothing, so there
		// is no default to write and no word on the face that nobody chose.
		...(input.type === undefined ? {} : { type: input.type }),
		// Breaking is the one exception to "say the ordinary value out loud": `false` is the
		// overwhelming answer, and a key on every card would be noise in every file.
		...(input.breaking === true ? { breaking: true } : {}),
		notes: input.note === undefined ? [] : [{ by: actor.label, at: now, text: input.note }],
		notesDropped: 0,
		// A card is born in `backlog`, and that is a transition like any other: a reader
		// asking "how long has this been waiting" gets an answer rather than an absence.
		log: [{ lane: "backlog", at: now, by: actor.label }],
		logDropped: 0,
		rev: 1,
		createdAt: now,
		updatedAt: now,
		by: actor.label,
	};
}

/**
 * Why `actor` may not apply `op` to `card`, or `undefined` when it may.
 *
 * The answer a dry run asks for: it computes everything a write would check and nothing
 * a write would store, so `hand` can find out whether an offer is deliverable before it
 * sends one.
 */
export function mayOp(
	card: Card,
	op: CardOp,
	actor: Actor,
	board: BoardIndex,
	config: BoardConfig = DEFAULT_BOARD_CONFIG,
	place: Place = "board",
): string | undefined {
	const prepared = prepare(card, op, actor, 0, board, config, place);
	return "error" in prepared ? prepared.error : undefined;
}

/**
 * Apply one operation.
 *
 * A refused operation returns the reason and no card: the caller already holds the
 * card it read, and a "refused" copy of it would be a second version of the truth.
 */
export function applyOp(
	card: Card,
	op: CardOp,
	actor: Actor,
	now: number,
	board: BoardIndex,
	config: BoardConfig = DEFAULT_BOARD_CONFIG,
	place: Place = "board",
): OpResult {
	const prepared = prepare(card, op, actor, now, board, config, place);
	if ("error" in prepared) return { ok: false, error: prepared.error };
	// Carried by both shapes: a repeat sign writes nothing and still owes the owner its message.
	const notice = prepared.notice === undefined ? {} : { notice: prepared.notice };
	if (!prepared.changed) return { ok: true, card, changed: false, ...notice };
	// `archive` changes the pile a card's file lies in and no field at all, which is why
	// its step has nothing to write and the store's move is the whole of the operation.
	if (prepared.fields === null) return { ok: true, card, changed: true, ...notice };
	return { ok: true, card: write(card, actor, now, prepared.fields), changed: true, ...notice };
}

/**
 * The one place an operation becomes a write: each `step*` decides, this applies.
 *
 * The closed record is asked about here rather than in a step, because it is a fact about
 * where the card is rather than about the card: every operation has to answer it, and a step
 * that forgot would be a write into the archive.
 */
function prepare(
	card: Card,
	op: CardOp,
	actor: Actor,
	now: number,
	board: BoardIndex,
	config: BoardConfig,
	place: Place,
): Prepared {
	// A card set aside is history, and the pile its file lies in is the whole of that state:
	// nothing on the board, in the round, or on the page reads what a write there would change.
	// `drop` is the one operation it still takes — a card archived by mistake has no other way
	// out, since nothing un-archives — and `archive` again is the no-op the caller reports.
	if (place === "archive" && op.kind !== "drop" && op.kind !== "archive") return { error: closedArchive(card) };
	switch (op.kind) {
		case "claim":
			return claim(card, actor, board, config.wip, op.ownerLabel);
		case "release":
			return release(card, actor, op.ownerLabel);
		case "move":
			return move(card, op, actor, board, config, now);
		case "decide":
			return decide(card, op, actor, board, config, now);
		case "note":
			return note(card, op.text, actor, now, op.ownerLabel);
		case "contract":
			return contractOp(card, op, actor, board);
		case "approve":
			return approve(card, op, actor, now, board, config.authority);
		case "review":
			return review(card, actor, now, op.text, op.override, op.ownerLabel, config.authority);
		case "present":
			return present(card, op, actor, now);
		case "edit":
			return edit(card, op, actor, board);
		case "reclaim":
			return reclaim(card, actor, op.holder, op.swept);
		case "announced":
			return announced(card, op, actor, now);
		case "landing":
			return recordLanding(card, op, now);
		case "offer":
			return offer(card, now, board, config.wip, op.ownerLabel, op.to);
		case "shelve":
			return shelve(card, op, actor, now);
		case "unshelve":
			return unshelve(card);
		case "archive":
			return archive(card, board);
		case "drop":
			return drop(card, actor, board, op.ownerLabel);
		default:
			// A caller from an older build, or a hand-written fixture, names an operation this
			// one does not know: that is a refusal, not a crash on `undefined`.
			return { error: "unknown board operation." };
	}
}

/**
 * A card's log after one more transition, with the oldest dropped and counted.
 *
 * The block travels with the entry that parked the card, because the card's own `blocked`
 * is deleted on the way out: without it the answer to "why did this sit for two days" dies
 * with the resume, and the notes are the only other place it could have been written.
 */
function appendTransition(
	card: Card,
	lane: Lane,
	actor: Actor,
	now: number,
	block: CardBlock | undefined,
): Pick<Card, "log" | "logDropped"> {
	const entry = block === undefined ? { lane, at: now, by: actor.label } : { lane, at: now, by: actor.label, block };
	const log = [...(card.log ?? []), entry];
	const overflow = Math.max(0, log.length - MAX_LOG);
	return {
		log: overflow === 0 ? log : log.slice(overflow),
		logDropped: (card.logDropped ?? 0) + overflow,
	};
}

/**
 * A card with `fields` applied and its write marks moved.
 *
 * This is the one place a lane change is observed, because it is the one place every
 * transition ends: a note, a contract, or an edit writes fields and leaves the lane alone,
 * while a claim, an assign, a release, a reclaim, and a move all name the new one. So
 * the log is appended from here rather than from each operation, and an operation added
 * later cannot forget it.
 */
function write(card: Card, actor: Actor, now: number, fields: Partial<Card>): Card {
	const lane = fields.lane;
	const transition =
		lane !== undefined && lane !== card.lane
			? appendTransition(card, lane, actor, now, lane === "blocked" ? fields.blocked : undefined)
			: undefined;
	// The one moment this record may not move backwards: a caller's clock is read before its work, and
	// every reader of "when was this last touched" compares against it. Every other moment a write
	// keeps — a note's `at`, the transition log's, the sign's — is the caller's own.
	const updatedAt = Math.max(card.updatedAt, now);
	// `stateAt` is the moment a signature speaks for, and a write that cannot change what a sign
	// covers is not one: a note is a message about the card, and an edit naming only its title, its
	// paths, its priority or a link changes nothing the contract's command could see, so neither
	// moves the mark. The decision is here because this is the one moment a write's own fields are
	// known — a card keeps the result, never the operation, so a reader comparing `stateAt` cannot
	// tell an edit from a move, which is why the comparison is not the place to ask.
	const before = card.stateAt ?? card.updatedAt;
	const touched = Object.keys(fields);
	const bookkeeping = touched.length > 0 && touched.every((key) => BOOKKEEPING_FIELDS.has(key));
	const stateAt = bookkeeping ? before : Math.max(before, now);
	const next: Card = { ...card, ...fields, ...transition, rev: card.rev + 1, updatedAt, stateAt, by: actor.label };
	// `owner: undefined` must clear the field rather than store a key holding it, so a
	// released card reads back exactly like one that was never claimed. Only an
	// explicit `owner` in `fields` may delete it: every other write keeps the holder.
	if ("owner" in fields && fields.owner === undefined) delete next.owner;
	// The same for a block and a spot-check: a card that left `blocked` has no reason and no
	// kind, and one that left `execute` is not reviewed, so a key holding undefined would be
	// one more shape for a reader to know about. A cleared breaking marker is the same case:
	// the record reads an absent key as not breaking.
	for (const field of ["blocked", "offeredAt", "offeredTo", "shelved", "review", "breaking"] as const) {
		if (field in fields && fields[field] === undefined) delete next[field];
	}
	// `blocked` is a fact about the `blocked` lane and nothing else: a card back in the pool, or
	// one claimed out of it, is not parked on that decision any more. This is here rather than
	// in each operation because every lane change ends in this one write — so a release, a
	// reclaim, and a claim clean it without any of them having to remember, and the transition
	// log keeps what the park was.
	if (next.lane !== "blocked") delete next.blocked;
	return next;
}
