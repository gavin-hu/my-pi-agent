/**
 * The board record's shared shapes.
 *
 * The record, its gates and its sign all read these facts; keeping the shapes in one leaf lets
 * the record, lane, contract, settings and sign modules depend on them without guarding each
 * other's fields in both directions.
 */

import type { EscalationMark } from "./escalation.ts";
import type { Verification } from "./verification.ts";

/** Who answers the pen's gates: the person at the keyboard, or the lead's own judgement. */
export type BoardAuthority = "person" | "lead";

/** The rule a contract delegates a check under: open to anyone, the lead's, or closed. */
export type ContractRule = "open" | "lead" | "closed";

/** The default each delegated check applies when a card states none. */
export interface TeamContractConfig {
	deps: ContractRule;
	tests: ContractRule;
	paths: ContractRule;
}

/** The seat a session holds, when it holds one: absent is a peer. */
export type SeatStanding = "held";

/** Who is attempting an operation: a session when it has one, and the label it is addressed by. */
export interface Actor {
	id?: string;
	label: string;
	/**
	 * Which seat this session holds: absent for a peer, `held` for the coordination seat.
	 *
	 * `who()` is where it is composed, from the lease on disk (`workflow/session.ts`), because that is
	 * the one place a session's own answer is built and the one place holding the context a read
	 * needs. It is the *authority* the lead doors read — `mayMove`'s `plan → execute`,
	 * `mayTakeBack`'s reclaim, and `presentGate`'s second presenter — and the sign gates do not,
	 * because a sign is the person's act or a session's under a granted pen.
	 */
	seat?: SeatStanding;
	/**
	 * Whether this session is on the round's bus record: the membership whose absence makes a plain
	 * review unavailable to an independent reviewer. Absent for an unjoined session and a non-member.
	 */
	member?: true;
}

/** A rejected field, phrased for the model: what was wrong, not that something was. */
export type FieldError = { error: string };

/** The lanes, in the order the page, the rollup, and the transcript read them. */
export type Lane = "backlog" | "plan" | "execute" | "blocked" | "done";

/**
 * Why a card is parked: who set it aside, when, why, and — when the caller said so — until when.
 *
 * One record for the lane and the pool, because a park is one decision: an owned card waits on a
 * decision, and a card in the pool is set aside, and neither is work anybody can pick up. `why`
 * is what a reader acts on; `until` is a moment, computed by the write from the caller's `30d`,
 * never a spelling — a passed moment moves nothing and is only what the card's own line prints.
 * `person` is the one brake a session cannot lift: a person at the keyboard parked it.
 */
export interface Waiting {
	/** Why it is parked, in one line: the reason a reader acts on, and what the round prints. */
	why: string;
	/** The label of whoever parked it. */
	by: string;
	/** When it was parked, on the board's clock; kept when a repeat fixes the reason. */
	at: number;
	/** The moment it was bounded to, when the caller gave one; a passed moment moves nothing. */
	until?: number;
	/**
	 * Whether a person's own word is what parked it: the human brake (#1133).
	 *
	 * A label cannot say this — a person's actor is a name like any other — and the difference is the
	 * whole rule: the pen may lift a park it made or a session made, and never one a human did.
	 */
	person?: true;
	/** The escalation this park recorded, when it asked the person rather than the lead. */
	escalation?: EscalationMark;
}

/** The kinds of work a card can be, each named by what it delivers. */
export type CardType = "feature" | "bug" | "refactor" | "docs" | "test" | "chore";

/** One priority a card can carry. */
export type Priority = "high" | "normal" | "low";

/** Who holds a card: the session id when it is known, and always the label it is addressed by. */
export interface CardOwner {
	/** Session id, when the claim came from a live session. */
	id?: string;
	/** The bus label, which is what a peer is addressed by. */
	label: string;
	/**
	 * The handoff that made this owner, when one did; a claim's owner has none, and `told` absent
	 * means the bus never took the message. A released card carries none — the owner it lived on is gone.
	 */
	handoff?: Handoff;
}

/** One note: who wrote it, when, and what it says. */
export interface CardNote {
	by: string;
	at: number;
	text: string;
}

/**
 * One lane a card has been in, when it got there, and who moved it.
 *
 * `updatedAt` moves on every write, so it answers "when was this last touched", not
 * "how long has this been blocked": a note filed against a blocked card resets it. A
 * transition is recorded only when the lane actually changes, which is the fact the
 * page needs and the one a reader has no way to reconstruct.
 */
export interface CardTransition {
	lane: Lane;
	at: number;
	by: string;
	/**
	 * What the card was parked on, when the lane entered is `blocked`.
	 *
	 * The present park is deleted when the card leaves `blocked`, so without this the
	 * answer to "why did this sit for two days" dies with the resume. The log keeps it for
	 * as long as the transition lives, which is the same bounded history as every other transition.
	 */
	waiting?: Waiting;
}

/**
 * A handoff, and whether the bus took its message.
 *
 * `told` means the bus wrote the message, not that its owner read it: mail is pruned after a day, so
 * this record can only answer for the moment of the handoff.
 *
 * **No verb writes one since #1133.** A hand offers a card and never makes a peer its owner, so the
 * reader here is for a card a build before that one wrote: `isOwner` still accepts the record, and a
 * row still prints `not told` beside it, rather than refusing a file the board already holds.
 */
export interface Handoff {
	/** When the handoff was recorded. */
	at: number;
	/** When the bus settled the message it carried; absent while it never did. */
	told?: { at: number };
	/**
	 * The bus could not name the session this handoff was written for, so the owner has no id.
	 *
	 * It withdraws authority, never addressability: `holds` refuses a label match against this owner,
	 * while the announce path still sends to the label it carries. A reader that took "unresolved"
	 * for "unreachable" would look for a bug that is not there.
	 */
	unresolved?: true;
}

/** The two signs a card carries. */
export type SignKind = "approve" | "review";

/**
 * Which hand answers a card's gate on this board: the keyboard, the seat, or a seat nobody here holds.
 *
 * One rule for the four sentences that name a signer — a refusal (`workflow/lead.ts`), the move gate's
 * missing line (`SIGN_WORDS`), `card present`'s next line, and the notice a sign owes. Read apart, a
 * setting and a seat printed two answers to one question: a `lead` board told a session without the
 * seat to set `pen.who`, which already said `lead`.
 *
 * `person` is the setting's own word and the keyboard's hand, so it answers for a session on a
 * `person` board *and* for one holding the seat there: the block is the setting, and the remedy is
 * the keyboard. `unheld` is the one state a session cannot fix by itself, which is why it is a shape
 * of its own rather than a refusal spelled twice.
 */
export type PenHand = "person" | "seat" | "unheld";

/** Who read something and when: an approval of a contract, or a spot-check of finished work. */
export interface SignRecord {
	/** Who signed, as the file records it: the session's label, or {@link PERSON_SIGN}. */
	by: string;
	/** When it signed. */
	at: number;
	/**
	 * `true` when the person at the keyboard signed, rather than a session.
	 *
	 * The mark is the whole identity a repeated sign is compared against, and the reason a session
	 * cannot wear the person's word: only the person's actor writes one.
	 */
	person?: true;
	/**
	 * Which office answered: the person at a keyboard, the lead the board's setting names, or an
	 * independent reviewer answering a plain review.
	 *
	 * Absent on a record written before the office had a word — the `person` mark is the older way the
	 * same question was answered, so a reader falls back to it rather than guessing.
	 */
	authority?: "person" | "lead" | "reviewer";
	/**
	 * The one line saying why the gate was overridden, in the signer's words, and absent when it
	 * was not: a sign that carries this is a close made by instruction, and a reader says so.
	 */
	byInstruction?: string;
	/**
	 * When the sign's message to the card's owner was settled, and absent while it is still owed.
	 *
	 * Settled means the bus took the message, or there was no owner to tell: a send that failed
	 * leaves this absent, which is what makes a repeat sign the way it is ever re-sent. A sign
	 * written before this field existed carries none either, so a reader says "not told" only
	 * where that could still change — a gate that is open.
	 */
	told?: { at: number };
	/**
	 * What the signer's own call ran, when the contract named a command: the acceptance is a
	 * fact about a run, so the file keeps the command, its exit, when it finished, and the commit
	 * the board was on. A source that is not a run (`byInstruction`) carries none.
	 */
	verified?: Verification;
	/**
	 * The digest of what the signer was shown, and the whole of "does this sign still speak".
	 *
	 * A sign is a judgement about one promise, so the record says which promise it read:
	 * {@link promiseEvidence} at the moment of signing, kept as arithmetic rather than as a moment.
	 * Absent on a sign a build before this one wrote — including every v2 file, whose
	 * `readCard` stamps it — because no write of that build recorded one.
	 */
	evidence?: string;
}

/**
 * What a session presents: the half of a sign a presenter may write, and the pen is not in it.
 *
 * A request is a sign without the marks only a pen can add — no `person`, no `delegated`, no `told`, no
 * `byInstruction` — so the two staleness rules read one shape: `signStale` takes a sign and is handed
 * this unchanged, and a request that outlived the card's own state stops speaking by the same compare.
 */
export interface SignRequest {
	/** The session's id, when the host reports one: what a delegation names. */
	id?: string;
	/** The presenter's name, as the card records it. */
	by: string;
	/** When the ask was made. */
	at: number;
	/** The run the presenter's own call made, when there was one. */
	verified?: Verification;
}

/** One line of a contract. */
export type ContractField = "goal" | "acceptance" | "scopeOut" | "verify";

/** One delegation field. */
export type ContractDelegationField = "authority" | "deps" | "tests" | "paths";

/** The delegation a contract may state, each optional for a contract stored before it existed. */
export type ContractDelegation = Partial<Pick<Contract, ContractDelegationField>>;

/** The fields one contract write may change: the four promise lines and the four delegation fields. */
export type ContractWrite = Partial<Record<ContractField, string>> & ContractDelegation;

/** What a card promises before it may be executed. */
export interface Contract {
	/** What the feature is for, in one line. */
	goal: string;
	/** How a reader can tell it is done, in one line. */
	acceptance: string;
	/** What this deliberately does not do, so a reviewer does not ask for it. */
	scopeOut: string;
	/**
	 * The command that proves the acceptance, and the run its spot-check keeps.
	 *
	 * Absent only on a contract stored before the line was required: a complete contract names
	 * one, and a card that names none is refused a sign rather than taken on trust.
	 */
	verify?: string;
	/** Who approved this wording, and when. Absent until somebody who does not hold the card reads it. */
	approved?: SignRecord;
	/**
	 * What a session presented for the sign this card owes, while no pen has written it yet.
	 *
	 * It rides the contract because that is the record a sign is about — an approval names a wording,
	 * so a changed line drops the presentation by construction, exactly as {@link mergedContract}
	 * drops the approval — and a spot-check's request is cleared by the sign that answers it.
	 */
	request?: SignRequest;
	/** The highest authority a card's gates may spend, clamped under the board's own. */
	authority?: BoardAuthority;
	/** Which check the card delegates: deps, tests and paths are recorded and shown, never executed automatically. */
	deps?: ContractRule;
	tests?: ContractRule;
	paths?: ContractRule;
}

/**
 * The reviewed tree a landing was handed, recorded on the card before the merge it may not survive.
 *
 * `landed` names the merge that carried the work, and it cannot be written before that merge exists.
 * This is the other half, and the one a dead process must not take with it: the commit the seat's
 * landing was handed and the branch the spot-check read it on, so a close with no sign left can still
 * resolve the merge the chain declares. `sha` is the reviewed commit, never a merge (#1161).
 */
export interface CardLanding {
	/** The reviewed commit: the tree the presentation's run proved. */
	sha: string;
	/** The branch that tree was checked out on, as the presentation recorded it. */
	branch: string;
	/**
	 * The merge subject the landing was handed, when the presentation signed one.
	 *
	 * Optional because a card can be in `execute` with an older sign: the landing then refuses with a
	 * re-present rather than recording words nobody signed.
	 */
	subject?: string;
	/** When the landing took the record, on the board's clock. */
	at: number;
}

/** One feature on the board. */
export interface Card {
	/** Schema version; an unknown value is refused rather than guessed at. */
	v: 3;
	/** `"4"`, shown as `#4`. Allocated by the store, never by a caller. */
	id: string;
	/** One line, ≤ {@link MAX_TITLE} — the feature's outcome. */
	title: string;
	lane: Lane;
	owner?: CardOwner;
	/** Repository-relative hints, never claims. */
	paths: string[];
	/**
	 * The plan the work is done against, once one is recorded: its name in this repository's store.
	 */
	planPath?: string;
	/**
	 * The digest of the plan's words as they read now, stamped by the board's card read.
	 *
	 * Derived, never authored: an approval covers the plan's text as well as the promise, so the
	 * reader that has the plan store hands this to `speaks()`. Absent when the card names no plan
	 * or the plan cannot be read, which is what makes an unreadable plan a stale sign rather than
	 * a speaking one.
	 */
	planDigest?: string;
	/** What the card promises before it may be executed, and who approved that wording. */
	contract?: Contract;
	/** Who spot-checked the finished work, and when: what a move to `done` requires. */
	review?: SignRecord;
	/** The merge the reviewed commit became; absent when the card closed by instruction. */
	landed?: { sha: string; at: number };
	/** The reviewed tree a landing was handed, written before the merge that may not survive it (#1161). */
	landing?: CardLanding;
	/**
	 * What the card is parked on, when it is.
	 *
	 * A dependency is a different thing, and `waits` is what refuses a claim; this is the
	 * human decision a card was parked on. Absent unless the card is parked, and deleted
	 * when it resumes — the transition log keeps what it was.
	 */
	waiting?: Waiting;
	/**
	 * When this card was last offered, and to whom when the offer named a peer.
	 *
	 * An offer is a bus event and an event leaves nothing behind, so this is the one fact it can
	 * leave: a claim, a release or a move clears it, and a record here means the offer is open.
	 * `offeredTo` is advice, never a claim — the named session hears first and anyone may still
	 * take the card, because the session that offered it holds no veto.
	 */
	offeredAt?: number;
	offeredTo?: CardOwner;
	/** How urgent the feature is; absent reads as {@link DEFAULT_PRIORITY}. */
	priority?: Priority;
	/** What the card changes about the package, when it was recorded; absent draws nothing. */
	type?: CardType;
	/**
	 * Whether an existing user must change something because of this card.
	 *
	 * Independent of the type — a feature can add and break, a fix can fix and break, a
	 * refactor cannot — and absent reads as false, because most cards break nobody.
	 */
	breaking?: boolean;
	/** Ids of the cards this one waits for; absent reads as none. */
	dependsOn?: string[];
	/** The last {@link MAX_NOTES} notes, oldest first. */
	notes: CardNote[];
	/** How many notes dropped off the front, so a reader knows history was elided. */
	notesDropped: number;
	/**
	 * The lanes this card has been in, oldest first: the last {@link MAX_LOG} transitions.
	 *
	 * Absent on a card written before this field existed, which is why every reader goes
	 * through {@link laneSince} rather than reading the list directly.
	 */
	log?: CardTransition[];
	/** How many transitions dropped off the front, so a reader knows the log was elided. */
	logDropped?: number;
	/** Bumped per write: the readers' change signal, never compared on the write path. */
	rev: number;
	createdAt: number;
	updatedAt: number;
	/** The label of whoever wrote this revision. */
	by: string;
}

/** A card's landing: the merge commit that carried it, and when the board recorded it. */
export interface Landing {
	/** The merge that carried the review, or the reviewed commit when it is itself a landing. */
	sha: string;
	/** When the board recorded it, on the board's clock. */
	at: number;
}
