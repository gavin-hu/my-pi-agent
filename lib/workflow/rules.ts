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

import type { ArtifactProof } from "./artifact.ts";
import type { CardBlock } from "../board/lanes.ts";
import type { LandingVerdict } from "./landing.ts";
import {
	type Card,
	CARD_VERSION,
	type CardOwner,
	cardRef,
	DEFAULT_PRIORITY,
	MAX_LOG,
	type Priority,
} from "../board/card.ts";
import type { CardType } from "../board/kind.ts";
import { type BoardConfig, DEFAULT_BOARD_CONFIG } from "./config.ts";
import type { Lane } from "../board/lanes.ts";
import type { BoardIndex } from "./links.ts";
import { archive, assign, claim, drop, edit, move, note, offer, release, shelve, unshelve } from "./steps.ts";

import type { NoticeField } from "../board/contract.ts";
import { announced, delegate, type HolderFact, present } from "./signs.ts";
import { reclaim, review } from "./lead.ts";
import type { NoticeKind } from "./notice.ts";
import { approve, contractOp } from "./steps.ts";

/** Who is attempting an operation: a session when it has one, and the label it is addressed by. */
export interface Actor {
	id?: string;
	label: string;
	/**
	 * Whether this session holds the board's seat.
	 *
	 * The seat is lead mode (`lib/mode-state.ts`), and `who()` is where it is composed, because
	 * that is the one place a session's own answer is built and the one place holding the context a
	 * mode read needs. It is a *fact*, not a permission: `leadAuthority` (`lead.ts`) is what reads
	 * it, for the two doors a lead has without holding the card — `mayMove`'s `plan → execute` and
	 * `mayTakeBack`'s reclaim — and the sign gates do not, because a sign is the person's act.
	 */
	seat?: boolean;
}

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
 * covered. Everything else is state: a lane, a contract, a sign, an owner, a block, a landing.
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
]);

/**
 * The name the bus shows for a holder's session id, when the caller could read it.
 *
 * A refusal that names a holder prints this rather than the label the card record captured: a
 * renamed session leaves the record holding a name nobody answers to, and a reader who sees it
 * concludes the holder is gone. It rides the op because `prepare` is the one funnel every surface
 * writes through, and the steps it calls are pure — none of them can ask the bus.
 *
 * Absent is "the caller could not read it", which prints the record's label as it always did. It is
 * a reading either way: nothing stored changes.
 */
export type HolderLabel = { ownerLabel?: string };

/** One named mutation of one card. */
export type CardOp =
	/** Pull a backlog card into `plan`: the only way a card starts moving. */
	| ({ kind: "claim" } & HolderLabel)
	/**
	 * Hand a pool card to `to`: the owner is recorded as given and the card enters `plan`. A held card
	 * is refused — `reclaim` is how it changes hands — and the handoff record rides the owner, because
	 * the door that sent the message is the one that knows whether it landed.
	 */
	| ({ kind: "assign"; to: CardOwner } & HolderLabel)
	| ({ kind: "release" } & HolderLabel)
	/**
	 * Change lane. `blockedBy` and `blocker` are what a block records, and `artifact` is the
	 * plan proof a card entering `execute` or `done` carries: each is read only by the lanes
	 * that ask for it. The proof is a question as often as an answer: a door hands over the way
	 * to find out, and the rule takes it where it asks — inside the store's locked pass.
	 */
	| ({
			kind: "move";
			lane: Lane;
			blockedBy?: unknown;
			blocker?: unknown;
			artifact?: ArtifactProof;
			/** What the door read about the branch a card landed on, for a move to `done`: the answer. */
			landed?: LandingVerdict;
			/** Whether a person may close it where no merge could be named, and their one line why. */
			instruction?: { text: string } | { error: string };
			/**
			 * What the bus says about the session holding the card, for a move to `done`.
			 *
			 * A review is the signature, so a close only records where a signed card went — and the one
			 * closer a vanished holder leaves is the lead's. `undefined` is "cannot tell": a bus that did
			 * not answer, or a fact bound to another owner.
			 */
			holder?: HolderFact;
	  } & HolderLabel)
	// `text` and the contract fields are whatever the model sent: the modules that own
	// them validate them, and the refusal they produce is the one the caller shows.
	| ({ kind: "note"; text: unknown } & HolderLabel)
	/**
	 * Write the contract and the plan it is executed against. `artifact` is what the caller
	 * proved: a resolved, existing plan file, or the sentence refusing it. The state machine
	 * decides — nothing here touches a filesystem — and a contract naming neither is refused,
	 * so a caller cannot skip the check by omitting it.
	 */
	| ({
			kind: "contract";
			artifact?: ArtifactProof;
			goal?: unknown;
			acceptance?: unknown;
			scopeOut?: unknown;
			verify?: unknown;
	  } & HolderLabel)
	/**
	 * Read the contract *and* the plan it names, and approve them: the lead, and never the card's
	 * holder; `text` is noted with the sign. `artifact` is what the caller proved about the plan, as
	 * `move` hands it in, so an approval cannot cover a plan file that is already gone.
	 */
	| ({ kind: "approve"; text?: unknown; artifact?: ArtifactProof } & HolderLabel)
	/**
	 * Sign the spot-check a session presented, in `execute`: the person's, never the card's holder.
	 * `text` is noted with the sign, and the run it records is the presentation's — this op carries
	 * none, because a sign vouches for a run somebody made rather than for one it might make.
	 */
	| ({ kind: "review"; text?: unknown; override?: unknown } & HolderLabel)
	/**
	 * Lend one session the pen for the ask it presented: the person's word, and theirs alone.
	 *
	 * `minutes` is the term, bounded by `DELEGATION_MINUTES`; absent is the default. The session and the
	 * word are not arguments — they are the presentation's and the lane's, because that is what the
	 * person is looking at when they type the word.
	 */
	| { kind: "delegate"; minutes?: number }
	/**
	 * Ask for the sign this lane owes, and sign nothing: the report a person's word answers.
	 *
	 * `text` is the account left with it, in the same write, and `verified` is the run the caller made
	 * — refused by `verify.ts` when it came back red, and checked here when it is not a record this
	 * board can read. `artifact` is the plan proof an approval's presentation covers, as `approve`
	 * hands one in.
	 */
	| ({
			kind: "present";
			sign: "approve" | "review";
			text?: unknown;
			artifact?: ArtifactProof;
			verified?: unknown;
	  } & HolderLabel)
	// Every field but `kind` is optional, and an absent one is left as it was: the page
	// sends the three it can show, and omitting a link must not clear it.
	| ({
			kind: "edit";
			title?: unknown;
			paths?: unknown;
			type?: unknown;
			breaking?: unknown;
			priority?: unknown;
			dependsOn?: unknown;
	  } & HolderLabel)
	/**
	 * Take a card back to `backlog`: the holder's own, the person's, the lead's, or — for anybody
	 * else — only when the bus says the owner has stopped. `holder` is what the caller found out
	 * about that session, bound to the owner it is about; absent is "cannot tell", and a caller
	 * that cannot tell only lets the lead take the card.
	 */
	| {
			kind: "reclaim";
			holder?: HolderFact;
			/**
			 * Set by the turn-start sweep, which is nobody acting.
			 *
			 * It decides one thing: a sign is withdrawn by the person who made it, and a sweep that runs as
			 * the seat is not that person (#836). A door that forgets to pass it keeps today's behaviour —
			 * the signer's own reclaim still withdraws — rather than silently gaining the sweep's rule.
			 */
			swept?: boolean;
	  }
	/**
	 * Record that the card was offered to the team: `team offer` broadcasts it on the bus
	 * and then writes this, because an event nobody answers otherwise leaves no trace.
	 */
	| ({ kind: "offer" } & HolderLabel)
	/**
	 * Set a pool card aside: the one line saying why, and the moment it was bounded to when the
	 * caller gave one. `until` is a width in milliseconds, added to the write's own clock by the
	 * step, so the record carries a moment rather than a spelling. A pool verb — no claim, no owner,
	 * no slot — which is what lets the seat, which cannot claim, say "not now".
	 */
	| ({ kind: "shelve"; note?: unknown; until?: unknown } & HolderLabel)
	/** Put a shelved card back in the pool: the lane never changed, so nothing but the field moves. */
	| { kind: "unshelve" }
	/**
	 * Set a finished card aside: the store moves its file out of the board, and the record
	 * itself is unchanged, because the pile its file lies in is the whole of the state.
	 */
	| { kind: "archive" }
	| ({ kind: "drop" } & HolderLabel)
	/**
	 * Record that a sign's message to the owner was settled: the bus took it, or there was nobody
	 * to tell. Written by the door that sent it, after it sent — a sign nobody heard leaves this
	 * absent, which is what lets a repeat sign owe the message again. Not a tool action: the gates
	 * dispatch it themselves, so nothing about it reaches the board's published surface.
	 */
	| { kind: "announced"; notice: NoticeField };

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

/** What one operation would write, or why it may not. */
export type Prepared = { error: string } | { fields: Partial<Card> | null; changed: boolean; notice?: NoticeKind };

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
 * a write would store, so `team` can find out whether a handoff is deliverable before it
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
		case "assign":
			return assign(card, op.to, board, config.wip, op.ownerLabel);
		case "release":
			return release(card, actor, op.ownerLabel);
		case "move":
			return move(card, op, actor, board, config, now);
		case "note":
			return note(card, op.text, actor, now, op.ownerLabel);
		case "contract":
			return contractOp(card, op, actor, board);
		case "approve":
			return approve(card, op, actor, now, board, config);
		case "review":
			return review(card, actor, now, config, op.text, op.override, op.ownerLabel);
		case "present":
			return present(card, op, actor, now, config);
		case "delegate":
			return delegate(card, op, actor, now);
		case "edit":
			return edit(card, op, actor, board);
		case "reclaim":
			return reclaim(card, actor, config, op.holder, op.swept);
		case "announced":
			return announced(card, op, actor, config, now);
		case "offer":
			return offer(card, now, board, config.wip, op.ownerLabel);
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
	for (const field of ["blocked", "offeredAt", "shelved", "review", "breaking"] as const) {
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
