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

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/text.ts";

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

/**
 * The row's two counts. A plan with no Steps section has no progress to show, so that chip is
 * blank rather than `0/0` — the rail hides that row for the same reason. Each chip names its own
 * number, because the row is one line of figures and the subject of each is not on the page.
 */
export function paintBandCounts(steps: BandSteps, notes: readonly { resolved?: boolean }[]): void {
	const doc = bandDocument();
	const open = notes.filter((note) => note.resolved !== true).length;
	const progress = doc.getElementById("band-steps");
	const said = doc.getElementById("band-comments");
	if (progress) progress.textContent = steps.total === 0 ? "" : `${steps.done}/${steps.total}`;
	if (progress) progress.setAttribute?.("aria-label", `${steps.done} of ${steps.total} steps done`);
	if (said) said.textContent = String(open);
	if (said) said.setAttribute?.("aria-label", open === 1 ? "1 open note" : `${open} open notes`);
}

/** The row's view chip, in the words the switch itself uses. */
export function paintBandView(label: string | null): void {
	const view = bandDocument().getElementById("band-view");
	if (view && label) view.textContent = label;
}

/** The band's painters, as source for the client bundle. */
export const WEB_BAND_JS = [bandDocument, paintBandCounts, paintBandView].map(pageSource).join("\n\n");
