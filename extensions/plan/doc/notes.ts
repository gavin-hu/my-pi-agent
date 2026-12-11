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
 * Value-only: the caller brings the body.
 *
 * The record itself is this module's too: one table of fields, read by the page's request body and
 * by the plan file, written by the ledger in one order. The two readers differ in strength rather
 * than in shape — a request only has to name a section, a file has to name one the plan holds — so
 * the difference is one rule per field and not a second list to keep in step.
 */

import { planBlocks, type PlanBlock } from "../blocks.ts";
import type { PlanNote } from "../ledger.ts";
import { scanDoc } from "./scan.ts";
import { PLAN_SECTIONS, sectionById } from "./sections.ts";
import { sectionIdOf, type SectionId } from "./sections.ts";

/** Longest quote one note may carry: a selection, clipped, and never a second paragraph. */
export const MAX_QUOTE_LENGTH = 500;
/** Most notes one save may carry: a page can hold more than a plan may carry. */
export const MAX_NOTES = 200;
/** Longest note, after collapsing it to one line: a note, not a second plan. */
export const MAX_NOTE_LENGTH = 2000;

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
	return text
		.replace(/[`*_~>]/g, "")
		.replace(/\s+/g, " ")
		.trim();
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
 * is the unmarked case in the record and on the card, so a ledger written before this table existed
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
	hint: "Leave a note on this part of the plan (Enter to add)",
};

/** A direction to rewrite, carrying how far it reaches. */
const REFINE: NoteKind = {
	id: "refine",
	mark: "refine",
	obligation: "a direction to rewrite, as far as its reach",
	add: "Add direction",
	hint: "Say what to rewrite (Enter to add)",
	// A direction is answered by the rewrite: it landed, or the agent says why it did not.
	states: ["applied", "declined"],
};

/** A question, which is answered in words on its own card. */
const ASK: NoteKind = {
	id: "ask",
	mark: "ask",
	obligation: "a question, answered in words on its card",
	add: "Add question",
	hint: "Ask a question about this part (Enter to add)",
	// A question is answered and nothing else: words, not a rewrite.
	states: ["answered"],
};

/** Every kind by id, so a reader that wants one names it; a kind left out is a type error here. */
export const NOTE_KIND: Readonly<Record<NoteIntent, NoteKind>> = { note: NOTE, refine: REFINE, ask: ASK };

/** The kinds in the order the schema and every refusal name them. */
export const NOTE_KINDS: readonly NoteKind[] = [NOTE_KIND.note, NOTE_KIND.refine, NOTE_KIND.ask];

/** The record's three words, in that order: what the schema and every refusal print. */
export const NOTE_INTENT_IDS: readonly NoteIntent[] = [NOTE_KIND.note.id, NOTE_KIND.refine.id, NOTE_KIND.ask.id];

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
			lines.push(`${note.at} ${noteMark(note)}${quote}${note.text}${note.resolved === true ? " (resolved)" : ""}`);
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
 * Which reader is asking: a page's request body, or the plan file.
 *
 * The wire is the weaker reader on purpose: a request posts the list the page holds on every save, so
 * it is bounded and forgiving where the file is exact — a section only has to be named (the write
 * refuses one the body has lost, `plan-note.ts`) and a quote may be empty, which is the same fact as
 * none to the page that drew it. The file is the record a reader reopens and a signature covers, so
 * there every field is read to the strongest claim it can make.
 */
export type NoteSurface = "wire" | "file";

/**
 * What a reader means by a note: the three answers a review can need, in the order the schema names
 * them. The kinds themselves, and what each obliges, are one table above.
 */
export type NoteIntent = "note" | "refine" | "ask";

/** How far a refine reaches. Absent on a note or an ask, which are about the words they quote. */
export const NOTE_SCOPES = ["block", "section", "plan"] as const;
export type NoteScope = (typeof NOTE_SCOPES)[number];

/**
 * What became of a note, as the revision that answered it left it.
 *
 * `applied` and `declined` are the agent's answers to a refine, `answered` is an ask's, and `open` is
 * every note no revision has come back for — so a note is never silently dropped by a rewrite, and a
 * page reopened later states the same fact without having watched it arrive.
 */
export const NOTE_OUTCOMES = ["applied", "declined", "answered", "open"] as const;
export type NoteOutcomeState = (typeof NOTE_OUTCOMES)[number];

/**
 * The states a kind's outcome may carry.
 *
 * A note names none, and takes any of them: an argument can be applied, declined, answered or left
 * open, because the reader made no claim about what should happen to the plan. A refine's answer is
 * the rewrite itself, and an ask's is words — so each names its own, and a claim that contradicts the
 * kind is refused rather than stored as a fact the card would then misstate.
 */
export function outcomeStatesFor(kind: NoteKind): readonly NoteOutcomeState[] {
	return kind.states ?? NOTE_OUTCOMES;
}

/** A note's outcome: what became of it, and the revision that said so. */
export interface NoteOutcome {
	state: NoteOutcomeState;
	/** The revision it came back in, as `pageRevision` names one. */
	rev?: string;
	/** The agent's sentence about the note: why it declined, or the words it answered with. */
	reason?: string;
}

/** The shape a revision's name may take, as the save route reads one. */
const REVISION = /^[A-Za-z0-9_-]{1,64}$/;

/** One field's reading: the value the record keeps, or why the field is refused. */
type FieldRead = { value: unknown } | { why: string };

/** One field of a note, and the one rule that reads it on either surface. */
interface NoteRule {
	field: keyof PlanNote;
	/** Whether a record is well formed with the field left out. */
	optional?: true;
	read(value: unknown, surface: NoteSurface): FieldRead;
}

/** The sentence a section field is refused with, listing what a plan may say instead. */
function sectionRefusal(): string {
	return `is not a section: ${PLAN_SECTIONS.map((row) => row.id).join(", ")}`;
}

const NOTE_RULES: readonly NoteRule[] = [
	{
		// The instant orders a section's notes, and is how a new revision names the note it answers.
		field: "at",
		read(value) {
			if (typeof value !== "string" || value.trim() === "") return { why: "must be an ISO instant" };
			if (Number.isNaN(Date.parse(value))) return { why: `is not an instant: ${value}` };
			return { value };
		},
	},
	{
		// A section id, because a signature's digest keys by it and a note nothing can place is a note
		// nothing can draw.
		field: "section",
		read(value, surface) {
			if (typeof value !== "string") return { why: sectionRefusal() };
			if (surface === "wire") return value === "" ? { why: "must name a section" } : { value };
			return sectionById(value as SectionId) === undefined ? { why: sectionRefusal() } : { value };
		},
	},
	{
		field: "text",
		read(value, surface) {
			if (typeof value !== "string" || value.trim() === "") return { why: "must say what it says" };
			if (surface === "wire" && value.length > MAX_NOTE_LENGTH) return { why: `is past ${MAX_NOTE_LENGTH} characters` };
			return { value };
		},
	},
	{
		// The words the reader had selected, kept so a card can say what it was about after they moved.
		field: "quote",
		optional: true,
		read(value, surface) {
			if (typeof value !== "string") return { why: "must name the words the reader saw" };
			if (value.length > MAX_QUOTE_LENGTH) return { why: `is past ${MAX_QUOTE_LENGTH} characters` };
			if (value.trim() === "") {
				// The page posts the list it holds, and a note on a whole section has no quote: an empty
				// string is that same fact, so the wire drops it and the file refuses to hold it.
				return surface === "wire" ? { value: undefined } : { why: "must name the words the reader saw" };
			}
			return { value };
		},
	},
	{
		// What the reader means by it: the one field an agent reads before it revises anything.
		field: "intent",
		optional: true,
		read(value) {
			const known = typeof value === "string" && (NOTE_INTENT_IDS as readonly string[]).includes(value);
			return known ? { value } : { why: `must be one of: ${NOTE_INTENT_IDS.join(", ")}` };
		},
	},
	{
		// How far a refine reaches. A scope without an intent is a field nothing reads, not a fault:
		// the composer writes them together, and an older note has neither.
		field: "scope",
		optional: true,
		read(value) {
			const known = typeof value === "string" && (NOTE_SCOPES as readonly string[]).includes(value);
			return known ? { value } : { why: `must be one of: ${NOTE_SCOPES.join(", ")}` };
		},
	},
	{
		// What became of it: written by `present` when the plan comes back, never by the page.
		field: "outcome",
		optional: true,
		read(value) {
			if (typeof value !== "object" || value === null || Array.isArray(value)) return { why: "must be a map" };
			const held = value as Record<string, unknown>;
			const state = held.state;
			if (typeof state !== "string" || !(NOTE_OUTCOMES as readonly string[]).includes(state))
				return { why: `must name a state: ${NOTE_OUTCOMES.join(", ")}` };
			const outcome: NoteOutcome = { state: state as NoteOutcomeState };
			if (held.rev !== undefined) {
				if (typeof held.rev !== "string" || !REVISION.test(held.rev))
					return { why: "must name the revision it came back in" };
				outcome.rev = held.rev;
			}
			if (held.reason !== undefined) {
				if (typeof held.reason !== "string" || held.reason.trim() === "" || held.reason.length > MAX_NOTE_LENGTH)
					return { why: "must be a sentence: why it declined, or the words it answered with" };
				outcome.reason = held.reason;
			}
			return { value: outcome };
		},
	},
	{
		// The reviewer's own toggle, which is not an outcome: a settled note is one they are done with.
		field: "resolved",
		optional: true,
		read(value) {
			return typeof value === "boolean" ? { value } : { why: "must be true or false" };
		},
	},
	{
		// Written, not yet sent. Only `true` is a fact worth storing: `false` is the absence of the
		// key, which is what every note a round carried already says.
		field: "draft",
		optional: true,
		read(value) {
			if (value === false) return { value: undefined };
			return value === true ? { value: true } : { why: "must be true" };
		},
	},
];

/**
 * One note read from a page's body or from a file: the record, or the field that refused it.
 *
 * A field's absence is read by its own rule when it is required, so a note with no `at` is refused by
 * the sentence that names the instant. An unknown key is dropped rather than refused: a page posts the
 * list it holds, and a build that predates a field must not fail a save over it.
 */
export function readNote(
	value: unknown,
	surface: NoteSurface,
): { note: PlanNote } | { field: keyof PlanNote | ""; why: string } {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		return { field: "", why: "must be a map" };
	}
	const fields = value as Record<string, unknown>;
	const note: Record<string, unknown> = {};
	for (const rule of NOTE_RULES) {
		const held = fields[rule.field];
		if (held === undefined && rule.optional === true) continue;
		const read = rule.read(held, surface);
		if ("why" in read) return { field: rule.field, why: read.why };
		if (read.value !== undefined) note[rule.field] = read.value;
	}
	return { note: note as unknown as PlanNote };
}

/**
 * The note as the ledger writes it: every field the record holds, in the order this format declares.
 *
 * One writer, so a note's JSON is the same bytes however it reached the file.
 */
export function noteRecord(note: PlanNote): Record<string, unknown> {
	const record: Record<string, unknown> = { at: note.at, section: note.section };
	if (note.quote !== undefined) record.quote = note.quote;
	record.text = note.text;
	if (note.intent !== undefined) record.intent = note.intent;
	if (note.scope !== undefined) record.scope = note.scope;
	if (note.outcome !== undefined) {
		const outcome: Record<string, unknown> = { state: note.outcome.state };
		if (note.outcome.rev !== undefined) outcome.rev = note.outcome.rev;
		if (note.outcome.reason !== undefined) outcome.reason = note.outcome.reason;
		record.outcome = outcome;
	}
	if (note.resolved !== undefined) record.resolved = note.resolved;
	// Last, because it is the one field a reader writes after the note is otherwise whole.
	if (note.draft === true) record.draft = true;
	return record;
}
