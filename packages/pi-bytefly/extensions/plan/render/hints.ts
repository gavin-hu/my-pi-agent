/**
 * The plan screen's footer tiers: what a review offers, and what a store read offers instead.
 *
 * The two surfaces are one screen, so their keys are one table with one difference — a read has no
 * `a`, `r` or `x`. A signature outside plan mode would owe the effects an approval carries (the mode
 * off, the steps into the todo list, the goal), and a key that is drawn but signs nothing is worse than a
 * key that is absent. Keeping the tiers here rather than in the screen is what makes the mode a
 * parameter instead of a second copy of the footer.
 *
 * `screenHint` drops the tail, so each tier is ranked: the ways out lead, whatever the width.
 *
 * Value-only: the rows a footer draws, and no screen.
 */

import type { ScreenHint } from "@gavin-hu/pi-bytefly/lib/surface/tui/frame.ts";

/** What a plan screen is for: the review that can sign, or the read that cannot. */
export type PlanViewMode = "review" | "view";

/**
 * The review's first tier: the three ways it ends, plus the send that appears once there is something
 * to send. At 60 columns a reader still sees how to approve and how to leave the mode.
 */
const REVIEW_ENDING: ScreenHint[] = [
	"Esc keep plan",
	{ text: "a approve", color: "ok" },
	{ text: "x exit plan", color: "warn" },
];

/**
 * The read's first tier: the two ways out, and no key that signs. `Esc` returns to the list a read
 * was opened from — the store on the lane and row it was left on — and `w` is the page.
 */ const VIEW_ENDING: ScreenHint[] = ["Esc back", { text: "w browser", color: "accent" }];

/**
 * Second tier: what opens another surface, kept while the ends and the jump fit.
 *
 * No browser key: a review's surface is chosen before this screen opens, so the page is not one of
 * the review's keys (#1724). The read keeps its own, in `VIEW_ENDING`.
 */
const ACTION_HINTS: ScreenHint[] = [
	{ text: "r refine", color: "accent" },
	{ text: "c note", color: "accent" },
];

/** Section-jump hint, shown when the plan has more than one heading section. */
export const SECTION_HINTS: ScreenHint[] = ["n/p section"];

/** Last tier: while the plan overflows, before the keys a reader tries anyway. */
export const SCROLL_HINTS: ScreenHint[] = ["j/k scroll", "space page", "g/G ends"];

/**
 * The tier a screen leads with: the ways it ends, in the order a reader's safety wants them.
 *
 * `s send` joins the endings only when drafts exist: sending is the fourth way a review ends a round,
 * and a key drawn over nothing to send would be a key that answers nothing.
 */
export function endingHints(mode: PlanViewMode, drafts = 0): readonly ScreenHint[] {
	if (mode === "view") return VIEW_ENDING;
	if (drafts < 1) return REVIEW_ENDING;
	return [
		REVIEW_ENDING[0] ?? "Esc keep plan",
		REVIEW_ENDING[1] ?? { text: "a approve", color: "ok" },
		{ text: `s send ${drafts}`, color: "accent" },
		REVIEW_ENDING[2] ?? { text: "x exit plan", color: "warn" },
	];
}

/**
 * The tier between the ends and the jump.
 *
 * A read opens nothing but the page, so it has no other action to offer: `w` already leads, where a
 * review keeps a key that signs in the first tier and ranks the note and the refine after it.
 */
export function actionHints(mode: PlanViewMode): readonly ScreenHint[] {
	return mode === "view" ? [] : ACTION_HINTS;
}
