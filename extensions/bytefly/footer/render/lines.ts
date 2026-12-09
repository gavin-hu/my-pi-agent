/**
 * Turn a `StatusSnapshot` into the two footer lines.
 *
 * Line 1 — the place and the news. Left, anchored: what this session is and where its work
 * lands — the mode, the teammate, `⎇ branch · ⑂ worktree · ◉ port`. Right, right-aligned: the
 * alert and the records nothing could price — the two facts a reader has to act on — then the
 * remaining status chips. Line 2 — meters: the context gauge, the window, the
 * spend, the child-run share, the tokens, the cache; and on the right the model and
 * thinking level.
 *
 * The split is one job per row and one claim per zone. A place does not move because a chip
 * arrived, so the left zone is anchored and the right zone grows leftwards from the margin;
 * and the mode leads row 1 because it is the one always-present fact, which leaves the gauge at
 * column 0 of row 2 — a mode change used to shift every meter on the row by its own width.
 *
 * A bar grows a row here and nowhere else: {@link FOOTER_ROWS} is the count every
 * screen above it leaves to it.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import {
	alertSegment,
	branchSegment,
	cacheSegment,
	contextSegment,
	costSegment,
	delegationSegment,
	modelSegment,
	modeSegment,
	modesSegment,
	portsSegment,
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

/** Build the place/news line and the meter line for a snapshot. */
export function buildLines(snapshot: StatusSnapshot, theme: Theme): LineSpec[] {
	const line1: LineSpec = {
		// The place: who holds this session and where its work lands. The mode leads because the
		// three mode forms are all six columns wide, so the edge is fixed and not merely left — a
		// mode change moves nothing to its right. The port rides last, behind the location chips,
		// so a page starting or stopping changes the end of the line rather than the
		// `⎇ branch · ⑂ worktree` pair a reader scans for where the work lands.
		left: defined([
			modeSegment(snapshot, theme),
			teammateSegment(snapshot, theme),
			branchSegment(snapshot, theme),
			worktreeSegment(snapshot, theme),
			portsSegment(snapshot, theme),
		]),
		// The news: only what asks for a decision, right-aligned. A chip arriving here grows the
		// zone towards the margin, so it never moves the place to its left. The decisions lead:
		// an alert first, then the records no rate could price, then the rest of the statuses.
		right: defined([alertSegment(snapshot, theme), unpricedSegment(snapshot, theme), modesSegment(snapshot, theme)]),
	};

	const line2Left = defined([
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
