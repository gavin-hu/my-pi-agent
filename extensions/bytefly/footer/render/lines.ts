/**
 * Turn a `StatusSnapshot` into the two footer lines.
 *
 * Line 1 — the place: who holds this session and where its work is. Left, anchored: the teammate's mark
 * and name, then `~/repo · ⎇ branch · ⑂ worktree · ◉ port`. Right, right-aligned: the alert, the mail
 * waiting on an answer and the records nothing could price — the three facts a reader has to act on —
 * then the remaining status chips.
 * Line 2 — the session's state and its meters: the mode at column 0, then the context gauge, the
 * window, the spend, the child-run share, the tokens and the cache; and on the right the model and the
 * thinking level.
 *
 * The split is one job per row and one claim per zone. Row 1 answers *who and where*, and opens with
 * the two cells a reader looks for first; its right zone grows leftwards from the margin and never
 * moves the place. Row 2 answers *how the session is running*: the mode leads it, and because all
 * three mode forms are six columns wide the gauge starts at the same column on every frame — which is
 * also the reason a mode may lead a row at all. The gauge used to hold column 0 of that row and now
 * holds column 9 of it, and the cost is worth stating: the mode's nine columns left a row with spare
 * for the tight one, so the cache rate is the first cell row 2 gives up.
 *
 * A bar grows a row here and nowhere else: {@link FOOTER_ROWS} is the count every screen above it
 * leaves to it.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import {
	alertSegment,
	branchSegment,
	cacheSegment,
	contextSegment,
	costSegment,
	mailSegment,
	delegationSegment,
	modelSegment,
	modeSegment,
	modesSegment,
	portsSegment,
	cwdSegment,
	teammateSegment,
	thinkingSegment,
	tokensSegment,
	unpricedSegment,
	windowSegment,
	worktreeSegment,
} from "./segments.ts";
import type { LineSpec, Segment, StatusSnapshot } from "../types.ts";

/**
 * The rows this bar draws, and so the rows a docked screen above it must leave to it.
 *
 * Pi mounts a `ctx.ui.custom` screen in the dock's interactive slot and draws this bar
 * under it, so the slot is the terminal less these rows. A screen that budgets the whole
 * terminal hands the layout that many lines too many, and the rows it loses are its own
 * bottom: the hint row and the closing rule.
 */
export const FOOTER_ROWS = 2;
function defined(segments: Array<Segment | null>): Segment[] {
	return segments.filter((segment): segment is Segment => segment !== null);
}

/** Build the place line and the state-and-meters line for a snapshot. */
export function buildLines(snapshot: StatusSnapshot, theme: Theme): LineSpec[] {
	const line1: LineSpec = {
		// The place: who holds this session and where its work is. The teammate leads because it is how a
		// peer addresses this session; the cwd follows as the directory itself, then the branch, and the
		// worktree and port ride behind — the port last, so a page starting or stopping changes the end of
		// the line rather than the `⎇ branch` a reader scans for where the work lands.
		left: defined([
			teammateSegment(snapshot, theme),
			cwdSegment(snapshot, theme),
			branchSegment(snapshot, theme),
			worktreeSegment(snapshot, theme),
			portsSegment(snapshot, theme),
		]),
		// The news: only what asks for a decision, right-aligned. A chip arriving here grows the
		// zone towards the margin, so it never moves the place to its left. The decisions lead:
		// an alert first, then the records no rate could price, then the rest of the statuses.
		right: defined([
			alertSegment(snapshot, theme),
			mailSegment(snapshot, theme),
			unpricedSegment(snapshot, theme),
			modesSegment(snapshot, theme),
		]),
	};

	const line2Left = defined([
		// The mode leads the row and the gauge follows at a fixed column: the three mode forms are one
		// width, so a mode change moves nothing here either.
		modeSegment(snapshot, theme),
		contextSegment(snapshot, theme),
		windowSegment(snapshot, theme),
		costSegment(snapshot, theme),
		delegationSegment(snapshot, theme),
		tokensSegment(snapshot, theme),
		cacheSegment(snapshot, theme),
	]);

	const line2Right = defined([modelSegment(snapshot, theme), thinkingSegment(snapshot, theme)]);

	return [line1, { left: line2Left, right: line2Right }];
}
