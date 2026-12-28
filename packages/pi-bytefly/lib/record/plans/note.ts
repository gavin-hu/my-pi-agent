/**
 * A plan note's record: the fields a page and a file both read, and the one codec that writes them.
 *
 * One table of fields, read by the review page's request body and by the plan file, written by the
 * ledger in one order. The two readers differ in strength rather than in shape — a request only has
 * to name a section, a file has to name one the plan holds — so the difference is one rule per field
 * and not a second list to keep in step.
 *
 * Placement and the kind table's wording stay with the review (`extensions/plan/doc/notes.ts`): this
 * module is only the record `plan` writes and `board` reads to know whether a plan is approved.
 *
 * Value-only: the caller brings the value.
 */

import { memberOf } from "../../base/value.ts";
import { PLAN_SECTIONS } from "./sections.ts";

/** Longest quote one note may carry: a selection, clipped, and never a second paragraph. */
export const MAX_QUOTE_LENGTH = 500;
/** Most notes one save may carry: a page can hold more than a plan may carry. */
export const MAX_NOTES = 200;
/** Longest note: a note, not a second plan. */
export const MAX_NOTE_LENGTH = 2000;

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
 * them.
 */
export const NOTE_INTENT_IDS = ["note", "refine", "ask"] as const;
export type NoteIntent = (typeof NOTE_INTENT_IDS)[number];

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
	/** The agent's sentence about the note: why it declined, or the words it answered with. */
	reason?: string;
}

/**
 * One note a person filed against a section of the plan.
 *
 * A note names a section and quotes the words it is about, so it survives every rewrite the plan can
 * take: a section's id outlives its heading, and a line number and a promise row do not. The quote is
 * what the reader was looking at, kept so a card can say what it was about after the words changed;
 * where it is *drawn* is derived on every read (`extensions/plan/doc/notes.ts`) and never stored, so a rewrite can
 * never leave a placement behind that nothing can check.
 */
export interface PlanNote {
	/** ISO instant the note was made: what orders a section's notes, and the page's to stamp. */
	at: string;
	/** The section it is filed under, as `PLAN_SECTIONS` names it — the key a signature uses too. */
	section: string;
	/** The words the reader had selected, when they had any. */
	quote?: string;
	text: string;
	/** What the reader means by it: an argument, a direction with a scope, or a question. */
	intent?: NoteIntent;
	/** For a refine: how far the direction reaches. */
	scope?: NoteScope;
	/** What became of it, as the revision that answered it left it; written by `present`. */
	outcome?: NoteOutcome;
	resolved?: boolean;
	/**
	 * True while the note is the reader's draft: written, and not yet sent in a round.
	 *
	 * A draft is a record rather than one tab's memory, so the surface that wrote it and the other
	 * surface reading the same plan both see it, a reload restores it, and leaving refuses while one
	 * exists. Absent means sent — which is what every note written before this field holds, so an
	 * older ledger reads exactly as it did.
	 */
	draft?: true;
}

/** The shape a revision's name may take, as the save route reads one. */
const REVISION = /^[A-Za-z0-9_-]{1,64}$/;

/** A rule's answer: the partial record it contributes, or why the field is refused. */
type NoteRuleRead = Partial<PlanNote> | { why: string };

/** One field of a note, and the one rule that reads it on either surface. */
interface NoteRule {
	field: keyof PlanNote;
	/** Whether a record is well formed with the field left out. */
	optional?: true;
	read(fields: Record<string, unknown>, surface: NoteSurface): NoteRuleRead;
}

/** The sentence a section field is refused with, listing what a plan may say instead. */
function sectionRefusal(): string {
	return `is not a section: ${PLAN_SECTIONS.map((row) => row.id).join(", ")}`;
}

const NOTE_RULES: readonly NoteRule[] = [
	{
		// The instant orders a section's notes, and is how a new revision names the note it answers.
		field: "at",
		read(fields) {
			const value = fields.at;
			if (typeof value !== "string" || value.trim() === "") return { why: "must be an ISO instant" };
			if (Number.isNaN(Date.parse(value))) return { why: `is not an instant: ${value}` };
			return { at: value };
		},
	},
	{
		// A section id, because a signature's digest keys by it and a note nothing can place is a note
		// nothing can draw.
		field: "section",
		read(fields, surface) {
			const value = fields.section;
			if (typeof value !== "string") return { why: sectionRefusal() };
			if (surface === "wire") return value === "" ? { why: "must name a section" } : { section: value };
			return PLAN_SECTIONS.some((row) => row.id === value) ? { section: value } : { why: sectionRefusal() };
		},
	},
	{
		field: "text",
		read(fields, surface) {
			const value = fields.text;
			if (typeof value !== "string" || value.trim() === "") return { why: "must say what it says" };
			if (surface === "wire" && value.length > MAX_NOTE_LENGTH) return { why: `is past ${MAX_NOTE_LENGTH} characters` };
			return { text: value };
		},
	},
	{
		// The words the reader had selected, kept so a card can say what it was about after they moved.
		field: "quote",
		optional: true,
		read(fields, surface) {
			const value = fields.quote;
			if (typeof value !== "string") return { why: "must name the words the reader saw" };
			if (value.length > MAX_QUOTE_LENGTH) return { why: `is past ${MAX_QUOTE_LENGTH} characters` };
			if (value.trim() === "") {
				// The page posts the list it holds, and a note on a whole section has no quote: an empty
				// string is that same fact, so the wire drops it and the file refuses to hold it.
				return surface === "wire" ? {} : { why: "must name the words the reader saw" };
			}
			return { quote: value };
		},
	},
	{
		// What the reader means by it: the one field an agent reads before it revises anything.
		field: "intent",
		optional: true,
		read(fields) {
			const intent = memberOf(NOTE_INTENT_IDS, fields.intent);
			return intent === undefined ? { why: `must be one of: ${NOTE_INTENT_IDS.join(", ")}` } : { intent };
		},
	},
	{
		// How far a refine reaches. A scope without an intent is a field nothing reads, not a fault:
		// the composer writes them together, and an older note has neither.
		field: "scope",
		optional: true,
		read(fields) {
			const scope = memberOf(NOTE_SCOPES, fields.scope);
			return scope === undefined ? { why: `must be one of: ${NOTE_SCOPES.join(", ")}` } : { scope };
		},
	},
	{
		// What became of it: written by `present` when the plan comes back, never by the page.
		field: "outcome",
		optional: true,
		read(fields) {
			const value = fields.outcome;
			if (typeof value !== "object" || value === null || Array.isArray(value)) return { why: "must be a map" };
			const held = value as Record<string, unknown>;
			const state = memberOf(NOTE_OUTCOMES, held.state);
			if (state === undefined) return { why: `must name a state: ${NOTE_OUTCOMES.join(", ")}` };
			const outcome: NoteOutcome = { state };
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
			return { outcome };
		},
	},
	{
		// The reviewer's own toggle, which is not an outcome: a settled note is one they are done with.
		field: "resolved",
		optional: true,
		read(fields) {
			const value = fields.resolved;
			return typeof value === "boolean" ? { resolved: value } : { why: "must be true or false" };
		},
	},
	{
		// Written, not yet sent. Only `true` is a fact worth storing: `false` is the absence of the
		// key, which is what every note a round carried already says.
		field: "draft",
		optional: true,
		read(fields) {
			const value = fields.draft;
			if (value === false) return {};
			return value === true ? { draft: true } : { why: "must be true" };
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
	const note: Partial<PlanNote> = {};
	for (const rule of NOTE_RULES) {
		if (fields[rule.field] === undefined && rule.optional === true) continue;
		const read = rule.read(fields, surface);
		if ("why" in read) return { field: rule.field, why: read.why };
		Object.assign(note, read);
	}
	const { at, section, text } = note;
	if (at === undefined || section === undefined || text === undefined) {
		return { field: "", why: "must carry an instant, a section and text" };
	}
	return { note: { ...note, at, section, text } };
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
