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
 * The notes as the one paragraph a model reads: numbered, in the plan's own section order, each naming
 * the words it quotes, and marked when the writer settled it.
 *
 * Grouped by section rather than listed in the order they were made, because what the model is asked
 * for is a revision: a section's notes are the change that section needs. A settled note stays in the
 * record and is marked, so the model reads what is closed without treating it as new.
 */
export function notesSummary(notes: readonly PlanNote[]): string {
	const lines: string[] = [];
	let at = 0;
	for (const rule of PLAN_SECTIONS) {
		const under = notes.filter((note) => note.section === rule.id);
		if (under.length === 0) continue;
		lines.push(`## ${rule.title}`);
		for (const note of under) {
			at += 1;
			const quote = note.quote === undefined ? "" : `\u201c${note.quote}\u201d \u2014 `;
			lines.push(`${at}. ${quote}${note.text}${note.resolved === true ? " (resolved)" : ""}`);
		}
	}
	return lines.join("\n");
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
 * What a reader means by a note.
 *
 * `note` argues, `refine` directs with a scope, and `ask` returns words: the three answers a review
 * can need, and the only thing an agent is told about how to act on one.
 */
export const NOTE_INTENTS = ["note", "refine", "ask"] as const;
export type NoteIntent = (typeof NOTE_INTENTS)[number];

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

/** A note's outcome: what became of it, and the revision that said so. */
export interface NoteOutcome {
	state: NoteOutcomeState;
	/** The revision it came back in, as `pageRevision` names one. */
	rev?: string;
	/** Why it was declined, in the agent's own words. */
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
			if (surface === "wire" && value.length > MAX_NOTE_LENGTH)
				return { why: `is past ${MAX_NOTE_LENGTH} characters` };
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
			const known = typeof value === "string" && (NOTE_INTENTS as readonly string[]).includes(value);
			return known ? { value } : { why: `must be one of: ${NOTE_INTENTS.join(", ")}` };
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
			if (typeof value !== "object" || value === null || Array.isArray(value))
				return { why: "must be a map" };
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
					return { why: "must say why, in a sentence" };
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
	return record;
}
