/**
 * Why a card sits where it does: one rule, for the card face, the lead's queue, and the
 * transcript.
 *
 * A card's lane says what kind of state it is in; the reason line says the one fact that
 * decides what happens next — an order it waits on, a block somebody recorded, a contract
 * nobody approved yet, a spot-check nobody has done. That sentence used to be written
 * three times (the page's card face, its Team queue, and the transcript's card block), and the
 * flow this board now runs multiplies the states it has to name, so it is one body.
 *
 * It is spliced into the browser bundle as {@link REASON_FOR_JS}, which is why it is
 * self-contained: it reads the card, a formatter for relative times, and the helpers the bundle
 * splices beside it (`currentReview`, and the lane rule that body calls), and nothing else. The two
 * callers differ only in whose clock an age is read against — the page's `ago` against the reader's
 * now, the transcript's against the snapshot's — so the clock is a parameter rather than an import.
 *
 * Pure: no I/O, no clock of its own, no state.
 */

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/page-source.ts";
import { ageWords as ageWordsOf } from "@gavin-hu/pi-bytefly/lib/base/text.ts";

import { type Card } from "../board/card.ts";
import { landOwed as landOwedOf, type SignKind, type SignRecord, speaks as speaksOf } from "../board/sign.ts";
import { heldSentence as heldSentenceOf } from "../roster/round-text.ts";

/** What a reason is about, which is what a row's edge and a dot are coloured by. */
export const REASON_KINDS = [
	"waiting",
	"ready",
	"blocked",
	"offered",
	"shelved",
	"contract",
	"requested",
	"approval",
	"executing",
	"review",
	"done",
	"note",
] as const;

/** One kind of reason. */
export type ReasonKind = (typeof REASON_KINDS)[number];

/** One reason line: what it is about, and the sentence a reader gets. */
export interface Reason {
	kind: ReasonKind;
	/** The sentence as it reads now. A snapshot: a transcript line, a tooltip, a queue's title. */
	text: string;
	/**
	 * The moment the sentence is about, when it carries an age, and the sentence as a template
	 * with `{age}` where the age goes.
	 *
	 * A page stamps these instead of writing `text`, so its one ticker keeps the sentence
	 * honest: the reason line and the lane age beside it move together, and a board nobody has
	 * written to for an hour stops saying "offered 1m ago". Absent for every sentence with no
	 * age in it, which is all of them but one.
	 */
	at?: number;
	wording?: string;
}

/**
 * What a reason reads of a card: the record, plus the one fact a reader with the plan store adds.
 *
 * `planGone` is the server's, because this body is the browser's too and a browser cannot stat:
 * a plain card is read exactly as it was before the field existed.
 */
export type ReasonCard = Card & { planGone?: boolean };

/**
 * The page's own helpers, under the names its scope provides.
 *
 * `reasonFor` is spliced into the page as source, where `ageWords`, `heldSentence`, `speaks` and
 * `landOwed` are already spliced beside it. The host's transpiler rewrites an imported binding in
 * that source to a module namespace the page never defines (`_sign.speaks`), so the module keeps
 * the page's names and delegates to the imports for its transcript callers.
 */
function ageWords(age: string): string {
	return ageWordsOf(age);
}

function heldSentence(card: ReasonCard): string | undefined {
	return heldSentenceOf(card);
}

function speaks(card: ReasonCard, kind: SignKind): SignRecord | undefined {
	return speaksOf(card, kind);
}

function landOwed(card: ReasonCard): boolean {
	return landOwedOf(card);
}

/**
 * The one line under a card, or `undefined` when the card has nothing to say.
 *
 * The order inside a lane is the weight of the fact: an unfinished dependency outranks
 * everything (a claim would be refused), then the lane's own decision, then the last note.
 */
export function reasonFor(card: ReasonCard, ago: (at: number) => string): Reason | undefined {
	const last = card.notes.length > 0 ? card.notes[card.notes.length - 1] : undefined;
	if (card.lane === "blocked") {
		// The record, never the note (#1327): the park is what the door that set it wrote, and it is
		// the one fact a reader acts on. The sentence is the round's own (`round-text.ts`'s `heldSentence`),
		// so the face and the queue cannot describe one park two ways. A card in this lane has a block
		// by construction (the lane rule says so), so one without is a file somebody edited -- and then
		// the honest line says so rather than reaching for history.
		const block = heldSentence(card);
		return { kind: "blocked", text: block ?? "blocked, with nothing recorded" };
	}
	if (card.lane === "backlog") {
		// The park outranks an offer and a note, because it is the decision the card is under: a
		// reader who set it aside said more than the last note did. No backticks here or below --
		// this body is spliced into the page's bundle, where one would end the literal.
		if (card.waiting !== undefined) return { kind: "shelved", text: "shelved — " + card.waiting.why };
		if (card.offeredAt !== undefined) {
			const age = ago(card.offeredAt);
			return {
				kind: "offered",
				at: card.offeredAt,
				wording: "offered {age} — nobody took it",
				// The words are `lib/base/text.ts`'s `ageWords`, spliced beside this body by the assembler.
				text: "offered " + ageWords(age) + " — nobody took it",
			};
		}
		return last === undefined ? undefined : { kind: "note", text: last.text };
	}
	if (card.lane === "plan") {
		// The contract's four lines, read here so the page and the transcript name the same
		// missing field: this body is spliced, so it cannot call the module that owns them.
		const missing = [];
		const fields = ["goal", "acceptance", "scopeOut", "verify"];
		for (let index = 0; index < fields.length; index++) {
			const value = card.contract === undefined ? undefined : card.contract[fields[index] as "goal"];
			if (typeof value !== "string" || value === "") missing.push(fields[index]);
		}
		if (missing.length > 0) {
			return { kind: "contract", text: "no contract yet — missing " + missing.join(", ") };
		}
		const ask = card.contract === undefined ? undefined : card.contract.request;
		if (ask !== undefined) {
			return { kind: "requested", text: "presented by " + ask.by + " — a person signs" };
		}
		const approved = card.contract === undefined ? undefined : card.contract.approved;
		if (approved === undefined) return { kind: "approval", text: "contract ready — needs approval" };
		// A card planned before the plan was required: its contract names no artifact, which
		// `execute` now refuses, so the line says what is missing rather than who signed.
		if (card.planPath === undefined) return { kind: "contract", text: "contract approved — no plan recorded" };
		// The next move is the one that would refuse, so the missing plan is read before the name of
		// whoever signed the contract it was approved with.
		if (card.planGone === true) return { kind: "contract", text: "contract approved — its plan is gone" };
		// The sign that speaks for the lines above, from the one body that decides it (`sign.ts`, spliced
		// in beside this one): a re-planned contract keeps its record and stops speaking, so the line
		// names the reader's next move rather than a signature the gate would refuse (#1532).
		const current = speaks(card, "approve");
		if (current === undefined)
			return { kind: "approval", text: "approved by " + approved.by + " — the wording changed, approve it again" };
		return { kind: "approval", text: "contract approved by " + current.by };
	}
	if (card.lane === "execute") {
		// The strongest fact in this lane: a card whose plan is gone cannot land at all, signed or
		// not, so the spot-check it carries is not the thing a reader should be told about it.
		if (card.planGone === true) {
			return { kind: "contract", text: "its plan is gone — move it back to plan, then record it again" };
		}
		if (card.review !== undefined) {
			// The sign that speaks for the card now, from the one body that decides it (`sign.ts`, spliced
			// in beside this one): a sign the card outgrew and one a reclaim carried in from an earlier
			// execution are both stale, and the line names the reader's next move either way.
			const current = speaks(card, "review");
			if (current !== undefined) {
				// A sign that still speaks and a landing that never happened: the review is done and the push is
				// the seat's move, so the line names the debt rather than leaving the reader to notice the lane.
				// One predicate for this row, the seat's `OWED:` line and the landing door (`landOwed`, spliced
				// in beside this body).
				return { kind: "review", text: "spot-checked by " + current.by + (landOwed(card) ? " — ready to land" : "") };
			}
			return { kind: "review", text: "spot-checked by " + card.review.by + " — review again" };
		}
		if (card.planPath === undefined) return { kind: "contract", text: "no plan recorded" };
		const ask = card.contract === undefined ? undefined : card.contract.request;
		if (ask !== undefined) {
			return { kind: "requested", text: "presented by " + ask.by + " — a person signs" };
		}
		return { kind: "executing", text: "executing — no spot-check yet" };
	}
	// No holder in the sentence: the face prints whose it is on its meta line and the listing prints
	// the holder as its own column, so naming it here put the same word twice on one closed card.
	// allow:glyph: this body is serialized for the page, where an import would not exist
	return { kind: "done", text: "✓ done" };
}

/** The same body, as the browser receives it: one rule for the page and the transcript. */
export const REASON_FOR_JS = pageSource(reasonFor);
