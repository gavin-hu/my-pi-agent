/**
 * Field notes: the comments a reader writes about one row of a plan's promise band (pure).
 *
 * A field note is not a block comment. A block comment (`feedback.ts`) quotes the prose it sits
 * under and becomes a `> [!REVIEW]` marker in the body; a field note names a *row* — the outcome
 * line, the third check, the alternative's reason — and lands in the plan's comments list, which
 * the terminal already drew (#1134) and which had no writer until this module.
 *
 * The list is `PlanDocument.comments`: the record's `comments:` block on a schema-1 plan, the
 * ledger's key on a schema-2 one. Both halves are read through `document.ts`, so a caller here
 * never learns which schema it holds — the same rule `plan-file.ts` states for every reader.
 *
 * Two rules are why this is a module rather than a few lines in the store. A note is addressed by
 * a row the plan actually draws, so a note about a field the page has no row for is refused
 * instead of stored where nothing can show it. And a page re-posts its whole list on every save,
 * so the merge replaces *that author's* note at a row and keeps the settlement it already carries,
 * which is what makes a second save idempotent and leaves another writer's note at the same row
 * exactly as they wrote it.
 */

import { readPlanDocument } from "./doc/projections.ts";
import { normalizeAuthor } from "./feedback.ts";
import { renderLedger } from "./ledger.ts";
import { readPlanFile } from "./plan-file.ts";
import { bands, type PlanComment } from "./record.ts";
import { renderRecord } from "./record-write.ts";

/** One note, as the review page states it: the row it is about, and what it says. */
export interface FieldNote {
	/** The band row's kind, which is the `data-kind` the page draws it under. */
	field: string;
	/** The 0-based item, for the kinds that have one. */
	index?: number;
	/** What the reader wrote. */
	text: string;
	/** Who wrote it; the owner's is empty, and an older record may spell it the same way. */
	author: string;
}

/** Why a note was refused: one sentence a caller shows, and the plan untouched. */
export class FieldNoteRefused extends Error {
	/** The status a route answers with: a note the plan cannot show is the request's fault. */
	readonly status = 400;
}

/**
 * The field notes a request body carried, or nothing when one of them is malformed.
 *
 * A page posts the list it holds on every save, so an absent `notes` key is a page that wrote
 * none — the same request a build before this one sends.
 */
export function coerceFieldNotes(value: unknown): FieldNote[] | undefined {
	if (value === undefined) return [];
	if (!Array.isArray(value)) return undefined;
	const notes: FieldNote[] = [];
	for (const item of value) {
		if (typeof item !== "object" || item === null || Array.isArray(item)) return undefined;
		const held = item as Record<string, unknown>;
		if (typeof held.field !== "string" || held.field === "") return undefined;
		if (typeof held.text !== "string" || held.text.trim() === "") return undefined;
		if (held.index !== undefined && (typeof held.index !== "number" || !Number.isInteger(held.index) || held.index < 0))
			return undefined;
		if (held.author !== undefined && typeof held.author !== "string") return undefined;
		notes.push({
			field: held.field,
			...(held.index === undefined ? {} : { index: held.index as number }),
			text: held.text,
			author: typeof held.author === "string" ? held.author : "",
		});
	}
	return notes;
}

/** One row as a key: the kind and the item, so two notes on one row are the same key. */
function rowKey(note: { field: string; index?: number }): string {
	return `${note.field}#${note.index ?? ""}`;
}

/**
 * The list with this author's notes at the named rows replaced, and every other note kept.
 *
 * Order is the order notes were made: an existing row keeps its place, and a new one is appended.
 * A replaced note keeps its `resolved` when its words did not change, because settling a note and
 * then saving the page again must not reopen it.
 */
export function mergeFieldNotes(
	existing: readonly PlanComment[],
	notes: readonly FieldNote[],
	author: string,
): PlanComment[] {
	const mine = normalizeAuthor(author);
	const stated = new Map(notes.map((note) => [rowKey(note), note]));
	const merged: PlanComment[] = [];
	for (const comment of existing) {
		const note = stated.get(rowKey(comment));
		const own = normalizeAuthor(comment.author) === mine;
		if (!own || note === undefined) {
			merged.push(comment);
			continue;
		}
		stated.delete(rowKey(comment));
		merged.push({
			...note,
			author,
			...(comment.text === note.text && comment.resolved !== undefined ? { resolved: comment.resolved } : {}),
		});
	}
	for (const note of stated.values()) merged.push({ ...note, author });
	return merged;
}

/**
 * The plan's text with these notes in its comments list.
 *
 * Every note must name a row the plan draws: the page anchors the composer to one, and a note on a
 * field nothing shows would be invisible in both surfaces. The body is untouched, and the machine
 * half is re-rendered whole, so the revision does not move — a comment is not an edit.
 */
export function withFieldNotes(content: string, notes: readonly FieldNote[], author: string): string {
	const file = readPlanFile(content);
	if (!file.ok) throw new FieldNoteRefused(file.error.message);
	const document = readPlanDocument(content);
	if (!document.ok) throw new FieldNoteRefused(document.error.message);
	const drawn = bands(document.document.promise);
	const rows = new Set(drawn.map((line) => rowKey({ field: line.kind, index: line.index })));
	for (const note of notes) {
		if (note.text.trim() === "") throw new FieldNoteRefused("a note with no text is not a note");
		if (!rows.has(rowKey(note))) {
			const at = note.index === undefined ? `\`${note.field}\`` : `\`${note.field}\` row ${note.index}`;
			throw new FieldNoteRefused(`the plan draws no ${at} to comment on`);
		}
	}
	const merged = mergeFieldNotes(document.document.comments, notes, author);
	if (file.file.schema === 2) return `${file.file.body}\n\n${renderLedger({ ...file.file.ledger, comments: merged })}`;
	return renderRecord({ ...file.file.record, comments: merged }, file.file.body);
}
