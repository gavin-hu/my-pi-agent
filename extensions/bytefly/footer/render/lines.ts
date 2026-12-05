/**
 * Turn a `StatusSnapshot` into the two footer lines.
 *
 * Line 1 — state: left `pwd` and the session name, right the alert, the remaining
 * status chips, then `⎇ branch · ⑂ worktree · ◉ 4780`. Line 2 — meters: left the
 * mode, the context gauge, and the usage; right the model and thinking level.
 *
 * The split is one job per row. The state chips change while a session runs, so
 * they ride the line with slack; the meters are the dense row, and a fact that
 * moves onto the top row is one the bottom row stops dropping to fit. The mode
 * leads the meters because it qualifies every number after it.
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
	pwdSegment,
	teammateSegment,
	thinkingSegment,
	tokensSegment,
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

/**
 * The rows a docked screen above this bar may fill: the terminal, less the bar.
 *
 * The panel is bytefly's own screen, so it is the one board that can do this subtraction here — the
 * bar and the screen are the same package's, and the number is this file's. Every other board budgets
 * the terminal, and which rows are the dock's is #1384's question.
 */
export function slotRows(terminalRows: number | undefined): number | undefined {
	if (terminalRows === undefined || !Number.isFinite(terminalRows)) return undefined;
	return Math.max(1, terminalRows - FOOTER_ROWS);
}

function defined(segments: Array<Segment | null>): Segment[] {
	return segments.filter((segment): segment is Segment => segment !== null);
}

/** Build the state and meter lines for a snapshot. */
export function buildLines(snapshot: StatusSnapshot, theme: Theme, home: string | undefined): LineSpec[] {
	const line1: LineSpec = {
		left: defined([pwdSegment(snapshot, theme, home), teammateSegment(snapshot, theme)]),
		// The state chips lead the right zone: it is right-aligned, so a chip that
		// appears at its start leaves the location chips where they were, the same
		// stability the gauge gets by sitting at column 0.
		right: defined([
			alertSegment(snapshot, theme),
			modesSegment(snapshot, theme),
			branchSegment(snapshot, theme),
			worktreeSegment(snapshot, theme),
			// Last, so the page port rides behind the location chips. A page starting or
			// stopping then changes the end of the line, and `⎇ branch · ⑂ worktree` stays the
			// adjacent pair a reader scans for where the work lands.
			portsSegment(snapshot, theme),
		]),
	};

	const line2Left = defined([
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
