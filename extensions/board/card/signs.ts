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

import { artifactRefusal } from "./artifact.ts";
import { type Card, holds, MAX_NOTES, normalizeNote } from "../../../lib/record/board/card.ts";
import { cardRef } from "../../../lib/record/board/card.ts";
import { terminal } from "../../../lib/record/board/lane.ts";
import {
	type Contract,
	isVerification,
	missingContractFields,
	TELL_FIELDS,
} from "../../../lib/record/board/contract.ts";
import { signedAs, type SignKind, signRecord, type SignRequest, speaks } from "../../../lib/record/board/sign.ts";
import type { CardOp, Prepared } from "./answer.ts";
import type { Actor } from "../../../lib/record/board/contract.ts";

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
 * Whether a call by this actor owes the card's owner the sign's message.
 *
 * A fresh stamp owes one. A repeat owes one only while the record says the first never landed:
 * that is the only way a failed send is ever re-sent, and a sign already heard owes nothing.
 */
export function owesAnnouncement(card: Card, sign: SignKind, actor: Actor): boolean {
	const record = signRecord(card, sign);
	return record === undefined || !signedAs(record, actor) || record.told === undefined;
}

/**
 * Record that a notice was settled, so the card stops owing it.
 *
 * The signer's own operation: `signedAs` is the gate, so a peer cannot settle a sentence another
 * session owes.
 */
export function announced(card: Card, op: Extract<CardOp, { kind: "announced" }>, actor: Actor, now: number): Prepared {
	const told = TELL_FIELDS[op.notice];
	const record = signRecord(card, op.notice);
	const named = op.notice === "approve" ? "approval" : "spot-check";
	if (record === undefined) return { error: `${cardRef(card.id)} has no ${named} to announce.` };
	if (!signedAs(record, actor)) {
		return {
			error: `${cardRef(card.id)}'s ${named} is ${record.by}'s to announce, and this session is ${actor.label}.`,
		};
	}
	if (told.read(card) !== undefined) return { changed: false, fields: null };
	return { changed: true, fields: told.patch(card, now) };
}

// --- The presentation -------------------------------------------------------

/**
 * The word a lane's *presentation* is named by, or `undefined` in a lane that cannot make one: narrower
 * than `signWord` on purpose, since a `done` card takes a spot-check by instruction and nobody presents
 * work in a lane the work has left.
 */
export function signOfLane(card: Card): "approve" | "review" | undefined {
	if (card.lane === "plan") return "approve";
	if (card.lane === "execute") return "review";
	return undefined;
}

/** The presentation a card owes a sign for, while the lane it is in can still write one. */
export function liveRequest(card: Card): SignRequest | undefined {
	// The ask belongs to the lane that can answer it (#1332): `signOfLane` is that lane's own rule, so a
	// card in the pool, a park or the history carries no live request even though its record keeps one.
	// That is what stops a released card advertising a keystroke the lane refuses, and what makes a
	// parked card's ask go quiet until it resumes. The request itself is left to the write that ends it —
	// a sign that answered it (`withoutRequest`), or a release that took the card out of its lane.
	return signOfLane(card) === undefined ? undefined : card.contract?.request;
}

/**
 * Why the person's word may not sign this card yet, or `undefined` when it may.
 *
 * One refusal: nothing was presented. A presentation the card has outgrown is gone from the contract
 * rather than stale, so there is nothing else to compare.
 */
export function requestRefusal(card: Card): string | undefined {
	const request = card.contract?.request;
	if (request === undefined) {
		return `${cardRef(card.id)} has nothing presented: \`card\` action \`present\` asks, and this word signs it.`;
	}
	return undefined;
}

/**
 * The contract with its presentation cleared: a sign that answered the ask, or a release that took the
 * card out of the lane the ask belonged to.
 *
 * A sign answers the presentation it read, so the request goes with the pen: a second sign needs a
 * second presentation, which is what keeps "somebody signed this" from being read off a request nobody
 * answered. The pen that answers is `board.authority`'s — the person's, or the lead's — and neither is a
 * grant that outlives the ask. A release clears the same field for the other reason: the pool holds no
 * signature, so the ask does not travel with the card (`releasedSigns`).
 */
export function withoutRequest(contract: Contract): Contract {
	if (contract.request === undefined) return contract;
	const signed = { ...contract };
	delete signed.request;
	return signed;
}

/**
 * The sign facts a release clears, because they are about work this card no longer is.
 *
 * A review is a statement about work finished in `execute`, and a card its own holder hands back is not
 * finished; a `reclaim` keeps the sign instead, because only its signer withdraws it (`lead.ts`). The
 * present is the ask its lane held, so it goes with the lane: the pool writes no signature, and a card
 * re-claimed into `execute` on its old approval must not offer a spot-check for a run this execution
 * never made (#1332).
 */
export function releasedSigns(card: Card): Partial<Card> {
	return {
		review: undefined,
		...(card.contract === undefined ? {} : { contract: withoutRequest(card.contract) }),
	};
}

/**
 * Drop the spot-check a moved trunk outgrew: the re-sign, as one write.
 *
 * A sign covers a commit, not a branch. When the base moves after a spot-check, `land` refuses — the
 * branch is no longer the tree that was read — and the run has to be made again at the new tip. The
 * repair used to be a lane bounce, `park` then `resume`, which said "my tree changed" in the lane
 * meant to say "waiting on a person" and dropped the review on the way out: the write that made room
 * for the new run was the write that deleted the old one, in four calls.
 *
 * This is that one fact and nothing else. The review goes, the contract and its approval stay, the
 * owner keeps the card, and the lane re-derives from an approval this write left speaking — so the
 * holder is back in `execute` with nothing to present, which is exactly what `present` then answers.
 * `waiting` is deliberately untouched: a park is `resume`'s door, and a human's brake is lifted by a
 * person, never by a session reaching for its own review.
 *
 * What the run said is kept in the history instead of being thrown away: the note names the commit
 * the superseded spot-check covered, so the card still answers what was read and when. Nothing here
 * runs a command or reads a tree — the tip is `land`'s fact, and `present` is where a run is made.
 */
export function reSign(card: Card, op: Extract<CardOp, { kind: "resign" }>, actor: Actor, now: number): Prepared {
	const ref = cardRef(card.id);
	// The person's brake is not lifted here, and neither is a park: `resume` answers one, and this verb
	// owns a single fact. A parked card is told the door that answers it before it is told anything else.
	if (card.lane === "blocked") {
		return {
			error: `${ref} is parked; \`resume\` it first — a park is answered there, and this call drops only a spot-check.`,
		};
	}
	if (card.lane !== "execute") {
		return {
			error:
				card.lane === "done"
					? `${ref} is done; nothing is left to sign.`
					: `${ref} is in ${card.lane}; a re-sign drops the spot-check a run made, and this lane has none to drop — \`present\` asks for the signature it owes.`,
		};
	}
	if (!holds(card, actor)) {
		const owner = card.owner;
		const named =
			op.ownerLabel ?? (owner === undefined ? "another session" : owner.label !== "" ? owner.label : owner.id);
		return { error: `${ref} is held by ${named}; only its holder re-signs it.` };
	}
	const review = card.review;
	if (review === undefined) {
		return {
			error: `${ref} owes no re-sign: there is no spot-check to drop — \`present\` it, and \`/board sign ${card.id}\` answers.`,
		};
	}
	const sha = review.verified?.sha;
	const superseded = sha === undefined ? "the spot-check" : `the spot-check at ${sha.slice(0, 7)}`;
	return {
		changed: true,
		fields: { review: undefined, ...appendNote(card, actor.label, now, `re-signs: ${superseded} is superseded`) },
	};
}

/**
 * What an edit's reply says it ended: the sign the merge subject moved out from under, or the run a presentation
 * had already made.
 *
 * The two are one fact at two stages, so the sentence is one body: `#1535` cost a second signature because a
 * holder who retitled a spot-checked card read "edited" and learned the truth at the next refusal. `undefined` is
 * the ordinary answer — a write that ended nothing says nothing.
 *
 * The card is named one way throughout, `cardRef`'s, so the sentence greps as itself. What it tells the holder to
 * type is the next door the lane actually opens: a parked card is resumed before it can present, and naming
 * `present` there would send it to a refusal.
 */
export function droppedLine(before: Card, after: Card): string | undefined {
	const ref = cardRef(after.id);
	const next =
		after.lane === "blocked" ? `\`card resume ${ref}\` first, then \`card present ${ref}\`` : `\`card present ${ref}\``;
	if (before.review !== undefined && after.review === undefined) {
		return `${ref}'s merge subject moved: the spot-check (and any presented ask) is gone — ${next} makes the new run.`;
	}
	if (before.contract?.request !== undefined && after.contract?.request === undefined) {
		return `${ref}'s merge subject moved: the presented run is gone — ${next} makes the new one.`;
	}
	return undefined;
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
export function presentGate(card: Card, sign: "approve" | "review", actor: Actor, note?: unknown): string | undefined {
	const ref = cardRef(card.id);
	// The word decides which lane owes it, and says so in the sentence its own step would give: a
	// review asked for in `plan` is not an approval that lost its plan proof.
	if (sign === "approve" && card.lane !== "plan") {
		return terminal(card.lane)
			? `${ref} is done; its contract is closed.`
			: `${ref} is in ${card.lane}; a contract is approved in plan.`;
	}
	if (sign === "review") {
		if (terminal(card.lane)) return `${ref} is done; it cannot be reviewed.`;
		if (card.lane !== "execute") return `${ref} is in ${card.lane}; finished work is spot-checked in execute.`;
	}
	if (!holds(card, actor) && actor.seat === undefined) {
		return `${ref} is presented by its holder or the seat, and this session is ${actor.label}.`;
	}
	const contract = card.contract;
	if (sign === "approve") {
		if (speaks(card, "approve") !== undefined) return `${ref}'s contract is already approved.`;
		const missing = missingContractFields(contract);
		// One refusal for both shapes, as `approve` writes it: a card with no contract names every
		// line, and one with a blank line names the blank one.
		if (contract === undefined || missing.length > 0) {
			const gaps = missing.length === 0 ? "" : `: ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} missing`;
			return `${ref} has no contract to present yet${gaps}.`;
		}
	} else if (speaks(card, "review") !== undefined) {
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
export function presentSign(card: Card, op: Extract<CardOp, { kind: "present" }>, actor: Actor, now: number): Prepared {
	const refused = presentGate(card, op.sign, actor, op.text);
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
