/**
 * Where a note sits: the block its quote came from, or its section's heading (pure).
 *
 * A note's record is stable — a section id and the words the reader had selected — and where it is
 * *drawn* is this module's answer, derived on every read from the body it is drawn against. That split
 * is the whole point of the record: a line number rots the moment a paragraph above it grows, which is
 * why the marker codec needed `carryFeedback`, a word-share alignment and a `moved` flag to say how
 * unsure it was. A placement cannot rot, because nothing stores it: the same note asks again next frame
 * and gets the block it belongs to now.
 *
 * The rules, in order, because each is a weaker claim than the one before it:
 *
 * 1. the first block in the note's section whose words hold the quote;
 * 2. the first block that holds the quote's opening {@link OPENING} characters, for a selection that
 *    spans a block boundary or was clipped at the cap;
 * 3. the section's own heading line, which is where a note about the section belongs anyway;
 * 4. no line at all, when the body has lost the section — the caller draws that note where it draws a
 *    record nobody can place, rather than guessing at a heading.
 *
 * The record's shared codec — its fields, bounds, reader and writer — lives in
 * `lib/record/plans/note.ts`, because a consumer outside plan reads a plan file to know whether it is
 * approved. This
 * module keeps placement (`placeNotes`), the review's brief (`briefNotes`) and the kind table wording,
 * and re-exports the codec so plan-side importers keep one site.
 *
 * Value-only: the caller brings the body.
 */

import { planBlocks, type PlanBlock } from "../blocks.ts";
import type { PlanNote } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import { NOTE_OUTCOMES, type NoteIntent, type NoteOutcomeState } from "@gavin-hu/pi-bytefly/lib/record/plans/note.ts";
import { PLAN_SECTIONS, sectionIdOf, type SectionId } from "@gavin-hu/pi-bytefly/lib/record/plans/sections.ts";
import { scanDoc } from "./scan.ts";
import { plainInline } from "./words.ts";

export {
	MAX_NOTE_LENGTH,
	MAX_NOTES,
	MAX_QUOTE_LENGTH,
	NOTE_INTENT_IDS,
	NOTE_SCOPES,
	noteRecord,
	readNote,
	type NoteOutcome,
	type NoteScope,
	type NoteSurface,
} from "@gavin-hu/pi-bytefly/lib/record/plans/note.ts";
export { NOTE_OUTCOMES, type NoteIntent, type NoteOutcomeState };

/**
 * How much of a quote names a block on its own.
 *
 * A page keeps at most `MAX_QUOTE_LENGTH` characters of a selection, so a long one is clipped
 * mid-sentence; its opening is not, and the opening is what a block can still hold after the words
 * around it were edited.
 */
const OPENING = 32;

/** A note, and the 0-based source line a surface draws it under. Absent when the body has no such section. */
export interface PlacedNote {
	note: PlanNote;
	line?: number;
}

/**
 * A text as a quote and a block compare it: inline markup dropped, whitespace collapsed.
 *
 * A reader selects what the page *rendered*, so a paragraph written `the **burst** case` comes back as
 * `the burst case`. Both sides are read through this one function, so the difference between the source
 * and the drawing is the markup the page drew and the selection did not carry.
 */
function plain(text: string): string {
	return plainInline(text).replace(/[~>]/g, "");
}

/** One heading section's reach: the line it opens on, and the last line it governs. */
interface Reach {
	line: number;
	end: number;
}

/** Where each section a note may name begins and ends, by the same ids the ledger keys by. */
function reachOf(body: string): Map<SectionId, Reach> {
	const sections = scanDoc(body).sections;
	const reach = new Map<SectionId, Reach>();
	sections.forEach((section, at) => {
		const id = sectionIdOf(section.title);
		if (id === undefined || reach.has(id)) return;
		// The preamble is a section with no id, and the next section's heading is where this one stops.
		reach.set(id, { line: section.line, end: sections[at + 1]?.line ?? Number.POSITIVE_INFINITY });
	});
	return reach;
}

/** The first block in a section whose words hold `wanted`, in source order. */
function blockHolding(blocks: readonly PlanBlock[], reach: Reach, wanted: string): PlanBlock | undefined {
	for (const block of blocks) {
		if (block.start < reach.line || block.start >= reach.end) continue;
		if (block.kind === "blank") continue;
		if (plain(block.lines.join(" ")).includes(wanted)) return block;
	}
	return undefined;
}

/**
 * The index of each note in `notes` and the line it belongs under.
 *
 * The notes are returned in the order they were given, so a surface draws a section's notes in the
 * order they were written rather than in the order the blocks happen to fall.
 */
export function placeNotes(body: string, notes: readonly PlanNote[]): PlacedNote[] {
	if (notes.length === 0) return [];
	const blocks = planBlocks(body);
	const reach = reachOf(body);
	return notes.map((note) => {
		const section = reach.get(note.section as SectionId);
		if (section === undefined) return { note };
		const quote = note.quote === undefined ? "" : plain(note.quote);
		if (quote === "") return { note, line: section.line };
		const whole = blockHolding(blocks, section, quote);
		if (whole !== undefined) return { note, line: whole.start };
		const opening = blockHolding(blocks, section, quote.slice(0, OPENING));
		return { note, line: (opening ?? { start: section.line }).start };
	});
}

/**
 * What a reader means by a note, and what each kind obliges: one table, read by the wire rule, the
 * paragraph a model gets, that paragraph's key, the claim check and the page's own row.
 *
 * `mark` is what a marked line writes before the quote, and it is empty for a note on purpose — a note
 * is the unmarked case in the record and on the page, so a ledger written before this table existed
 * reads exactly as it always did. `obligation` is the one clause a reader and an agent are both told,
 * because a vocabulary defined twice is a vocabulary that drifts.
 */
export interface NoteKind {
	/** The record's word, and the tool schema's value. */
	readonly id: NoteIntent;
	/** What the summary writes before the quote; empty is the unmarked kind. */
	readonly mark: string;
	/** What the kind obliges, in one clause: the key's and the page's gloss's own words. */
	readonly obligation: string;
	/** What the composer's add button says for this kind. */
	readonly add: string;
	/** What the composer's placeholder says for this kind. */
	readonly hint: string;
	/** The states this kind's outcome may carry; absent means any, which is a note's allowance. */
	readonly states?: readonly NoteOutcomeState[];
}

/** A note: the kind every ledger written before this table holds, and the one a line does not mark. */
const NOTE: NoteKind = {
	id: "note",
	mark: "",
	obligation: "an argument, which the agent weighs before it revises",
	add: "Add note",
	hint: "Leave a note on this part of the plan (Ctrl+Enter to add)",
};

/** A direction to rewrite, carrying how far it reaches. */
const REFINE: NoteKind = {
	id: "refine",
	mark: "refine",
	obligation: "a direction to rewrite, as far as its reach",
	add: "Add direction",
	hint: "Say what to rewrite (Ctrl+Enter to add)",
	// A direction is answered by the rewrite: it landed, or the agent says why it did not.
	states: ["applied", "declined"],
};

/** A question, which is answered in words rather than a rewrite. */
const ASK: NoteKind = {
	id: "ask",
	mark: "ask",
	obligation: "a question, answered in words, not a rewrite",
	add: "Add question",
	hint: "Ask a question about this part (Ctrl+Enter to add)",
	// A question is answered and nothing else: words, not a rewrite.
	states: ["answered"],
};

/** Every kind by id, so a reader that wants one names it; a kind left out is a type error here. */
export const NOTE_KIND: Readonly<Record<NoteIntent, NoteKind>> = { note: NOTE, refine: REFINE, ask: ASK };

/** The kinds in the order the schema and every refusal name them. */
export const NOTE_KINDS: readonly NoteKind[] = [NOTE_KIND.note, NOTE_KIND.refine, NOTE_KIND.ask];

/** The kind a note carries: an absent intent is a note, which is what every older ledger holds. */
export function noteKindOf(note: PlanNote): NoteKind {
	if (note.intent === undefined) return NOTE;
	return NOTE_KIND[note.intent] ?? NOTE;
}

/**
 * The notes as the one paragraph a model reads, with the key it is read with.
 *
 * A marked line carries its kind and, for a refine, its reach; a note is unmarked. The key is emitted
 * only when a marked line is present, so a review of plain notes is the paragraph it always was — and
 * the two are one string here, because a caller that could take the lines without the key would hand
 * a model `[ask]` and never say what it wants back.
 *
 * Grouped by section rather than listed in the order they were made, because what the model is asked
 * for is a revision: a section's notes are the change that section needs. A settled note stays in the
 * record and is marked, so the model reads what is closed without treating it as new.
 */
export function briefNotes(notes: readonly PlanNote[]): string {
	// A draft is the reader's, not the model's: it has not been sent, so this round is not asked to
	// answer it. One filter at the door, so every caller that words a round inherits the rule.
	const sent = notes.filter((note) => note.draft !== true);
	const summary = notesSummary(sent);
	if (summary === "") return "";
	const marked = NOTE_KINDS.filter((kind) => kind.mark !== "" && sent.some((note) => noteKindOf(note).id === kind.id));
	if (marked.length === 0) return summary;
	const key = marked
		.map((kind) => {
			// A reach is a refine's only, so the key spells it exactly when one carried it.
			const reach = sent.some((note) => noteKindOf(note).id === kind.id && note.scope !== undefined);
			const mark = reach ? `\`[${kind.mark} \u00b7 <reach>]\`` : `\`[${kind.mark}]\``;
			return `${mark} \u2014 ${kind.obligation}`;
		})
		.join("; ");
	return `Marked lines carry a kind: ${key}. An unmarked line is a note: ${NOTE.obligation}.\n\n${summary}`;
}

/** The paragraph itself, unexported: `briefNotes` is the door, so no caller can drop the key. */
function notesSummary(notes: readonly PlanNote[]): string {
	const lines: string[] = [];
	for (const rule of PLAN_SECTIONS) {
		const under = notes.filter((note) => note.section === rule.id);
		if (under.length === 0) continue;
		lines.push(`## ${rule.title}`);
		// The instant leads, because it is the name an answer uses: the review prints it, the model
		// copies it, and `answers` matches on exactly these characters. A number would be a second
		// name for the same note, and one of the two would eventually be counted wrong.
		for (const note of under) {
			const quote = note.quote === undefined ? "" : `\u201c${note.quote}\u201d \u2014 `;
			// A note keeps its lines: the instant leads the first, and a continuation is indented under
			// it so a model reading the paragraph never takes one of them for a second note.
			const body = note.text.replace(/\r\n?/g, "\n").split("\n");
			const lead = `${note.at} ${noteMark(note)}${quote}`;
			body.forEach((line, at) => {
				const start = at === 0 ? lead : "  ";
				const end = at === body.length - 1 && note.resolved === true ? " (resolved)" : "";
				lines.push(`${start}${line}${end}`);
			});
		}
	}
	return lines.join("\n");
}

/** The prefix a line wears: `[refine \u00b7 plan] `, `[ask] `, or nothing at all for a note. */
function noteMark(note: PlanNote): string {
	const kind = noteKindOf(note);
	if (kind.mark === "") return "";
	const reach = note.scope === undefined ? "" : ` \u00b7 ${note.scope}`;
	return `[${kind.mark}${reach}] `;
}

/**
 * The states a kind's outcome may carry.
 *
 * A note names none, and takes any of them: an argument can be applied, declined, answered or left
 * open, because the reader made no claim about what should happen to the plan. A refine's answer is
 * the rewrite itself, and an ask's is words — so each names its own, and a claim that contradicts the
 * kind is refused rather than stored as a fact the note would then misstate.
 */
export function outcomeStatesFor(kind: NoteKind): readonly NoteOutcomeState[] {
	return kind.states ?? NOTE_OUTCOMES;
}
