/**
 * What approving a plan will do, in the words both surfaces draw.
 *
 * The terminal's inline `y/N` and the page's dialog are the same decision, so they are the same
 * sentence: a reader must not be told a different price for pressing `a` depending on which screen
 * they are on. Each surface frames it in its own idiom — a footer question, a modal — and this is the
 * one part they share.
 *
 * A clause the approval will not carry out is left out rather than promised: a plan whose steps are
 * already in the list drops the seeding clause, and a review with no notes says nothing about them.
 */

import type { ApprovalEffects } from "../types.ts";

/** The consequences of approving, one clause each, joined: `plan mode off · 4 steps to todo · goal set`. */
export function approvalFacts(approval: ApprovalEffects, notes = 0): string {
	const parts = ["plan mode off"];
	if (approval.steps > 0) parts.push(`${approval.steps} step${approval.steps === 1 ? "" : "s"} to todo`);
	if (approval.judged > 0) parts.push(`${approval.judged} judged check${approval.judged === 1 ? "" : "s"}`);
	if (approval.setsGoal) parts.push("goal set");
	if (notes > 0) parts.push(`${notes} note${notes === 1 ? "" : "s"} carried`);
	return parts.join(" \u00b7 ");
}
