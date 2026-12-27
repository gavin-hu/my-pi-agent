/**
 * Turn a `StatusSnapshot` into the two footer lines.
 *
 * Line 1 — the place: who holds this session and where its work is. Left, anchored: any cell another
 * pack contributes ahead of the place, then the cwd, the branch, the worktree and the port. Right,
 * right-aligned: the alert, a contributed decision, the records nothing could price, then the remaining
 * status chips. Line 2 — the session's state and its meters: the mode at column 0, then the context
 * gauge, the window, the spend, the child-run share, the tokens and the cache; and on the right the
 * model and the thinking level.
 *
 * Contributed cells never rewrite this order: they name a line, a zone and an anchor cell id
 * (`before`/`after`), and this module inserts them there. The bars own cells stay in the fixed order
 * below, and a contribution that draws nothing returns a `null` segment rather than moving another.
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
import type { FooterCell } from "@gavin-hu/pi-bytefly/lib/surface/tui/footer-slot.ts";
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
	cwdSegment,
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

/** One base cell before contributed cells are placed among them. */
interface SlotEntry {
	id: string;
	segment: Segment | null;
}

/**
 * Insert the contributed cells for one zone at their anchors, then drop the empty ones.
 *
 * The base entries keep their ids even when they draw nothing this frame, so an anchor such as
 * `after: "alert"` still sits before the following base cell when no alert is up. A contribution's
 * own id joins the anchor list as it lands, so two cells from one pack can chain; cells at one anchor
 * keep their `order` (then collection) order. A missing anchor appends to the zone's end.
 */
function place(
	base: readonly SlotEntry[],
	cells: readonly FooterCell[],
	line: 1 | 2,
	zone: "left" | "right",
): Segment[] {
	const entries = [...base];
	const inserted = new Set<string>();
	const additions = cells
		.filter((cell) => cell.slot.line === line && cell.slot.zone === zone && cell.segment !== null)
		.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
	for (const cell of additions) {
		const segment = cell.segment;
		if (segment === null) continue;
		const before = cell.slot.before;
		const after = cell.slot.after;
		let index = entries.length;
		if (before !== undefined) {
			const at = entries.findIndex((entry) => entry.id === before);
			if (at !== -1) index = at;
		} else if (after !== undefined) {
			const at = entries.findIndex((entry) => entry.id === after);
			if (at !== -1) {
				index = at + 1;
				while (index < entries.length && inserted.has(entries[index]?.id ?? "")) index += 1;
			}
		}
		entries.splice(index, 0, { id: segment.id, segment });
		inserted.add(segment.id);
	}
	return entries.flatMap((entry) => (entry.segment === null ? [] : [entry.segment]));
}

/** Build the place line and the state-and-meters line for a snapshot and its contributed cells. */
export function buildLines(snapshot: StatusSnapshot, theme: Theme, cells: readonly FooterCell[] = []): LineSpec[] {
	const line1: LineSpec = {
		// The place: the contributed cells may open it, then the directory itself, the branch, and
		// the worktree and port behind — the port last, so a page starting or stopping changes the end
		// of the line rather than the `⎇ branch` a reader scans for where the work lands.
		left: place(
			[
				{ id: "cwd", segment: cwdSegment(snapshot, theme) },
				{ id: "branch", segment: branchSegment(snapshot, theme) },
				{ id: "worktree", segment: worktreeSegment(snapshot, theme) },
				{ id: "ports", segment: portsSegment(snapshot, theme) },
			],
			cells,
			1,
			"left",
		),
		// The news: only what asks for a decision, right-aligned. A chip arriving here grows the
		// zone towards the margin, so it never moves the place to its left. The decisions lead:
		// an alert first, then a contributed decision, then the records no rate could price, then the
		// rest of the statuses.
		right: place(
			[
				{ id: "alert", segment: alertSegment(snapshot, theme) },
				{ id: "unpriced", segment: unpricedSegment(snapshot, theme) },
				{ id: "modes", segment: modesSegment(snapshot, theme) },
			],
			cells,
			1,
			"right",
		),
	};

	const line2Left = place(
		[
			// The mode leads the row and the gauge follows at a fixed column: the three mode forms are
			// one width, so a mode change moves nothing here either.
			{ id: "mode", segment: modeSegment(snapshot, theme) },
			{ id: "context", segment: contextSegment(snapshot, theme) },
			{ id: "window", segment: windowSegment(snapshot, theme) },
			{ id: "cost", segment: costSegment(snapshot, theme) },
			{ id: "delegation", segment: delegationSegment(snapshot, theme) },
			{ id: "tokens", segment: tokensSegment(snapshot, theme) },
			{ id: "cache", segment: cacheSegment(snapshot, theme) },
		],
		cells,
		2,
		"left",
	);

	const line2Right = place(
		[
			{ id: "model", segment: modelSegment(snapshot, theme) },
			{ id: "thinking", segment: thinkingSegment(snapshot, theme) },
		],
		cells,
		2,
		"right",
	);

	return [line1, { left: line2Left, right: line2Right }];
}
