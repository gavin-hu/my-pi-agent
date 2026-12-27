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

import { overLimit } from "@gavin-hu/pi-bytefly/lib/base/copy.ts";
import { pageSource, sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { Card, FieldError } from "./card.ts";
import type { Actor } from "./contract.ts";
import { isVerification, type Verification } from "./verification.ts";
import type { BoardAuthority } from "./settings.ts";

/**
 * Longest single line a sign records — its override's reason — in characters.
 *
 * The cap is the contract line's, and it lives here because the line it bounds is a *sign's* field: the
 * reason a gate was overridden rides `SignRecord.byInstruction`, and `contract.ts` reads it from here
 * (re-exported) for its own line. The card dialog's 720px panel wraps it, so this bounds how long the
 * face reads rather than a row it must fit.
 */
export const MAX_CONTRACT = 600;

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
 * `authority` is the word `pen.who` uses, so a setting, a round and an audit line cannot carry
 * three ideas: `person` for the keyboard, `lead` for the office #1133 requires, and `reviewer` for an
 * independent session answering a plain review. A seat's sign carries no `person` mark — the model did
 * not write it, and reading it back as the person's is the confusion the mark exists to end. A given
 * `authority` stamps the office the caller decided on; the default keeps the pen's two words.
 */
export function penMark(
	actor: Actor,
	authority?: SignRecord["authority"],
): Pick<SignRecord, "by" | "person" | "authority"> {
	return { ...signMark(actor), authority: authority ?? (isPerson(actor) ? "person" : "lead") };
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

/**
 * What a hand needs to know, as plain flags: the one rule, in a shape a page can be handed.
 *
 * A browser fragment has no import graph, so the body it receives must be plain — {@link penHand}
 * reads an `Actor`, and the person's mark is a module constant a splice cannot carry.
 */
export interface PenFacts {
	/** Whether the act is the person at a keyboard rather than a session. */
	person: boolean;
	/** The board's setting: who holds the pen. */
	authority: BoardAuthority;
	/** Whether the session acting holds the seat. */
	seated: boolean;
}

/**
 * The hand that answers a gate, from the three facts that decide it.
 *
 * One rule for five surfaces: the refusal, `SIGN_WORDS`, `card present`'s next line, the notice a
 * sign owes, and the page's own rows. The page asks with `person: false` — a browser is never the
 * person at a keyboard, so on a `person` board the keyboard is what its rows point at.
 */
export function penHandOf(facts: PenFacts): PenHand {
	if (facts.person) return "person";
	if (facts.authority !== "lead") return "person";
	return facts.seated ? "seat" : "unheld";
}

/** The hand that answers this actor's gates, in {@link PenHand}'s three shapes. */
export function penHand(actor: Actor, authority: BoardAuthority): PenHand {
	return penHandOf({ person: isPerson(actor), authority, seated: actor.seat !== undefined });
}

/** {@link penHandOf} as the browser receives it: the page names the hand on every row it raises. */
export const PEN_HAND_JS = pageSource(penHandOf);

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
 * The evidence an approval covers: the four contract lines, the plan the card names, and the
 * plan's own text.
 *
 * One promise in the order a contract states it, so a changed line or a re-pointed plan is a
 * different digest and the sign stops speaking by arithmetic instead of by a clock. The plan's
 * digest is the sixth term: without it the seal covered a name, not the text, and a plan edited
 * at the same path kept speaking for words nobody read. A note or a path hint is deliberately not
 * here: the words a merge will carry are a separate comparison, recorded on the run
 * (`Verification.subject`) and dropped by `edit` when they move.
 *
 * The parameter is structural and untrusted on purpose: `readCard` stamps a sign on a file it has
 * not yet validated, and every field is read as absent-unless-text, so a hand-edited contract is a
 * digest of nothing rather than a throw.
 */
export function promiseEvidence(record: { contract?: unknown; planPath?: unknown; planDigest?: unknown }): string {
	const contract = typeof record.contract === "object" && record.contract !== null ? record.contract : {};
	const lines = contract as Record<string, unknown>;
	const parts = [
		evidenceLine(lines.goal),
		evidenceLine(lines.acceptance),
		evidenceLine(lines.scopeOut),
		evidenceLine(lines.verify),
		evidenceLine(record.planPath),
		evidenceLine(record.planDigest),
	];
	// Delegation terms are appended only when a contract states them, so a legacy six-term digest
	// keeps speaking while an edit to any delegation field moves the promise it covers.
	for (const field of ["authority", "waiver", "deps", "tests", "paths"]) {
		const value = lines[field];
		if (typeof value === "string") parts.push(`${field}:${value}`);
	}
	return promiseDigest(parts.join("\u0000"));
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
function promiseDigest(text: string): string {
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
	// The office that answered: the pen's two words, or `reviewer` for a plain review; anything else fails closed.
	if (
		sign.authority !== undefined &&
		sign.authority !== "person" &&
		sign.authority !== "lead" &&
		sign.authority !== "reviewer"
	)
		return false;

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
 * The sign that speaks for the card now, or `undefined` when the card has outgrown it.
 *
 * A sign is a judgement about one promise, so it speaks while the evidence it recorded still equals
 * what the card covers: a note or a path hint leaves the digest alone, and a contract edit or a re-pointed
 * plan changes it. A title or a hint that moves the merge subject is the one staleness this digest cannot
 * see, so `edit` drops the sign itself when the subject moves (#1540). One rule for every reader — the
 * lead's queue (`gateOf`), the card's reason line (`reasonFor`), the `done` gate (`spotCheckRefusal`) and
 * the landing door — because two of them reading a stale sign as current was the failure the three used to
 * drift into.
 *
 * Staleness is arithmetic, not a clock: nothing compares `updatedAt`, so a landing note between the
 * spot-check and the close cannot stop the sign speaking for the work (#1078). A sign written by a
 * build before the digest existed has none; `readCard` stamps the promise it covers at read time.
 */
export function speaks(
	card: Pick<Card, "contract" | "planPath" | "planDigest" | "review">,
	kind: SignKind,
): SignRecord | undefined {
	const record = kind === "approve" ? card.contract?.approved : card.review;
	if (record === undefined) return undefined;
	return record.evidence === promiseEvidence(card) ? record : undefined;
}

/**
 * Whether the card is signed and waits for a landing: the seat's own move, and one fact three surfaces read.
 *
 * The door that refuses a worker's `card land` is right and stays — four eyes is a sign nobody can
 * publish — but the fact "this signed card waits for a push" used to reach nobody, so the person
 * carried the message by hand (#1746, #1747). It is derived, never stored: a card in `execute` that
 * nothing has landed, whose review still speaks, and whose run names the commit, the branch and the
 * words a merge will carry — the three facts `landCardDoor` refuses a landing without. `tree` is not
 * asked: a sign that recorded none binds nothing (#1320).
 *
 * One predicate, three readers — the seat's `OWED:` line, the card's reason line, and the refusal a
 * holder gets — so a card cannot be landable on one surface and not another. That is why it lives
 * here and travels with {@link SPEAKS_JS}: `reasonFor` asks it on the page, and `card.ts` already
 * imports from this module, so no cycle is made.
 */
export function landOwed(
	card: Pick<Card, "lane" | "landed" | "contract" | "planPath" | "planDigest" | "review">,
): boolean {
	if (card.lane !== "execute" || card.landed !== undefined) return false;
	const run = speaks(card, "review")?.verified;
	if (run === undefined) return false;
	return run.sha !== undefined && run.branch !== undefined && run.subject !== undefined;
}

/**
 * The rule and the bodies it calls, as the browser receives them.
 *
 * `reasonFor` asks this rule on the page as well as in the transcript, and a page has no import
 * graph: a body that calls a helper has to reach the page with the bodies that helper calls, or the
 * first card face that draws a signed card throws where every static check is green. One block
 * because every caller that carries one carries all of them, and beside the rule so a helper added
 * to it is one line from the splice that would have to carry it.
 *
 * `landOwed` rides here for the same reason `speaks` does: the card's own reason line asks it, and a
 * predicate left out of this block is a face that throws where `tsc` is green.
 */
export const SPEAKS_JS = [evidenceLine, promiseDigest, promiseEvidence, speaks, landOwed].map(pageSource).join("\n\n");

/**
 * The sign a card holds for one gate: the approval, or the spot-check, while it still speaks.
 *
 * One reader for both, because everything after the sign — announcing it, recording that it was
 * heard, asking whether it owes a message — is a question about that one record.
 */
export function signRecord(card: Card, sign: SignKind): SignRecord | undefined {
	return speaks(card, sign);
}

/**
 * The word a card is signed by now: its contract in `plan`, its spot-check everywhere else.
 *
 * One rule for every reader, because the person types one word: `requestRefusal` names the call that
 * asks for this sign, and `/board sign` hands the same word to the state machine. A `done` card owes
 * one too — that is how a hand-closed card gets its sign — so a lane that owes nothing gets the gate
 * whose own refusal says so. {@link signOfLane} keeps the narrower word, which names a *presentation*
 * and so answers none in a lane the work has left.
 */
export function signWord(card: Card): "approve" | "review" {
	// The lane no longer separates the two signs once an approval opens `execute`: a presented ask, or a
	// review already recorded, is the review; otherwise an executed card owes its approval's message.
	if (card.lane === "plan") return "approve";
	if (card.lane === "done") return "review";
	if (card.contract?.request !== undefined || card.review !== undefined) return "review";
	return "approve";
}

/**
 * The word a lane's *presentation* is named by, or `undefined` in a lane that cannot make one: narrower
 * than {@link signWord} on purpose, since a `done` card takes a spot-check by instruction and nobody
 * presents work in a lane the work has left.
 *
 * Here rather than beside the writes that use it (#1553): the round counts a live request and the board
 * prints it, so two entries ask it, and this is the floor's own vocabulary.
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
 * Whether the card's ledger is missing the record of a notice somebody owed it.
 *
 * A state about the card, not a decision about a write: `notices.ts` asks whether *this* call owes one,
 * and this asks whether the card still reads as never told. Two notices make that true: a handoff the bus
 * never took, wherever the card sits, and the sign that opens the move the card is on — `approve` in
 * `plan`, `review` in `execute`. The rollup groups these cards and the transcript's row says so on the
 * card, so the rule is stated here once for both of them.
 *
 * Here since #1553, because the round asks it too and two entries may not import each other.
 */
export function isUntold(card: Card): boolean {
	if (owesHandoff(card)) return true;
	if (card.lane !== "plan" && card.lane !== "execute") return false;
	const record = signRecord(card, card.lane === "plan" ? "approve" : "review");
	return record !== undefined && record.told === undefined;
}

/**
 * Whether the owner has not heard the handoff that made it one.
 *
 * A rule over the card's owner, and here rather than in `card.ts` because its only readers are this
 * module's: `isUntold` asks it, and the card's own record keeps the shape. It moved down with the rest
 * of the values the four modules shared, so `card.ts` imports nothing from this module but a guard it
 * re-exports.
 */
export function owesHandoff(card: Card): boolean {
	return card.owner?.handoff !== undefined && card.owner.handoff.told === undefined;
}

/**
 * When a handoff's or a sign's message was settled, as the record stores it.
 *
 * Shared with `card.ts`, which validates an owner's handoff with it: the two records carry the same
 * fact in the same shape, and a second copy of this check is how they drift.
 */
export function isTold(value: unknown): value is { at: number } {
	if (typeof value !== "object" || value === null) return false;
	const told = value as Record<string, unknown>;
	return typeof told.at === "number" && Number.isInteger(told.at);
}

/**
 * The reason a sign overrode its gate: one sanitized line, or the reason it cannot be one.
 *
 * The cap is {@link MAX_CONTRACT}'s, for the same reason it exists there: the line is drawn on a row
 * and in a dialog rung, so a signer's essay would be the thing that broke the card face.
 */
export function normalizeInstruction(raw: unknown): { text: string } | FieldError {
	if (typeof raw !== "string") return { error: "override needs the one line saying why." };
	const text = sanitizeLine(raw).trim();
	if (text === "") return { error: "override needs the one line saying why." };
	if (text.length > MAX_CONTRACT) return { error: overLimit("override", text.length, MAX_CONTRACT) };
	return { text };
}
