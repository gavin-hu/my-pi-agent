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
 */

import { planBlocks, type PlanBlock } from "../blocks.ts";
import type { PlanNote } from "../ledger.ts";
import { scanDoc } from "./scan.ts";
import { sectionIdOf, type SectionId } from "./sections.ts";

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
