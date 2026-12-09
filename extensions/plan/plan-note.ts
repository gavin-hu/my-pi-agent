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
import { type PlanNote, renderLedger } from "./ledger.ts";
import { readPlanFile } from "./plan-file.ts";

/** Why a note was refused: one sentence a caller shows, and the plan untouched. */
export class NoteRefused extends Error {
	/** The status a route answers with: a note the plan cannot show is the request's fault. */
	readonly status = 400;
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
			throw new NoteRefused(`\`${note.section}\` is not a section: ${PLAN_SECTIONS.map((row) => row.id).join(", ")}`);
		}
		if (!bodyHolds(file.file.body, rule.id)) {
			throw new NoteRefused(`the plan has no \`## ${rule.title}\`: a note is filed under a section the plan holds`);
		}
	}
	return `${file.file.body}\n\n${renderLedger({ ...file.file.ledger, notes: [...notes] })}`;
}

/**
 * The rewritten plan, with the notes the plan it replaces carried.
 *
 * A refine rewrites the body, and the reader's notes are the question that rewrite answers: dropping
 * them would discard what somebody asked for the moment it was acted on. Nothing is re-anchored — a
 * note names a section, so it survives a rewrite by construction — and a note whose section the new
 * body no longer holds is dropped, because nothing in that plan could draw it. That is the whole of
 * what `carryFeedback` did with a word-share alignment and a `moved` flag, and it cannot be wrong.
 */
export function carryNotes(previous: string, next: string): string {
	const before = readPlanFile(previous);
	const after = readPlanFile(next);
	if (!before.ok || !after.ok) return next;
	const kept = [...(after.file.ledger.notes ?? [])];
	for (const note of before.file.ledger.notes ?? []) {
		const id = note.section as SectionId;
		if (sectionById(id) === undefined || !bodyHolds(after.file.body, id)) continue;
		if (kept.some((held) => held.section === note.section && held.at === note.at)) continue;
		kept.push(note);
	}
	if ((after.file.ledger.notes ?? []).length === kept.length) return next;
	return `${after.file.body}\n\n${renderLedger({ ...after.file.ledger, notes: kept })}`;
}

/**
 * Whether the body holds a section, in the spelling this build writes or one a stored plan kept.
 *
 * The one question both the writer and the placement ask, of the same table: a plan whose step list
 * still says `## Approach` holds `steps`, so a note filed there is neither refused nor homeless.
 */
function bodyHolds(body: string, id: SectionId): boolean {
	return sectionHeadings(id).some((title) => hasSection(body, title));
}
