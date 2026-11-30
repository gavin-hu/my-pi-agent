/**
 * What a sign is: who may write one, what it records, and which one still speaks for the card.
 *
 * A sign is the board's one human judgement — a contract somebody read, a piece of work somebody looked
 * at — so the record has to say who made it and when, and the answer to "does this still speak for the
 * card" has to be one rule. The person at the keyboard writes as a label no session can have, so a
 * one-session repository can sign its own cards without blurring into its holder; the lead is a team
 * name a pure rule is handed and a card file records.
 *
 * Three readers ask the last question and must agree: the lead's queue (`gateOf`), the card's reason
 * line, and the `done` gate. `laneReview` answers "did this execution have a sign at all",
 * `signStale` answers "has the card been written since", and `currentReview` is both — so no reader
 * can read a stale sign as current while another refuses it.
 *
 * The announcement is the last part: a sign nobody heard is a gate nobody knows is open, so the card
 * records when the message was settled (`Sign.told`) and a repeat sign owes it again while absent.
 */

import { pageSource } from "../format.ts";
import { normalizeLabel, sameLabel } from "../session-label.ts";
import type { SessionPresence } from "../session-roster.ts";
import { artifactRefusal } from "./artifact.ts";
import { type Card, type CardOwner, cardRef, holds, laneSince, MAX_NOTES, normalizeNote, owesHandoff } from "./card.ts";
import type { BoardConfig } from "./config.ts";
import { LANE_RULES } from "./lanes.ts";
import {
	contractApproved,
	type Contract,
	isVerification,
	type Lead,
	missingContractFields,
	TELL_FIELDS,
	type Sign as SignRecord,
	type SignRequest,
} from "./contract.ts";
import type { Actor, CardOp, Prepared } from "./rules.ts";

/**
 * The person at the keyboard, as a write is made.
 *
 * `/board approve` and `/board review` write as this actor, so a repository worked by one
 * session is not stuck behind its own holder rule, and the card records the lead's name with
 * the person's mark on the sign ({@link signMark}). This label is therefore what the person's
 * own line prints, and never what a card file says.
 */
export const PERSON_LABEL = "you";

/** The id the person's actor carries: a prefix no session id uses, so a label cannot stand in. */
const PERSON_ID = "person:you";

/** The actor a command writes as: the person's label, and an id a session cannot have. */
export function personActor(): Actor {
	return { id: PERSON_ID, label: PERSON_LABEL };
}

/** Whether `actor` is the person at the keyboard rather than a session. */
export function isPerson(actor: Pick<Actor, "id">): boolean {
	return actor.id === PERSON_ID;
}

/**
 * What a sign records about the actor who wrote it: the name a reader acts on, and the person's mark.
 *
 * The person signs as the lead's name, because that is the one name a card file can give somebody
 * who has no session — `PERSON_LABEL` is what the person's own line prints, never what a record
 * stores. A board that names no lead has no name to lend, so the record carries the person's own
 * label: the sign still reads as a sign, and the mark is what tells the two apart afterwards.
 */
export function signMark(actor: Actor, lead: Lead): Pick<SignRecord, "by" | "person"> {
	return isPerson(actor) ? { by: lead === "" ? PERSON_LABEL : lead, person: true } : { by: actor.label };
}

/**
 * Whether `sign` is this actor's own.
 *
 * The name *and* the mark: a session that signs under the lead's label is somebody else, so a
 * comparison on the label alone would read its sign back as the person's — and a repeated sign
 * would re-stamp instead of being the signature already there.
 */
export function signedAs(sign: SignRecord | undefined, actor: Actor, lead: Lead): boolean {
	if (sign === undefined) return false;
	const mark = signMark(actor, lead);
	return sign.by === mark.by && sign.person === mark.person;
}

/**
 * The lead's name as a config file says it, or the running one when it says nothing usable.
 *
 * A blank string is not a lead called nothing: it is a file that said nothing, so the layer
 * below keeps its answer, and a name is flattened and capped by the same rule every label is.
 * The one stated value that is an answer rather than a name is the empty string: the default
 * team names a lead, so clearing it has to be sayable.
 */
export function normalizeLead(raw: unknown, base: Lead): Lead {
	if (typeof raw !== "string") return base;
	return raw === "" ? "" : normalizeLabel(raw, base);
}

/**
 * Whether `actor` is the lead.
 *
 * A label compare, the way a teammate is addressed — not `holds`, which asks whether a session
 * owns a card and prefers the ids when both sides have one.
 */
export function isLead(actor: Pick<Actor, "label">, lead: Lead): boolean {
	return sameLabel(actor.label, lead);
}

/** The two signs a card carries. */
export type Sign = "approve" | "review";
export type { NoticeField } from "./contract.ts";

/**
 * The spot-check this execution made, whether or not the card has since outgrown it.
 *
 * A sign kept across a `reclaim` — which is what happens when somebody other than its signer takes
 * the card back — is evidence that a spot-check happened, and not evidence about the execution the
 * card is in today. So the meaning of the sign follows the lane: in `execute` it answers only when
 * it was made after the card entered, and a new execution owes the lead a new look. Everywhere else
 * the sign is a fact about the work the card finished, and a finished card's sign is the one that
 * closed it.
 *
 * A card whose history was elided has no entry to compare against, so it keeps its sign: an
 * unreadable record is not a reason to demand a signature that may already be there.
 *
 * The lane is only half the question — {@link currentReview} asks the other — and this stays the
 * answer to "did this execution have a sign at all", which is what lets the `done` refusal say
 * "run it again" rather than "no spot-check recorded".
 */
export function laneReview(card: Card): SignRecord | undefined {
	const review = card.review;
	if (review === undefined) return undefined;
	const since = card.lane === "execute" ? laneSince(card) : undefined;
	return since === undefined || review.at >= since ? review : undefined;
}

/**
 * The spot-check that speaks for the card now: the one this execution made, while the card has not
 * been written since.
 *
 * One rule for every reader — the lead's queue (`gateOf`), the card's reason line (`reasonFor`), and
 * the `done` gate (`spotCheckRefusal`) — because two of them read a stale sign as current
 * while the third refused it: a card absent from NEEDS YOU and drawn "spot-checked by X" at the
 * moment its close was refused with "was written after its spot-check". The staleness half is
 * {@link signStale}'s, so "the work moved under the signature" cannot be one rule here and another
 * there.
 */
export function currentReview(card: Card): SignRecord | undefined {
	const review = laneReview(card);
	return review !== undefined && !signStale(card, review) ? review : undefined;
}

/**
 * The rule, and the three bodies it calls, as the browser receives them.
 *
 * `reasonFor` asks this rule on the page as well as in the transcript, and a page has no import
 * graph: a body that calls a helper has to reach the page with the bodies that helper calls, or the
 * first card face that draws a signed card throws where every static check is green. One block
 * because every caller that carries one carries all four, and beside the rule so a helper added to
 * it is one line from the splice that would have to carry it.
 */
export const CURRENT_REVIEW_JS = [laneSince, laneReview, signStale, currentReview].map(pageSource).join("\n\n");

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
 * Whether the card has been written since its sign last spoke for it.
 *
 * A sign owns two writes: the stamp, and `#398`'s record that its owner heard, so the later of the two is
 * compared. The field is `stateAt`, not `updatedAt`: a landing note is a message about the card, not a
 * change to it, so every reader of this rule — the gate, the queue, the reason line — inherits one answer.
 *
 * A card from before `stateAt` has none, and this fallback reads it loosely: **a state write between the sign
 * and the newest note is invisible**, because only a lane change logs a transition — so a `contract` or `edit`
 * leaves no trace and the later note reads fresh.
 *
 * It holds only because such a card was written entirely by older code, whose next write stores the field, and
 * because the landing gate still proves the work the sign is over.
 */
export function signStale(card: Card, record: SignRecord): boolean {
	const noted = card.stateAt === undefined && card.notes.at(-1)?.at === card.updatedAt;
	const mark = card.stateAt ?? (noted ? (card.log?.at(-1)?.at ?? card.createdAt) : card.updatedAt);
	return mark > Math.max(record.at, record.told?.at ?? 0);
}

/**
 * The sign a card holds for one gate: the approval, or the spot-check the current execution owes.
 *
 * One reader for both, because everything after the sign — announcing it, recording that it was
 * heard, asking whether it owes a message — is a question about that one record.
 */
export function signRecord(card: Card, sign: Sign): SignRecord | undefined {
	return sign === "approve" ? card.contract?.approved : currentReview(card);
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
export function owesAnnouncement(card: Card, sign: Sign, actor: Actor, lead: Lead): boolean {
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
	if (contract.request === undefined) return contract;
	const signed = { ...contract };
	delete signed.request;
	return signed;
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
		by: actor.label,
		at: now,
		...(op.verified === undefined ? {} : { verified: op.verified }),
	};
	return { changed: true, fields: { contract: { ...contract, request }, ...noted.fields } };
}
