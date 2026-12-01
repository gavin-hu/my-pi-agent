/**
 * The ask, and the presentation a person answers: the half of a sign a session may write.
 *
 * The record itself — what a sign is, who may write one, which one still speaks, and the two shapes a
 * card carries about one (`SignRequest`, `Delegation`) — is `board/sign.ts`'s, because it is the floor's
 * and reaches no rule. This module is the part above it: the gate that refuses a presentation, and the
 * rule that answers one.
 *
 * The announcement is the last part: a sign nobody heard is a gate nobody knows is open, so the card
 * records when the message was settled (`SignRecord.told`) and a repeat sign owes it again while absent.
 */

import type { SessionPresence } from "../session/roster.ts";
import { artifactRefusal } from "./artifact.ts";
import { type Card, type CardOwner, holds, MAX_NOTES, normalizeNote, owesHandoff } from "../board/card.ts";
import { cardRef } from "../board/card.ts";
import type { BoardConfig } from "./config.ts";
import { LANE_RULES } from "../board/lanes.ts";
import {
	contractApproved,
	type Contract,
	isVerification,
	type Lead,
	missingContractFields,
	TELL_FIELDS,
} from "../board/contract.ts";
import {
	currentReview,
	type Delegation,
	isLead,
	isPerson,
	signedAs,
	type SignKind,
	signRecord,
	type SignRequest,
	signStale,
} from "../board/sign.ts";
import { CardOp, Prepared } from "./rules.ts";
import type { Actor } from "../board/contract.ts";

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
 * A card's notes after one more, with {@link MAX_NOTES} kept and the rest counted: one body for the two
 * writers a note has, because the cap is the record's and a clipped list is the same arithmetic in both,
 * and a clipped list on a sign would be a different list from the one a note writes.
 */
export function appendNote(card: Card, by: string, at: number, text: string): Pick<Card, "notes" | "notesDropped"> {
	const notes = [...card.notes, { by, at, text }];
	const overflow = Math.max(0, notes.length - MAX_NOTES);
	return { notes: overflow === 0 ? notes : notes.slice(overflow), notesDropped: card.notesDropped + overflow };
}

/**
 * The note a signer leaves with the sign, in the same write.
 *
 * Validated after the gate, as `note` validates after the holder check: a card that cannot be
 * signed at all is the answer worth reading first. The gate asks this same rule before any run
 * (`reviewGate`); this call is what keeps a store reached some other way from recording a note it
 * cannot keep. It lives beside {@link appendNote} because a presentation writes its account by the
 * same rule, and the two notes are one arithmetic.
 */
export function signNote(
	card: Card,
	raw: unknown,
	actor: Actor,
	now: number,
): { fields: Partial<Card>; wrote: boolean } | { error: string } {
	if (raw === undefined) return { fields: {}, wrote: false };
	const parsed = normalizeNote(raw);
	if ("error" in parsed) return { error: parsed.error };
	return { fields: appendNote(card, actor.label, now, parsed.text), wrote: true };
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
 * Whether a call by this actor owes the card's owner the sign's message.
 *
 * A fresh stamp owes one. A repeat owes one only while the record says the first never landed:
 * that is the only way a failed send is ever re-sent, and a sign already heard owes nothing.
 */
export function owesAnnouncement(card: Card, sign: SignKind, actor: Actor, lead: Lead): boolean {
	const record = signRecord(card, sign);
	return record === undefined || !signedAs(record, actor, lead) || record.told === undefined;
}

/**
 * Record that a notice was settled, so the card stops owing it.
 *
 * For a sign the signer's own operation: `signedAs` is the gate. For a handoff there is no
 * signature — the door that wrote the owner announces it — so only the record's absence gates it.
 */
export function announced(
	card: Card,
	op: Extract<CardOp, { kind: "announced" }>,
	actor: Actor,
	config: BoardConfig,
	now: number,
): Prepared {
	const told = TELL_FIELDS[op.notice];
	// A sign is its own signer's to announce; a handoff has no signature, and only its absence gates.
	if (op.notice !== "assign") {
		const record = signRecord(card, op.notice);
		const named = op.notice === "approve" ? "approval" : "spot-check";
		if (record === undefined) return { error: `${cardRef(card.id)} has no ${named} to announce.` };
		if (!signedAs(record, actor, config.lead)) {
			return {
				error: `${cardRef(card.id)}'s ${named} is ${record.by}'s to announce, and this session is ${actor.label}.`,
			};
		}
	}
	if (told.read(card) !== undefined) return { changed: false, fields: null };
	return { changed: true, fields: told.patch(card, now) };
}

// --- The presentation -------------------------------------------------------

/** The word a lane's sign is named by, or `undefined` in a lane that owes none. */
export function signOfLane(card: Card): "approve" | "review" | undefined {
	if (card.lane === "plan") return "approve";
	if (card.lane === "execute") return "review";
	return undefined;
}

/** The presentation a card owes a sign for, while it still speaks for the card. */
export function liveRequest(card: Card): SignRequest | undefined {
	const request = card.contract?.request;
	return request === undefined || signStale(card, request) ? undefined : request;
}

/**
 * Why the person's word may not sign this card yet, or `undefined` when it may.
 *
 * Two refusals, and each names the call that fixes it: nothing was presented, or what was presented
 * is no longer what the card says. The second is `signStale`'s answer and not a second rule — the
 * same compare that stops an old signature speaking stops an old presentation being signed.
 */
export function requestRefusal(card: Card): string | undefined {
	const request = card.contract?.request;
	const word = card.lane === "plan" ? "approve" : "review";
	if (request === undefined) {
		return `${cardRef(card.id)} has nothing presented: \`board\` action \`${word}\` presents it, and this word signs it.`;
	}
	if (liveRequest(card) === undefined) {
		return `${cardRef(card.id)} changed since ${request.by} presented it — \`board\` action \`${word}\` presents it again.`;
	}
	return undefined;
}

/**
 * The contract with its presentation cleared, for the sign that answered it.
 *
 * A sign answers the presentation it read, so the request goes with the pen: a second sign needs a
 * second presentation, which is what keeps "somebody signed this" from being read off a request
 * nobody answered.
 */
export function answered(contract: Contract): Contract {
	if (contract.request === undefined && contract.delegation === undefined) return contract;
	const signed = { ...contract };
	delete signed.request;
	// The pen goes with the ask it answered: a grant outliving the sign it bought would be a second
	// signature waiting to happen.
	delete signed.delegation;
	return signed;
}

/**
 * The grant that lets this session sign this card now, or `undefined` when it has none.
 *
 * Three facts, and all three are the grant's: the session's id (never its name), the word it buys, and
 * a deadline still ahead. An expired grant is no grant — the whole point of lending one is that it
 * lapses — so this is one compare against the board's clock and no expiry sweep anywhere.
 */
export function grantFor(card: Card, actor: Actor, sign: "approve" | "review", now: number): Delegation | undefined {
	const grant = card.contract?.delegation;
	if (grant === undefined || actor.id === undefined) return undefined;
	if (grant.id !== actor.id || grant.sign !== sign || grant.until <= now) return undefined;
	return grant;
}

/** How long one delegation may last: a person's word for a task, not an open pen. */
export const DELEGATION_MINUTES = { default: 15, least: 1, most: 60 } as const;

/**
 * Lend one session the pen for one card and one word, or say why not.
 *
 * The session is the one that presented — the person is looking at that ask, so they name nobody — and
 * the word is the lane's, because a card owes one signature at a time. The term is bounded: a pen that
 * outlives the task is the role this card exists to take away.
 */
export function delegate(card: Card, op: Extract<CardOp, { kind: "delegate" }>, actor: Actor, now: number): Prepared {
	if (!isPerson(actor)) {
		return {
			error: `${cardRef(card.id)}'s pen is a person\'s to lend: \`/board delegate ${card.id}\` at the keyboard.`,
		};
	}
	const nothing = requestRefusal(card);
	if (nothing !== undefined) return { error: nothing };
	const request = card.contract?.request;
	const sign = signOfLane(card);
	if (request === undefined || sign === undefined)
		return { error: `${cardRef(card.id)} owes no signature to lend a pen for.` };
	if (request.id === undefined) {
		return {
			error: `${cardRef(card.id)} was presented by a session with no id, so a delegation cannot name it — present it again from a session the board can address.`,
		};
	}
	const minutes = op.minutes ?? DELEGATION_MINUTES.default;
	if (!Number.isInteger(minutes) || minutes < DELEGATION_MINUTES.least || minutes > DELEGATION_MINUTES.most) {
		return {
			error: `a delegation lasts between ${DELEGATION_MINUTES.least} and ${DELEGATION_MINUTES.most} minutes, and ${String(op.minutes)} is not one.`,
		};
	}
	const grant: Delegation = { id: request.id, label: request.by, sign, at: now, until: now + minutes * 60_000 };
	return { changed: true, fields: { contract: { ...(card.contract as Contract), delegation: grant } } };
}

/**
 * Why this session may not present the sign its card owes, or `undefined` when it may.
 *
 * One body for the two callers that ask before any work: {@link present} under the write, and the run
 * a presentation carries, which refuses before it starts a process. The order is the order a reader
 * meets them — the lane, then who may ask, then whether the gate is already open, then the contract
 * the request lives on, then the account it carries — because a refusal worth reading names the first
 * thing wrong rather than the last.
 */
export function presentGate(
	card: Card,
	sign: "approve" | "review",
	actor: Actor,
	config: BoardConfig,
	note?: unknown,
): string | undefined {
	const ref = cardRef(card.id);
	// The word decides which lane owes it, and says so in the sentence its own step would give: a
	// review asked for in `plan` is not an approval that lost its plan proof.
	if (sign === "approve" && card.lane !== "plan") {
		return LANE_RULES[card.lane].terminal
			? `${ref} is done; its contract is closed.`
			: `${ref} is in ${card.lane}; a contract is approved in plan.`;
	}
	if (sign === "review") {
		if (LANE_RULES[card.lane].terminal) return `${ref} is done; it cannot be reviewed.`;
		if (card.lane !== "execute") return `${ref} is in ${card.lane}; finished work is spot-checked in execute.`;
	}
	if (!holds(card, actor) && !isLead(actor, config.lead)) {
		return `${ref} is presented by its holder or the lead, and this session is ${actor.label}.`;
	}
	const contract = card.contract;
	if (sign === "approve") {
		if (contractApproved(contract)) return `${ref}'s contract is already approved.`;
		const missing = missingContractFields(contract);
		// One refusal for both shapes, as `approve` writes it: a card with no contract names every
		// line, and one with a blank line names the blank one.
		if (contract === undefined || missing.length > 0) {
			const gaps = missing.length === 0 ? "" : `: ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} missing`;
			return `${ref} has no contract to present yet${gaps}.`;
		}
	} else if (currentReview(card) !== undefined) {
		return `${ref} is already spot-checked.`;
	}
	// A card in execute always carries the contract it was executed against, but a file edited by hand
	// may not, and the request has nowhere to live without one.
	if (contract === undefined) return `${ref} has no contract, so there is nothing to present a run against.`;
	if (note !== undefined) {
		const parsed = normalizeNote(note);
		if ("error" in parsed) return parsed.error;
	}
	return undefined;
}

/**
 * Record what a session presented for the sign this card owes: the run, the account, and who asked.
 *
 * The gate is {@link presentGate}; this adds the two things only a caller can hand in — the plan an
 * approval covers, and the run a review keeps — and writes both onto the contract the sign will read.
 */
export function present(
	card: Card,
	op: Extract<CardOp, { kind: "present" }>,
	actor: Actor,
	now: number,
	config: BoardConfig,
): Prepared {
	const refused = presentGate(card, op.sign, actor, config, op.text);
	if (refused !== undefined) return { error: refused };
	const ref = cardRef(card.id);
	const contract = card.contract as Contract;
	// The plan is the approval's to prove: a spot-check is about work already done, and the `done`
	// move proves the plan then, so a review pays nothing for it.
	if (op.sign === "approve") {
		const unproved = artifactRefusal(card, op.artifact);
		if (unproved !== undefined) return { error: unproved };
	}
	if (op.verified !== undefined && !isVerification(op.verified)) {
		return { error: `${ref}'s presentation carries a run this board cannot read.` };
	}
	const noted = signNote(card, op.text, actor, now);
	if ("error" in noted) return { error: noted.error };
	const request: SignRequest = {
		...(actor.id === undefined ? {} : { id: actor.id }),
		by: actor.label,
		at: now,
		...(op.verified === undefined ? {} : { verified: op.verified }),
	};
	return { changed: true, fields: { contract: { ...contract, request }, ...noted.fields } };
}
