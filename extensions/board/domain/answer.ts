/**
 * The shapes the `board` tool registers and reports.
 *
 * `details` is the result's state: the card an action produced, the cards a list
 * read, the rollup when it was asked for, what an archive did, the sentence a sign's
 * message produced, and — on a refusal — the card as it was,
 * so a retry starts from the truth rather than from what the model thought it
 * knew. The renderer and the tool share these types, and nothing else: the op a surface hands in,
 * the state a rule prepares from it, and the proofs and verdicts a door read before the write are
 * stated here too, so a surface and a rule meet in one module rather than in the rule's own.
 */

import { type Card, type CardOwner, owesHandoff } from "../../../lib/shared/board/card.ts";
import type { Actor, NoticeField } from "../../../lib/shared/board/contract.ts";
import type { Lane } from "../../../lib/shared/board/lane.ts";
import { signRecord } from "../../../lib/shared/board/sign.ts";
import { toolError } from "../../../lib/kernel/host/tool-result.ts";
import type { DeliveryFailure } from "../../../lib/shared/session/client.ts";
import type { SessionPresence } from "../../../lib/shared/session/roster.ts";
import type { AnyVerb } from "../../../lib/shared/workflow/actions.ts";
import type { NoticeKind } from "./notice.ts";
import type { RoundSummary } from "./round.ts";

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
			/** What a park records: the one line saying why, and the bound the door resolved. */
			why?: unknown;
			until?: unknown;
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
	/**
	 * Answer the decision a parked card waits on: the ruling, and the lane it resumes in.
	 *
	 * A `move` with a reason, deliberately not a second lane machine: the pen says what it decided,
	 * and the card walks the transition its own record allows (#1133).
	 */
	| ({ kind: "decide"; lane?: Lane; why?: unknown; artifact?: ArtifactProof } & HolderLabel)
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
	 * Drop the spot-check a moved trunk outgrew, and keep everything else: the re-sign in one write.
	 *
	 * The holder's own act, in `execute`, and it carries no reason — a park is `resume`'s to answer and
	 * the contract and its approval are not this verb's to touch. What the dropped run covered is kept
	 * as a note, so the record still says what was read and when.
	 */
	| ({ kind: "resign" } & HolderLabel)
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
	 * Record that the card was offered: `hand` writes this and then sends it, and `to` names the peer
	 * it was addressed to, which is advice — the card stays ownerless and any claim is the acceptance.
	 */
	| ({ kind: "offer"; to?: CardOwner } & HolderLabel)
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
	 * Record the reviewed tree a landing was handed, before the merge that may not survive it.
	 *
	 * The one board write a landing makes, and it is a record rather than a result: `sha` is the commit
	 * the spot-check proved, `branch` the branch it was read on. Written by `land`'s door through the
	 * seam `land.ts` runs immediately before `merge`, so the close can resolve the merge from the chain
	 * when the process that pushed never writes again (#1161). Not a tool action.
	 */
	| { kind: "landing"; sha: string; branch: string; subject?: string; merge?: string }
	/**
	 * Record that a sign's message to the owner was settled: the bus took it, or there was nobody
	 * to tell. Written by the door that sent it, after it sent — a sign nobody heard leaves this
	 * absent, which is what lets a repeat sign owe the message again. Not a tool action: the gates
	 * dispatch it themselves, so nothing about it reaches the board's published surface.
	 */
	| { kind: "announced"; notice: NoticeField };

/** What one operation would write, or why it may not. */
export type Prepared = { error: string } | { fields: Partial<Card> | null; changed: boolean; notice?: NoticeKind };

/** A result the transcript renders and the page's routes mirror. */
export interface BoardDetails {
	action: AnyVerb;
	/** The serving session: the id Pi knows, and the name a card records. */
	me: Actor;
	/**
	 * Whether the read was narrowed to this session's own cards.
	 *
	 * Kept because the transcript says so: a listing that answers "what am I holding" draws
	 * those rows in the accent, and a listing that answers "what is on the board" does not
	 * pretend every row is the reader's.
	 */
	mine?: boolean;
	/** The board a `list` read, in lane order: the slice its filters asked for. */
	cards?: Card[];
	/**
	 * Whether a filter made that read a slice rather than the board.
	 *
	 * Kept because the rows say so: a slice is drawn above the rollup that covers it, and a
	 * read that asked for the board draws no listing beside one.
	 */
	narrowed?: boolean;
	/** The card an action produced, or the one a refusal left untouched. */
	card?: Card;
	/** The peers a message reached, in the order the bus wrote them. */
	delivered?: string[];
	/** The peers a message could not be written for. */
	failed?: DeliveryFailure[];
	/** Delivered peers whose record says they are not watching, so the mail waits for their next turn. */
	notListening?: string[];
	/** Delivered peers whose record has aged out, so nothing says they are still there. */
	quiet?: string[];
	/**
	 * Which gate a `present` asked for, so the todo nudge can tell a run from a request.
	 *
	 * `present` is the one verb whose effect depends on the lane it was asked in: the review gate runs the
	 * contract's command, the approval gate writes nothing but the board.
	 */
	sign?: "approve" | "review";
	/** The lead's rollup, only for `list` with `round`. */
	round?: RoundSummary;
	/** The id a `drop` removed. */
	dropped?: string;
	/** What an `archive` did, card by card: the outcome the collapsed line states. */
	archive?: ArchiveOutcome;
	/**
	 * What a sign's message to the card's owner produced: `told api-core`, that sentence with the
	 * peer's watch in it, or the one saying it was not told. Absent when nothing was sent — no
	 * owner, or a sign that wrote no fresh stamp.
	 */
	told?: string;
	/**
	 * What the bus's path claims did as this write crossed a lane — `claimed 2 paths`, a path
	 * another session holds, or the sentence saying the claim could not be made. Absent when the
	 * write stayed in its lane, the card names no paths, or no bus is loaded.
	 */
	held?: string;
	/** A refusal's reason, which the renderer draws instead of the details. */
	error?: string;
}

/**
 * What an `archive` did, in every answer a call can give.
 *
 * One shape for the single card and the sweep, because they are the same question asked
 * over one card or the board: a result that stated its own outcome in the text and
 * nothing in the details drew a listing count instead, and a sweep that failed on a card
 * read as if it had not. It is also the sweep's own return shape, so the sentence a model
 * reads and the line a reader sees are drawn from one record rather than two.
 */
export interface ArchiveOutcome {
	/** The ids it set aside, in the order it moved them. */
	moved: string[];
	/** Finished cards a live link kept on the board: an open card still waits on them. */
	kept: string[];
	/** Finished cards a bound left on the board, because they finished more recently than it. */
	held: string[];
	/** The bound as it was written, so `held` can be read against it; absent from a sweep of everything. */
	bound?: string;
	/** The cards it could not set aside, and why: a move that changed underneath it. */
	failed: Array<{ card: string; error: string }>;
	/** The one card a repeated call found already aside: a no-op, not a failure. */
	already?: string;
}

/**
 * One refusal: the reason for the model, the state for the renderer.
 *
 * A refusal carries the card it left alone, because the store hands one back for a refused write:
 * the next call starts from the truth rather than from the caller's guess.
 */
export function refusal(action: AnyVerb, me: BoardDetails["me"], message: string, card?: BoardDetails["card"]) {
	return toolError(message, {
		action,
		me,
		error: message,
		...(card === undefined ? {} : { card }),
	});
}

/**
 * What one run answered.
 *
 * `exit` is the command's own code, or `-1` when there was none to have — a spawn that failed,
 * a command killed at the bound. `output` is the clipped tail of stdout and stderr merged, so a
 * refusal can name what broke; it is never recorded on a card.
 */
export interface VerifyOutcome {
	exit: number;
	output: string;
	/** True when the bound stopped it, which is a failure whatever the exit says. */
	killed: boolean;
}

/** One run of `command` in `cwd`. The seam every suite drives instead of a real process. */
export type VerifyRun = (command: string, cwd: string) => Promise<VerifyOutcome>;

/** The plan a card is executed against, proved to exist in this host's store. */
export interface PlanArtifact {
	/**
	 * What the card records for this plan: the fact's own subject, and the one thing the gate compares.
	 *
	 * A contract carries the plan's name inside the store — `2026-10-26-1008-the-query.md`, not
	 * `~/.pi/agent/plans/<key>/…` — which is what makes the record portable, because every host
	 * joins a name to its own store. A re-check carries the record the card already holds, verbatim,
	 * so a fact proved for one record cannot open a card whose record is another, and a card whose
	 * plan changed between the read and the write is refused rather than forced. A record written
	 * before names were kept is an absolute path, and comes back as it was read.
	 */
	record: string;
}

/**
 * The resolved path, or the sentence refusing it.
 *
 * A union rather than two fields, so the tool hands the state machine one fact and the
 * state machine decides which refusal a caller hears first — an owner-check that fails
 * should be heard before a path that does not resolve.
 */
export type ArtifactCheck = PlanArtifact | { error: string };

/**
 * What a caller knows about a card's plan, or the way to find out.
 *
 * A door proves a plan before `store.mutate` is called, and the board's lock is taken after that:
 * the fact a door holds is a fact about a moment the write has already left. So a door hands over
 * the question instead, and the rule asks it where the answer is needed — `applyOp` runs inside the
 * locked pass, so the stat happens there by construction and the store never has to know where the
 * plan store is. A caller that already holds an answer may still hand the fact itself.
 */
export type ArtifactProof = ArtifactCheck | (() => ArtifactCheck);

/** Why no merge could be named: what a refusal may offer, in the one place both read it. */
export type LandingShape = "moved" | "ancestor" | "unlanded" | "before-execute" | "declared" | "landed";

/**
 * What a `done` move is handed: the landing it names, the sentence refusing one, or the fact that
 * there was nothing to prove.
 *
 * The proof is a question and this is its answer, decided where the chain was read. `applyOp` applies
 * it rather than asking again, which is why `steps.ts` needs no landing module at all. `none` is a
 * fact, not an omission: a spot-check whose run named no commit, or a branch with nothing on it, has
 * nothing for the gate to prove — while a caller that hands no verdict at all is refused as
 * unchecked, the way a missing plan proof is.
 */
export type LandingVerdict =
	| { landing: { sha: string } }
	/**
	 * A refusal, with the shape that says which doors it opens and — when the chain declared a merge
	 * for a card with no sign — the landing an accepted instruction records instead of one.
	 *
	 * The shape is the chain's answer and travels with every refusal a door reads, so the write applies
	 * `landingGate`'s rule rather than a copy of it. `undefined` is an older payload, and reads as the
	 * permissive half it always was.
	 */
	| { refusal: string; shape?: LandingShape; landed?: { sha: string } }
	| { none: true };

/**
 * What the caller found out about the session holding a card, bound to the owner it is about.
 *
 * The binding is the point: a fact about one session must not take another session's card, so a
 * fact computed for an owner the lock no longer reads is no fact at all.
 */
export interface HolderFact {
	/** The owner the state was computed for. */
	owner: CardOwner;
	/** What the bus said about it; `quiet` and `gone` are the two that let a peer take the card. */
	state: SessionPresence;
}

/**
 * Whether the card's ledger is missing the record of a notice somebody owed it.
 *
 * A state about the card, not a decision about a write: `notices.ts` asks whether *this* call owes
 * one, and `isUntold` asks whether the card still reads as never told. Two notices make that true: a
 * handoff the bus never took, wherever the card sits, and the sign that opens the move the card is on
 * — `approve` in `plan`, `review` in `execute`. The lead's rollup groups these cards and the
 * transcript's row says so on the card, so the rule is stated here once for both of them.
 */
export function isUntold(card: Card): boolean {
	if (owesHandoff(card)) return true;
	if (card.lane !== "plan" && card.lane !== "execute") return false;
	const record = signRecord(card, card.lane === "plan" ? "approve" : "review");
	return record !== undefined && record.told === undefined;
}

/**
 * What a session holding the seat is told when it reaches for work the seat cannot do.
 *
 * One body for the live gates and for the tool-call refusal: the seat narrows the tool set rather
 * than granting judgement, so a call it cannot make is answered by the seat's own name and the one
 * door that gives it back.
 */
export function seatCannot(action: string): string {
	return `The seat is coordination: \`/lead drop\` gives it back before ${action}.`;
}
