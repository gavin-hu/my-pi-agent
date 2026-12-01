/**
 * The signature's record: what a signature is, who may write one, and which one still speaks.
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
 * It is the floor, so it reaches no rule: the ask a person answers (`workflow/signs.ts`) and the ladder
 * that refuses one (`workflow/lead.ts`) are above it and say their own sentences.
 */

import { pageSource } from "../format.ts";
import { normalizeLabel, sameWord } from "../session/who.ts";
import type { Card } from "./card.ts";
import { laneSince } from "./card.ts";
import type { Actor, Lead, Verification } from "./contract.ts";
import { isTold, isVerification, normalizeInstruction } from "./contract.ts";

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
 * The mark a sign carries: the person's own, or a session's under the grant it spent.
 *
 * A delegated sign names the session that wrote it and the person whose pen it used, because those are
 * two different facts a reader has to be able to tell apart afterwards. It carries no `person` mark:
 * the key did not write it, and reading it back as the person's is the confusion this card exists to end.
 */
export function penMark(actor: Actor, lead: Lead, now: number): Pick<SignRecord, "by" | "person" | "delegated"> {
	if (isPerson(actor)) return signMark(actor, lead);
	return { by: actor.label, delegated: { by: lead === "" ? PERSON_LABEL : lead, at: now } };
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
	return sameWord(actor.label, lead);
}

/** The two signs a card carries. */
export type SignKind = "approve" | "review";

/** Who read something and when: an approval of a contract, or a spot-check of finished work. */
export interface SignRecord {
	/** Who signed, as the file records it: the session's label, or the lead's name for the person. */
	by: string;
	/** When it signed. */
	at: number;
	/**
	 * `true` when the person at the keyboard signed, rather than a session.
	 *
	 * The name and the mark together are the identity a repeated sign is compared against:
	 * the person signs as the lead's name, so without this a session wearing that label would
	 * read back as the same signer.
	 */
	person?: true;
	/**
	 * Who lent this session the pen, and when, on a sign written under a delegation.
	 *
	 * A granted pen and the person's own keystroke are never the same record: a delegation names one
	 * session, one card and one sign, and the sign it authorised carries this so a reader can tell
	 * the two apart afterwards. Absent on every sign a person wrote, and on every sign written
	 * before delegations existed.
	 */
	delegated?: { by: string; at: number };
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
}

/**
 * Whether `value` is a delegation a sign may carry: who lent the pen, and a whole moment.
 *
 * The name is required because a sign that cannot say whose authority it used reads as a session's
 * own, and a moment is a moment for the reason every one on this record is.
 */
function isDelegated(value: unknown): boolean {
	if (typeof value !== "object" || value === null) return false;
	const lent = value as Record<string, unknown>;
	return typeof lent.by === "string" && lent.by !== "" && typeof lent.at === "number" && Number.isInteger(lent.at);
}

/**
 * Whether `value` is a sign this build can trust: a name, a whole moment, and a reason that is
 * already the line {@link normalizeInstruction} would write.
 *
 * The reason is checked against the normalizer rather than by a second rule, so a hand-edited
 * `byInstruction` cannot read back as a sign while the write path would have refused it.
 */
export function isSign(value: unknown): value is SignRecord {
	if (typeof value !== "object" || value === null) return false;
	const sign = value as Record<string, unknown>;
	if (typeof sign.by !== "string" || sign.by === "" || typeof sign.at !== "number" || !Number.isInteger(sign.at)) {
		return false;
	}
	if (sign.person !== undefined && sign.person !== true) return false;
	if (sign.delegated !== undefined && !isDelegated(sign.delegated)) return false;
	// A malformed announcement would read as "still owed" for the rest of the card's life, so it is
	// refused with the rest of the record rather than tolerated.
	if (sign.told !== undefined && !isTold(sign.told)) return false;
	// A record this build cannot read is the card's, not a fact to trust: the done gate reads this
	// field, so a hand-edited run would be evidence it never was.
	if (sign.verified !== undefined && !isVerification(sign.verified)) return false;
	if (sign.byInstruction === undefined) return true;
	const reason = normalizeInstruction(sign.byInstruction);
	return !("error" in reason) && reason.text === sign.byInstruction;
}

/** A pen lent to one session: which card, which sign, and when it lapses.
 *
 * The id is the grant's identity and the label is what the person was shown — the pair a session is
 * addressed by, so a rename reads as the same holder while a stranger wearing the name does not. The
 * word is the lane's at the moment of the grant: an approval's pen and a spot-check's are different
 * pens, and one never stands for the other.
 */
export interface Delegation {
	/** The session's id: the one identity a label cannot wear. */
	id: string;
	/** The name the person saw when they granted it, for the record and the refusal. */
	label: string;
	/** The signature it buys. */
	sign: "approve" | "review";
	/** When it was granted, on the board's clock. */
	at: number;
	/** When it lapses, on the board's clock. */
	until: number;
}

/**
 * Whether `value` is a grant this build can act on: an identity, a name, a sign, and two moments.
 *
 * A malformed grant is refused with the record rather than tolerated, because the alternative is a pen
 * whose expiry nobody can read — and the deadline is the whole of what makes a delegation scoped.
 */
export function isDelegation(value: unknown): value is Delegation {
	if (typeof value !== "object" || value === null) return false;
	const grant = value as Record<string, unknown>;
	return (
		typeof grant.id === "string" &&
		grant.id !== "" &&
		typeof grant.label === "string" &&
		grant.label !== "" &&
		(grant.sign === "approve" || grant.sign === "review") &&
		typeof grant.at === "number" &&
		Number.isInteger(grant.at) &&
		typeof grant.until === "number" &&
		Number.isInteger(grant.until)
	);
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

/**
 * Whether `value` is a presentation this build can trust: a sign whose pen nothing has touched.
 *
 * Asked of a hand-edited card as well as of a write, through the one validator a sign already has, so a
 * request cannot become a signature by gaining a mark in the file: `person`, `delegated`, `told` and
 * `byInstruction` are each the pen's, and a request carrying one would read as a sign.
 */
export function isSignRequest(value: unknown): value is SignRequest {
	if (!isSign(value)) return false;
	const request = value as SignRequest;
	if (request.id !== undefined && (typeof request.id !== "string" || request.id === "")) return false;
	return (
		value.person === undefined &&
		value.delegated === undefined &&
		value.told === undefined &&
		value.byInstruction === undefined
	);
}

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
 * Whether the card has been written since its sign last spoke for it.
 *
 * A sign owns two writes: the stamp, and `#398`'s record that its owner heard, so the later of the two is
 * compared. The field is `stateAt`, not `updatedAt`: a landing note is a message about the card, not a
 * change to it, so every reader of this rule — the gate, the queue, the reason line — inherits one answer.
 *
 * What moves that mark is decided where a write's own fields are known: `rules.ts`'s `write` leaves it
 * where it was for a note and for an edit naming only `title`, `paths`, `priority` or `dependsOn`. This
 * comparison cannot make that call — a card keeps the result of a write, never the operation — so it does
 * not try, and a bookkeeping edit stops outgrowing the sign it never touched (card #1078).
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
export function signRecord(card: Card, sign: SignKind): SignRecord | undefined {
	return sign === "approve" ? card.contract?.approved : currentReview(card);
}

/**
 * The word a card is signed by now: its contract in `plan`, its spot-check everywhere else.
 *
 * One rule for every reader, because the person types one word: `requestRefusal` names the call that
 * asks for this sign, and `/board sign` hands the same word to the state machine. A `done` card owes
 * one too — that is how a hand-closed card gets its sign — so a lane that owes nothing gets the gate
 * whose own refusal says so. `workflow/signs.ts` keeps the narrower `signOfLane`, which names a
 * *presentation* and so answers none in a lane the work has left.
 */
export function signWord(card: Card): "approve" | "review" {
	return card.lane === "plan" ? "approve" : "review";
}
