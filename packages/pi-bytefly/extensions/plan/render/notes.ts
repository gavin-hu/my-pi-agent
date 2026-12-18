/**
 * The notes block: what was said about a plan, as one list after its words (pure).
 *
 * The terminal cannot thread a note through the body — it renders Markdown per section and keeps no
 * source-line map, so a note under a block is impossible and one under a section is a guess. It draws
 * them as one block instead: verdict first, then the place, the words it quoted, and what the reader
 * said. `§ Steps` is the section the note is filed under, and a quote is the browser's alone — a
 * terminal note carries no words to point at, so it prints `—` where the page prints `“…”`.
 *
 * The block closes the body rather than sitting above it: the plan is read uninterrupted, `G` is how a
 * reader reaches what was said about it, and the screen's scroll row carries the count. Drafts lead,
 * because they are the reader's own and unsent.
 *
 * Value-only: the caller brings the theme, its drafts and the plan's notes.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth } from "@earendil-works/pi-tui";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { sectionById, type SectionId } from "@gavin-hu/pi-bytefly/lib/record/plans/sections.ts";
import type { PlanNote } from "@gavin-hu/pi-bytefly/lib/record/plans/ledger.ts";
import type { NoteDraft } from "./note-composer.ts";
/**
 * What became of one note, in the column every row starts with.
 *
 * The answer *is* the state, so this is the whole of a note's status: a draft the reader has not sent,
 * an open note nothing has come back for, and the revision that applied, declined or answered it.
 */
export function verdict(theme: Theme, note: PlanNote): string {
	if (note.draft === true) return paint(theme, "accent", `${GLYPHS.plan} draft`);
	const outcome = note.outcome;
	if (outcome === undefined || outcome.state === "open") return paint(theme, "faint", `${GLYPHS.plan} open`);
	const rev = outcome.rev === undefined ? "" : ` rev ${outcome.rev}`;
	if (outcome.state === "applied") return paint(theme, "ok", `${GLYPHS.check}${rev}`);
	if (outcome.state === "declined") return paint(theme, "warn", `${GLYPHS.cross}${rev}`);
	return paint(theme, "accent", `${GLYPHS.unknown}${rev}`);
}

/** One row per note, in the order a reader scans it: verdict, place, quote, words. */
function noteRows(theme: Theme, notes: readonly PlanNote[], width: number): string[] {
	const rows: string[] = [];
	for (const note of notes) {
		const title = sectionById(note.section as SectionId)?.title;
		const place = paint(theme, "meta", `§ ${title ?? "—"}`);
		const quote =
			note.quote === undefined || note.quote.trim() === ""
				? ""
				: `${paint(theme, "faint", `“${sanitizeLine(note.quote)}”`)} ${paint(theme, "faint", "—")} `;
		const settled = note.resolved === true ? paint(theme, "faint", " · settled") : "";
		rows.push(
			truncateToWidth(
				`  ${verdict(theme, note)}  ${place}  ${quote}${paint(theme, "label", sanitizeLine(note.text))}${settled}`,
				width,
			),
		);
	}
	return rows;
}

/**
 * The drafts a model holds, as the screen's map: one per place, so a draft an earlier round wrote is
 * the one this screen edits, sends, or refuses to leave behind.
 */
export function seededDrafts(notes: readonly { note: PlanNote }[]): Map<string, NoteDraft> {
	const held = new Map<string, NoteDraft>();
	for (const { note } of notes)
		if (note.draft === true)
			held.set(note.section, { place: note.section, kind: note.intent ?? "note", body: note.text });
	return held;
}

/** How many notes a reader holds: the model's sent notes, less the drafts the map already carries. */
export function notesHeld(notes: readonly { note: PlanNote }[], drafts: number): number {
	return notes.filter(({ note }) => note.draft !== true).length + drafts;
}

/** The block: a label with the count, then the rows, then a blank. Nothing when no note was written. */
export function notesBlock(
	theme: Theme,
	drafts: readonly NoteDraft[],
	notes: readonly PlanNote[],
	width: number,
): string[] {
	// A draft reaches this block from the screen's map or from the model, never twice: the map is the
	// screen's projection of the same notes, so the model's draft rows are the ones it already holds.
	const sent = notes.filter((note) => note.draft !== true);
	const total = drafts.length + sent.length;
	if (total === 0) return [];
	// A screen's draft is not a record yet — the store stamps its instant when it is sent — so the row
	// carries no time and exists only to say what a send would carry.
	const held = drafts.map(
		(draft): PlanNote => ({ at: "", section: draft.place, text: draft.body, intent: draft.kind, draft: true }),
	);
	return [
		truncateToWidth(`  ${paint(theme, "faint", `NOTES  ${total}`)}`, width),
		...noteRows(theme, [...held, ...sent], width),
		"",
	];
}
