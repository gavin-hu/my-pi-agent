/**
 * The arrival a walk or a jump owes the reader: the block it named takes the keyboard, and a walk
 * says which place in the document that is.
 *
 * Written as ordinary TypeScript and exported as source — `WEB_JUMP_JS` — because the review
 * client is a template literal no compiler sees. The rule reads the document rather than the
 * outline's list: what a link names is a block id, and the block is what a screen reader needs to
 * land on.
 *
 * `tabindex="-1"` is the whole trick: a block is not focusable, and the attribute makes it a
 * focus target without making it a tab stop, so the sequential point the reader had on the link is
 * unchanged. `preventScroll` keeps the focus from moving the pane the link just scrolled — the
 * scroll pass reads that pane's position, and a second scroll would hand it the wrong section.
 */

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { ClientNode } from "@gavin-hu/pi-bytefly/lib/surface/page/client/dom.ts";

/** Make a block a focus target and put the keyboard on it, without scrolling the pane it sits in. */
export function focusBlock(block: ClientNode | null): void {
	if (!block) return;
	if (block.getAttribute("tabindex") === null) block.setAttribute("tabindex", "-1");
	block.focus({ preventScroll: true });
}

/** The block a jump names, focused without scrolling the pane it was scrolled into. */
export function focusSection(planEl: ClientNode | null, id: string): void {
	if (!planEl || !id) return;
	focusBlock(planEl.querySelector("#" + id));
}

/**
 * One step of a walk: the block takes the keyboard, and the quiet region says where the reader is.
 *
 * A step used to be a wash and a scroll and nothing else, so a reader pressing `j` was told nothing
 * happened — the tab stop stayed on the rail or in the chrome and no live region moved (#1723). The
 * block's own words arrive with the focus; this adds the one fact a focus cannot carry, the place:
 * which step of how many. The text goes to `#review-announce`, never to the header's painted line,
 * because a status region in the header would speak over every frame the stream paints.
 */
export function placeReader(block: ClientNode | null, index: number, total: number): void {
	if (!block) return;
	focusBlock(block);
	// A page that has no quiet region — a node suite driving the rule — has nothing to say into,
	// rather than a fault.
	const doc = (globalThis as unknown as { document?: { getElementById(id: string): ClientNode | null } }).document;
	const live = doc === undefined ? null : doc.getElementById("review-announce");
	if (!live) return;
	live.textContent = "Block " + (index + 1) + " of " + total;
}

/** The rules and nothing else, for the client bundle: a spliced body may name only what is spliced. */
export const WEB_JUMP_JS = [focusBlock, focusSection, placeReader].map(pageSource).join("\n\n");
