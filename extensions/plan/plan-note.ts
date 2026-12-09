/**
 * Plan notes: the one list a review writes, filed under the plan's own sections (pure).
 *
 * A note is not a comment in the margin. It names a section — the identity `doc/sections.ts` gives a
 * plan's parts, which outlives the heading — and, when the reader had words selected, the quote they
 * were looking at. The record lives in the plan's ledger (`PlanNote` in `./ledger.ts`), so the body
 * stays the plan's words: nothing a reviewer writes lands between the paragraphs it is about, and
 * every digest, signature and diff reads one text.
 *
 * A note carries no author. The page is the owner's (a viewer writes nothing) and no path binds a name
 * to a link, so a `by` would be a field nothing could fill: `claimAuthor` had no caller left when the
 * marker codec retired, and this shape is why.
 *
 * Three rules are why this is a module rather than a few lines in the store. A note names a section the
 * plan actually holds, so one about a section somebody removed is refused instead of stored where
 * neither surface can draw it. The page posts the whole list it holds on every save, so a save
 * *replaces* the list — which is what makes a delete delete, and what a merge cannot do without a key
 * the deleted note no longer has. And `at` is the page's, not a clock this build reads: a note keeps
 * the instant it was made, so a draft that survives a reload keeps its place in the order.
 */

import { hasSection } from "./doc/scan.ts";
import { PLAN_SECTIONS, sectionById, sectionHeadings, type SectionId } from "./doc/sections.ts";
import { MAX_QUOTE_LENGTH, type PlanNote, renderLedger } from "./ledger.ts";
import { readPlanFile } from "./plan-file.ts";

/** Most notes one save may carry: a page can hold more than a plan may carry. */
export const MAX_NOTES = 200;
/** Longest note, after collapsing it to one line: a note, not a second plan. */
export const MAX_NOTE_LENGTH = 2000;

/** Why a note was refused: one sentence a caller shows, and the plan untouched. */
export class NoteRefused extends Error {
	/** The status a route answers with: a note the plan cannot show is the request's fault. */
	readonly status = 400;
}

/**
 * The notes a request body carried, or nothing when one of them is malformed.
 *
 * A page posts the list it holds on every save, so an absent `notes` key is a page that wrote none —
 * the same request a build before this one sends. The bounds here are the request's, not the plan's:
 * how many notes one save may carry and how long one may be. An empty quote is a note on the section
 * rather than on words, so it is dropped rather than stored as a value nothing draws.
 */
export function coercePageNotes(value: unknown): PlanNote[] | undefined {
	if (value === undefined) return [];
	if (!Array.isArray(value) || value.length > MAX_NOTES) return undefined;
	const notes: PlanNote[] = [];
	for (const item of value) {
		if (typeof item !== "object" || item === null || Array.isArray(item)) return undefined;
		const held = item as Record<string, unknown>;
		if (typeof held.at !== "string" || Number.isNaN(Date.parse(held.at))) return undefined;
		if (typeof held.section !== "string" || held.section === "") return undefined;
		if (typeof held.text !== "string" || held.text.trim() === "" || held.text.length > MAX_NOTE_LENGTH)
			return undefined;
		if (held.quote !== undefined) {
			if (typeof held.quote !== "string" || held.quote.length > MAX_QUOTE_LENGTH) return undefined;
		}
		if (held.resolved !== undefined && typeof held.resolved !== "boolean") return undefined;
		notes.push({
			at: held.at,
			section: held.section,
			text: held.text,
			...(typeof held.quote !== "string" || held.quote === "" ? {} : { quote: held.quote }),
			...(held.resolved === undefined ? {} : { resolved: held.resolved }),
		});
	}
	return notes;
}

/**
 * The plan with this list as its notes.
 *
 * Every note must name a section the plan holds, in the spelling this build writes or one a stored plan
 * kept (`## Approach` is still `## Execution Steps`). The body is untouched and the machine half is
 * re-rendered whole, so the revision does not move: a note is not an edit. The list replaces the
 * plan's, so a note the page no longer lists is gone — the rule a delete relies on, and the reason this
 * is a replacement rather than the per-row merge the field notes used.
 *
 * Two tabs post the same review's list, so the later save is the list. That is stated rather than
 * guarded: a save does not move `pageRevision`, because the body did not change, so the revision check
 * cannot tell the tabs apart — a merge is what would, and a merge cannot express a delete.
 */
export function withPlanNotes(content: string, notes: readonly PlanNote[]): string {
	const file = readPlanFile(content);
	if (!file.ok) throw new NoteRefused(file.error.message);
	for (const [at, note] of notes.entries()) {
		if (note.text.trim() === "") throw new NoteRefused(`note ${at + 1} has no text: a note says what it says`);
		const rule = sectionById(note.section as SectionId);
		if (rule === undefined) {
			throw new NoteRefused(
				`\`${note.section}\` is not a section: ${PLAN_SECTIONS.map((row) => row.id).join(", ")}`,
			);
		}
		if (!holds(file.file.body, rule.id)) {
			throw new NoteRefused(`the plan has no \`## ${rule.title}\`: a note is filed under a section the plan holds`);
		}
	}
	return `${file.file.body}\n\n${renderLedger({ ...file.file.ledger, notes: [...notes] })}`;
}

/**
 * Whether the body holds a section, in the spelling this build writes or one a stored plan kept.
 *
 * The one question both the writer and the placement ask, of the same table: a plan whose step list
 * still says `## Approach` holds `steps`, so a note filed there is neither refused nor homeless.
 */
function holds(body: string, id: SectionId): boolean {
	return sectionHeadings(id).some((title) => hasSection(body, title));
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
