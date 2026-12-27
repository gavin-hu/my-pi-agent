/**
 * Plan notes: the one list a review writes, filed under the plan's own sections (pure).
 *
 * A note is not a comment in the margin. It names a section — the identity `lib/record/plans/sections.ts` gives a
 * plan's parts, which outlives the heading — and, when the reader had words selected, the quote they
 * were looking at. The record lives in the plan's ledger (`PlanNote` in `lib/record/plans/ledger.ts`), so the body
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
import {
	PLAN_SECTIONS,
	sectionById,
	sectionHeadings,
	type SectionId,
} from "@gavin-hu/pi-bytefly/lib/record/plans/sections.ts";
import { type PlanNote, renderLedger } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import { readPlanFile } from "@gavin-hu/pi-bytefly/lib/record/plans/plan-file.ts";
import type { NoteOutcomeState } from "./doc/notes.ts";
import { noteKindOf, outcomeStatesFor } from "./doc/notes.ts";

/** Why a note was refused: one sentence a caller shows, and the plan untouched. */
export class NoteRefused extends Error {
	/** The status a route answers with: a note the plan cannot show is the request's fault. */
	readonly status = 400;
}

/**
 * The plan with this list as its notes.
 *
 * Every note must name a section the plan holds, in the one heading this build writes. A note on a
 * section the body spells the old way is kept and left unplaced rather than filed under a heading no
 * reader ranks. The body is untouched and the machine half is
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
 * The plan with one draft note stored, replacing the draft already at that place when it is newer.
 *
 * A draft is written the moment it is made rather than when it is sent, so the other surface reading
 * the same plan sees it and a reload restores it. The round's own save is what promotes it: the list
 * a save posts carries no `draft` flag, and this list replaces the plan's — so sending is the one
 * thing that turns a draft into a note.
 *
 * One draft per place, and the later `at` wins. The instant is the record's own order, while the
 * order requests arrive in is the network's: a retried or reordered write must not clobber a note the
 * reader wrote after the one it would land over.
 */
export function withDraftNote(content: string, draft: PlanNote): string {
	const file = readPlanFile(content);
	if (!file.ok) throw new NoteRefused(file.error.message);
	const held = file.file.ledger.notes ?? [];
	const at = (note: PlanNote): number => Date.parse(note.at);
	const samePlace = (note: PlanNote): boolean => note.section === draft.section && note.draft === true;
	const existing = held.find(samePlace);
	// The same note arriving late is not news: the draft already stored is the later one.
	if (existing !== undefined && at(existing) > at(draft)) return content;
	return withPlanNotes(content, [...held.filter((note) => !samePlace(note)), { ...draft, draft: true }]);
}

/** The rewritten plan, and how many of the previous plan's notes the rewrite could not keep. */
export interface CarriedNotes {
	/** The plan with the surviving notes in its ledger. */
	content: string;
	/** Notes on a section the new body no longer holds, which nothing in that plan could draw. */
	dropped: number;
}

/**
 * The rewritten plan, with the notes the plan it replaces carried, and the count it could not keep.
 *
 * A refine rewrites the body, and the reader's notes are the question that rewrite answers: dropping
 * them would discard what somebody asked for the moment it was acted on. Nothing is re-anchored — a
 * note names a section, so it survives a rewrite by construction — and a note whose section the new
 * body no longer holds is dropped, because nothing in that plan could draw it. The count is returned
 * so the write can say so rather than losing a question in silence.
 */
export function carryNotes(previous: string, next: string): CarriedNotes {
	const before = readPlanFile(previous);
	const after = readPlanFile(next);
	if (!before.ok || !after.ok) return { content: next, dropped: 0 };
	const kept = [...(after.file.ledger.notes ?? [])];
	let dropped = 0;
	for (const note of before.file.ledger.notes ?? []) {
		const id = note.section as SectionId;
		const present = kept.some((held) => held.section === note.section && held.at === note.at);
		if (sectionById(id) === undefined || !bodyHolds(after.file.body, id)) {
			if (!present) dropped += 1;
			continue;
		}
		if (present) continue;
		kept.push(note);
	}
	if ((after.file.ledger.notes ?? []).length === kept.length) return { content: next, dropped };
	return { content: `${after.file.body}\n\n${renderLedger({ ...after.file.ledger, notes: kept })}`, dropped };
}

/**
 * Whether the body holds a section, in the one heading this build writes.
 *
 * The one question both the writer and the placement ask, of the same table: a body that still says
 * `## Approach` does not hold `steps`, so a note filed there is kept and left unplaced.
 */
function bodyHolds(body: string, id: SectionId): boolean {
	return sectionHeadings(id).some((title) => hasSection(body, title));
}

/**
 * What became of one note, as an agent names it when it presents the revised plan.
 *
 * The note is named by its instant, which is the one field a page's note always carries and a
 * revision can read back; the reason is the agent's own sentence about it — why a decline, or the
 * words an answer returns — and the kind decides which states are open at all.
 */
export interface NoteOutcomeClaim {
	/** The instant the note was made: how a revision names the note it answers. */
	at: string;
	state: NoteOutcomeState;
	/** Why it was declined, or the words it answered with, in the agent's own words. */
	reason?: string;
}

/**
 * The plan with each named note's outcome written, and no other word of it touched.
 *
 * An outcome is a property of the note rather than of the session, so it is written here, once, and
 * read back by whatever page opens the plan next: a card states `applied in rev 3` without having
 * watched the revision arrive. Three refusals keep it honest — a claim that names no note in the
 * ledger, one that names two, because a claim is answered per note and a guess here would land on
 * the wrong card, and one whose state the note's own kind cannot carry.
 *
 * The revision is the one being presented, which the store reads from the text it holds — the same
 * digest a page rendered — so a note is answered in the terms the page shows, not a number kept here.
 */
export function answerNotes(content: string, claims: readonly NoteOutcomeClaim[], rev: string): string {
	const file = readPlanFile(content);
	if (!file.ok) throw new NoteRefused(file.error.message);
	const notes = file.file.ledger.notes ?? [];
	for (const claim of claims) {
		const named = notes.filter((note) => note.at === claim.at);
		if (named.length !== 1) {
			throw new NoteRefused(
				named.length === 0
					? `no note was made at ${claim.at}: an outcome names the note it answers, and this plan holds ${held(notes)}`
					: `two notes were made at ${claim.at}: an outcome cannot say which it answers`,
			);
		}
		// The reader chose what the note asks for, so the answer has to be one its kind can take: an
		// ask is answered in words, a direction lands or is declined, and only a note — or a ledger
		// written before the kinds existed — takes any answer at all.
		const kind = noteKindOf(named[0]);
		const allowed = outcomeStatesFor(kind);
		if (!allowed.includes(claim.state)) {
			throw new NoteRefused(
				`the note at ${claim.at} is marked \`${kind.id}\`: its outcome is ${allowed.map((state) => `\`${state}\``).join(" or ")}`,
			);
		}
	}
	const answered = notes.map((note) => {
		const claim = claims.find((one) => one.at === note.at);
		if (claim === undefined) return note;
		return {
			...note,
			outcome: { state: claim.state, rev, ...(claim.reason === undefined ? {} : { reason: claim.reason }) },
		};
	});
	return `${file.file.body}\n\n${renderLedger({ ...file.file.ledger, notes: answered })}`;
}

/**
 * The instants a plan holds, in one clause — the list a refused claim is answered with.
 *
 * A retry that has to ask for the notes again costs a round, and the round it already holds is the
 * answer: `briefNotes` prints these same instants, so the refusal names the shape of what it wanted.
 */
function held(notes: readonly PlanNote[]): string {
	return notes.length === 0 ? "no notes at all" : `notes at ${notes.map((note) => note.at).join(", ")}`;
}
