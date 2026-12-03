/**
 * The signature's record: what a signature is, who may write one, and which one still speaks.
 *
 * A sign is the board's one human judgement — a contract somebody read, a piece of work somebody looked
 * at — so the record has to say who made it and when, and the answer to "does this still speak for the
 * card" has to be one rule. The person at the keyboard writes as a label no session can have, so a
 * one-session repository can sign its own cards without blurring into its holder; a session signs only
 * under a delegation, and the record says which of the two it was.
 *
 * Three readers ask the last question and must agree: the lead's queue (`gateOf`), the card's reason
 * line, and the `done` gate. `laneReview` answers "did this execution have a sign at all",
 * `signStale` answers "has the card been written since", and `currentReview` is both — so no reader
 * can read a stale sign as current while another refuses it.
 *
 * It is the floor, so it reaches no rule: the ask a person answers (`workflow/signs.ts`) and the ladder
 * that refuses one (`workflow/lead.ts`) are above it and say their own sentences.
 */

import { pageSource } from "../core/text.ts";
import type { Card } from "./card.ts";
import { laneSince } from "./card.ts";
import type { Actor, Verification } from "./contract.ts";
import { isTold, isVerification, normalizeInstruction } from "./contract.ts";

/**
 * The person at the keyboard, as a write is made.
 *
 * `/board sign` writes as this actor, so a repository worked by one
 * session is not stuck behind its own holder rule, and the card records the person's own mark on the
 * sign ({@link signMark}). This label is therefore what the person's own line prints, and never what
 * a card file says.
 */
export const PERSON_LABEL = "you";

/** The id the person's actor carries: a prefix no session id uses, so a label cannot stand in. */
const PERSON_ID = "person:you";

/**
 * What a sign records for the person at the keyboard: the one author a card file can name without a
 * session, and the word every surface prints for it.
 */
export const PERSON_SIGN = "the person";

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
 * The person signs as {@link PERSON_SIGN}, because that is the one author a card file can name
 * without a session; `PERSON_LABEL` is what the person's own line prints, never what a record
 * stores. The mark is what tells the two apart afterwards, and it is the identity a repeated sign
 * is compared against.
 */
export function signMark(actor: Actor): Pick<SignRecord, "by" | "person"> {
	return isPerson(actor) ? { by: PERSON_SIGN, person: true } : { by: actor.label };
}

/**
 * The mark a sign carries: the person's own, or the seat's, and always which office answered.
 *
 * `authority` is the word `board.authority` uses, so a setting, a round and an audit line cannot carry
 * three ideas: `person` for the keyboard, `lead` for the office #1133 requires. A seat's sign carries no
 * `person` mark — the model did not write it, and reading it back as the person's is the confusion the
 * mark exists to end.
 */
export function penMark(actor: Actor): Pick<SignRecord, "by" | "person" | "authority"> {
	return { ...signMark(actor), authority: isPerson(actor) ? "person" : "lead" };
}

/**
 * Whether `sign` is this actor's own.
 *
 * The mark decides for the person, because only the person's actor writes one; the label decides for
 * a session, because two sessions may share a name but not a pen. A record written before the lead's
 * name left the config carries that name with `person: true`, and still reads as the person's: the
 * mark, not the word, is what a person is.
 */
export function signedAs(sign: SignRecord | undefined, actor: Actor): boolean {
	if (sign === undefined) return false;
	return isPerson(actor) ? sign.person === true : sign.by === actor.label && sign.person !== true;
}

/** The two signs a card carries. */
export type SignKind = "approve" | "review";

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
	 * Which office answered: the person at a keyboard, or the lead the board's setting names.
	 *
	 * Absent on a record written before the office had a word — the `person` mark is the older way the
	 * same question was answered, so a reader falls back to it rather than guessing.
	 */
	authority?: "person" | "lead";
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
	 * {@link promiseOf} at the moment of signing, kept as arithmetic rather than as a moment.
	 * Absent on a sign a build before this one wrote — including every v2 file, whose
	 * `readCard` stamps it — because no write of that build recorded one.
	 */
	evidence?: string;
}

/**
 * The evidence an approval covers: the four contract lines and the plan file the card names.
 *
 * One promise in the order a contract states it, so a changed line or a re-pointed plan is a
 * different digest and the sign stops speaking by arithmetic instead of by a clock. A note, a
 * title or a path hint is deliberately not here: none of them is what the signer read.
 *
 * The parameter is structural and untrusted on purpose: `readCard` stamps a sign on a file it has
 * not yet validated, and every field is read as absent-unless-text, so a hand-edited contract is a
 * digest of nothing rather than a throw.
 */
export function promiseOf(record: { contract?: unknown; planPath?: unknown }): string {
	const contract = typeof record.contract === "object" && record.contract !== null ? record.contract : {};
	const lines = contract as Record<string, unknown>;
	return digestOf(
		[
			evidenceLine(lines.goal),
			evidenceLine(lines.acceptance),
			evidenceLine(lines.scopeOut),
			evidenceLine(lines.verify),
			evidenceLine(record.planPath),
		].join("\u0000"),
	);
}

/** One line of the evidence: the text a file states, or nothing when it states anything else. */
function evidenceLine(value: unknown): string {
	return typeof value === "string" ? value : "";
}

/**
 * The digest itself: FNV-1a over the evidence, as eight hex characters.
 *
 * Small and pure on purpose — the page recomputes a digest ({@link SPEAKS_JS}), and a browser
 * bundle has no `node:crypto` — so the one rule is asked where a card is drawn as well as where
 * it is written. Eight characters is a 32-bit collision, never a forgery: it answers "did this
 * change", not "who wrote this".
 */
function digestOf(text: string): string {
	let hash = 0x811c9dc5;
	for (let index = 0; index < text.length; index += 1) {
		hash ^= text.charCodeAt(index);
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}
	return hash.toString(16).padStart(8, "0");
}

export function isSign(value: unknown): value is SignRecord {
	if (typeof value !== "object" || value === null) return false;
	const sign = value as Record<string, unknown>;
	if (typeof sign.by !== "string" || sign.by === "" || typeof sign.at !== "number" || !Number.isInteger(sign.at)) {
		return false;
	}
	if (sign.person !== undefined && sign.person !== true) return false;
	// The office that answered, in the setting's own two words: anything else fails closed.
	if (sign.authority !== undefined && sign.authority !== "person" && sign.authority !== "lead") return false;

	// A malformed announcement would read as "still owed" for the rest of the card's life, so it is
	// refused with the rest of the record rather than tolerated.
	if (sign.told !== undefined && !isTold(sign.told)) return false;
	// A record this build cannot read is the card's, not a fact to trust: the done gate reads this
	// field, so a hand-edited run would be evidence it never was.
	if (sign.verified !== undefined && !isVerification(sign.verified)) return false;
	// The digest is what a reader compares, so a file holding anything but a digest is refused with
	// the record: an empty string would match an empty promise and let a stale sign speak.
	if (sign.evidence !== undefined && (typeof sign.evidence !== "string" || sign.evidence === "")) return false;
	if (sign.byInstruction === undefined) return true;
	const reason = normalizeInstruction(sign.byInstruction);
	return !("error" in reason) && reason.text === sign.byInstruction;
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
 * request cannot become a signature by gaining a mark in the file: `person`, `authority`, `told` and
 * `byInstruction` are each the pen's, and a request carrying one would read as a sign.
 */
export function isSignRequest(value: unknown): value is SignRequest {
	if (!isSign(value)) return false;
	const request = value as SignRequest;
	if (request.id !== undefined && (typeof request.id !== "string" || request.id === "")) return false;
	return (
		value.person === undefined &&
		value.authority === undefined &&
		value.told === undefined &&
		value.byInstruction === undefined &&
		// The digest is the pen's too: a presentation that carried one would read as a sign the moment
		// a reader compared it, which is the whole of what a sign is.
		value.evidence === undefined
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
