/**
 * The board's lanes, and what the record holds about them: the five, and the block a card carries.
 *
 * Five lanes, and a card is in exactly one of them: `backlog` is the pool nobody holds,
 * `plan` is where a contract is written and approved, `execute` is where the work happens,
 * `blocked` is a card waiting on a person, and `done` is closed. A lane is not a status
 * among others — an approval and a review are facts about a card, not places it can be — so
 * the page receives {@link LANES} in the snapshot and the tool's schema is generated from it.
 *
 * This is the record's half. The word a lane prints and the colour it wears are
 * `workflow/tone.ts`'s, and which moves exist between lanes is `workflow/transitions.ts`'s:
 * a reader who wants a label or a route does not find one here.
 *
 * Value-only: no I/O, no clock. A caller that has a card reads `card.lane`.
 */

import type { Card } from "./card.ts";
import { sanitizeLine } from "../core/text.ts";
import { overLimit } from "../core/copy.ts";

/** The lanes, in the order the page, the rollup, and the transcript read them. */
export const LANES = ["backlog", "plan", "execute", "blocked", "done"] as const;

/** One lane a card can sit in. */
export type Lane = (typeof LANES)[number];

/** Whether `value` is one of the lanes, so an untrusted lane is a refusal and not a crash. */
export function isLane(value: unknown): value is Lane {
	return typeof value === "string" && LANES.includes(value as Lane);
}

/**
 * What the `blocked` lane records: one kind, and the sentence a person reads.
 *
 * Here rather than in `card.ts` because a block is the blocked lane's own fact — `transitions.ts`
 * requires a `blocker` of every move into it — and because that record had to leave a module at the
 * module bar without costing an entry a new module evaluation: this table is one every entry that
 * holds a card already pays. The shelf's record is the opposite case and stayed in `card.ts`: it is
 * a fact about the pool, and no lane owns it.
 */

/** Longest sentence saying what a blocked card is waiting on: one line, so it fits a row. */
/**
 * The one lane a card can sit in without a holder.
 *
 * A record's own invariant, so it is the floor's: the pool is the lane nobody holds, and a card in
 * it is the card no session owns. `workflow/transitions.ts` derives its rule's `ownerless` flag from
 * this set rather than restating it, which is what keeps `isCard`'s ownership check off the domain.
 */
export const OWNERLESS_LANES: readonly Lane[] = ["backlog"];

export const MAX_BLOCKED = 200;

/**
 * Why a card is blocked: what a person has to read before it moves again.
 *
 * A block is not one thing: a contract that turned out wrong, a dependency, and a decision a
 * person owes the card are different errands. The kind is the card's own claim — the board records
 * it and draws it, and nothing here can verify that a "contract" block really is one — so it
 * explains the card rather than routing it: where a blocked card may go is decided by what it has.
 */
export const BLOCKERS = ["contract", "dependency", "decision"] as const;

/** One kind of block. */
export type BlockerKind = (typeof BLOCKERS)[number];

/**
 * Why a card is blocked: the kind, and the sentence a person reads.
 *
 * One record rather than two sibling keys, because one fact deserves one key. The kind is absent
 * only on a card written before it existed — a v1 block may hold the sentence alone — and every
 * block this build writes carries one, because the move into `blocked` requires it. It says what
 * kind of errand blocked the card, and it is not a route: the way out is the lane the card's
 * contract lets it resume in.
 */
export interface CardBlock {
	/** Why it is blocked, when it was recorded. */
	kind?: BlockerKind;
	/** What it waits on, in one line; absent means the block was recorded without a sentence. */
	note?: string;
	/**
	 * Who parked it, when that was not the holder: the lead's brake (#1133).
	 *
	 * A park by somebody other than the holder is one only that somebody lifts, so the record has to
	 * say whose it was — a card its own holder paused leaves to whoever holds it, as it always has.
	 */
	by?: string;
	/**
	 * Whether a person's own word is what parked it: the human brake (#1133).
	 *
	 * A label cannot say this — a person's actor is a name like any other — and the difference is the
	 * whole rule: the pen may lift a park it made or a session made, and never one a human did.
	 */
	byPerson?: true;
}

/**
 * The block a move records: one kind, and the sentence when one is given.
 *
 * The refusals name the tool's parameters (`blocker`, `blockedBy`) rather than the record's fields,
 * because this is the boundary the model's arguments pass, and the model wrote a parameter. The kind
 * is required here — a block this build writes always says what kind it is — and the sentence is
 * not: a card may be blocked with nothing written down.
 */
export function normalizeBlock(
	rawKind: unknown,
	rawNote: unknown,
	parkedBy?: string,
	byPerson = false,
): { blocked: CardBlock } | { error: string } {
	const allowed = BLOCKERS.join(", ");
	const kind = typeof rawKind === "string" ? sanitizeLine(rawKind).trim().toLowerCase() : "";
	const known = BLOCKERS.find((entry) => entry === kind);
	if (known === undefined) return { error: `blocker must be one of ${allowed}.` };
	const by = {
		...(parkedBy === undefined ? {} : { by: sanitizeLine(parkedBy) }),
		...(byPerson ? { byPerson: true as const } : {}),
	};
	if (rawNote === undefined) return { blocked: { kind: known, ...by } };
	if (typeof rawNote !== "string") return { error: "blockedBy must be text." };
	const note = sanitizeLine(rawNote).trim();
	if (note === "") return { error: "blockedBy must say what the card waits on." };
	if (note.length > MAX_BLOCKED) return { error: overLimit("blockedBy", note.length, MAX_BLOCKED) };
	return { blocked: { kind: known, note, ...by } };
}

/** What a lane change to `blocked` records: one block, holding the kind and the sentence. */
export function blockFields(
	rawBlocker: unknown,
	rawSentence: unknown,
	parkedBy?: string,
	byPerson = false,
): { error: string } | { fields: Partial<Card> } {
	if (rawBlocker === undefined) {
		return { error: `a block needs a blocker: ${BLOCKERS.join(", ")}.` };
	}
	const block = normalizeBlock(rawBlocker, rawSentence, parkedBy, byPerson);
	if ("error" in block) return { error: block.error };
	return { fields: { blocked: block.blocked } };
}

/**
 * A recorded block: a kind this build knows when one is there, and a sentence a row can hold when
 * one is there — at least one of the two, because an empty block says nothing.
 */
export function isBlock(value: unknown): value is CardBlock {
	if (typeof value !== "object" || value === null) return false;
	const block = value as Record<string, unknown>;
	if (block.kind !== undefined && !BLOCKERS.includes(block.kind as BlockerKind)) return false;
	if (block.note !== undefined) {
		if (typeof block.note !== "string" || block.note === "" || block.note.length > MAX_BLOCKED) return false;
	}
	if (block.by !== undefined && (typeof block.by !== "string" || block.by === "")) return false;
	if (block.byPerson !== undefined && block.byPerson !== true) return false;
	return block.kind !== undefined || block.note !== undefined;
}
