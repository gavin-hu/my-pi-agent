/**
 * The narrow band's one row: the view the reader is in, and both counts, in the short form a
 * 44px row has room for.
 *
 * These are a second **format** of facts the rail already draws, not a second source: the numbers
 * come from `data.steps` and the review's notes exactly as the rail's own rows do, and only the
 * words differ — `1/3` here against the rail's own `Proof` and `Notes` rows, which say the long
 * version for the reader who opened the fold. A chip is a number and nothing else, so its
 * `aria-label` is where the words live: the row is also the fold's own name, and a reader who
 * cannot see the two figures side by side would otherwise hear "All 1/3 1".
 *
 * #729 kept the switch outside the fold because a folded list took the filter with it, and a
 * filtered plan then read as a short one. #732 folds the switch and answers with this row, so the
 * view a reader is in is still named while the fold is shut.
 *
 * The functions read the document rather than taking it, so they cross into the client bundle as
 * one body each (`WEB_BAND_JS`) and a case can drive them with a fake one.
 */

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/page-source.ts";

/** The little of a node this module writes to, so a case can hand it a fake. */
export interface BandNode {
	textContent: string | null;
	setAttribute?(name: string, value: string): void;
}

/** The document slice the band reads: three ids, which a page draws or does not. */
export interface BandDocument {
	getElementById(id: string): BandNode | null;
}

/** The step progress the island carries, in the short `done/total` the band has room for. */
export interface BandSteps {
	done: number;
	total: number;
}

/** The document this function family writes through, as the page holds it. */
function bandDocument(): BandDocument {
	return (globalThis as unknown as { document: BandDocument }).document;
}

/** One list's three numbers, as every figure on the page reads them. */
export interface NotesTally {
	total: number;
	open: number;
	resolved: number;
}

/**
 * The page's one note arithmetic.
 *
 * Four figures ask about the same list — the header's chip, the band's chip, the rail's fact and the
 * notes column's head — and each used to divide it itself, which is how "2 open notes" and "Notes 3"
 * came to sit 300px apart on one screen (#1674). They read this instead: `open` is what the review
 * still has to answer, `resolved` is the history the file keeps, and `total` is the list's length,
 * which is what a column headed "Notes" draws one card per.
 */
export function notesTally(notes: readonly { resolved?: boolean }[]): NotesTally {
	let resolved = 0;
	for (const note of notes) if (note.resolved === true) resolved += 1;
	return { total: notes.length, open: notes.length - resolved, resolved };
}

/**
 * The row's two counts. A plan with no Steps section has no progress to show, so that chip is
 * blank rather than `0/0` — the rail hides that row for the same reason. Each chip names its own
 * number in its text, because the row is one line of figures and the subject of each is not on the
 * page: `1/3` beside the view chip read as a pager, and a bare `2` could have been anything (#1675).
 * The aria-label keeps the sentence a screen reader hears.
 */
export function paintBandCounts(steps: BandSteps, notes: readonly { resolved?: boolean }[]): void {
	const doc = bandDocument();
	const tally = notesTally(notes);
	const progress = doc.getElementById("band-steps");
	const said = doc.getElementById("band-comments");
	if (progress) progress.textContent = steps.total === 0 ? "" : `${steps.done}/${steps.total} steps`;
	if (progress) progress.setAttribute?.("aria-label", `${steps.done} of ${steps.total} steps done`);
	if (said) said.textContent = `${tally.open} open`;
	if (said) said.setAttribute?.("aria-label", tally.open === 1 ? "1 open note" : `${tally.open} open notes`);
}

/** The row's view chip, in the words the switch itself uses. */
export function paintBandView(label: string | null): void {
	const view = bandDocument().getElementById("band-view");
	if (view && label) view.textContent = label;
}

/** The band's painters and the page's one tally, as source for the client bundle. */
export const WEB_BAND_JS = [notesTally, bandDocument, paintBandCounts, paintBandView].map(pageSource).join("\n\n");
