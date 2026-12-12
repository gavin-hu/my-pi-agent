/**
 * Width-aware rendering for one footer line.
 *
 * A line has a left and a right zone. On a wide terminal the right zone is right-aligned; when space
 * runs out it folds next to the left zone, and then the row spends its reductions from the highest rung
 * down ({@link LADDER}): a cell steps to its next form, and only a cell with no steps left may leave. A
 * step marked `together` is taken with every other such step, so a fact the row states more than once
 * (`✗ 1` beside `✉ 1`) changes shape once rather than a column apart. Terminal-width measurement uses
 * `visibleWidth`, so ANSI styling and wide characters count correctly.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { CONFIG } from "../config.ts";
import type { LineSpec, Segment } from "../types.ts";

type Zone = "left" | "right";

interface State {
	segment: Segment;
	zone: Zone;
	/** `0` is the widest form; `shifts[step - 1]` is the one the row has adopted. */
	step: number;
	dropped: boolean;
	/** Rendered before the segment; shrinks to a single space as a last resort. */
	separator: string;
	/** True once the separator has been collapsed to a single space. */
	separatorCompact: boolean;
	order: number;
}

function makeStates(spec: LineSpec): State[] {
	const states: State[] = [];
	let order = 0;
	const push = (segment: Segment, zone: Zone): void => {
		states.push({
			segment,
			zone,
			step: 0,
			dropped: false,
			separator: segment.separator,
			separatorCompact: false,
			order: order++,
		});
	};
	for (const segment of spec.left) push(segment, "left");
	for (const segment of spec.right) push(segment, "right");
	return states;
}

/** The text a cell shows at the step the row has taken it to. */
function textOf(state: State): string {
	return state.step === 0 ? state.segment.text : (state.segment.shifts[state.step - 1]?.text ?? state.segment.text);
}

function composeZone(states: State[], zone: Zone): string {
	let out = "";
	let first = true;
	for (const state of states) {
		if (state.zone !== zone || state.dropped) continue;
		const text = textOf(state);
		if (!text) continue;
		out += (first ? "" : state.separator) + text;
		first = false;
	}
	return out;
}

function assemble(states: State[], width: number): string {
	const left = composeZone(states, "left");
	const right = composeZone(states, "right");
	if (!right) return left;
	if (!left) return " ".repeat(Math.max(0, width - visibleWidth(right))) + right;

	const leftWidth = visibleWidth(left);
	const rightWidth = visibleWidth(right);
	if (leftWidth + CONFIG.minGap + rightWidth <= width) {
		return left + " ".repeat(width - leftWidth - rightWidth) + right;
	}
	return `${left}${" ".repeat(CONFIG.minGap)}${right}`;
}

/** One reduction a cell can make right now: its next step, or its drop once the steps are spent. */
interface Reduction {
	state: State;
	rung: number;
	drop: boolean;
	/** The step is taken with every other `together` step, not on its own. See `Shift.together`. */
	together: boolean;
}

function reductionOf(state: State): Reduction | null {
	if (state.dropped) return null;
	const next = state.segment.shifts[state.step];
	if (next !== undefined) return { state, rung: next.rung, drop: false, together: next.together === true };
	return state.segment.drop === null ? null : { state, rung: state.segment.drop, drop: true, together: false };
}

/**
 * Take the highest-ranked reduction the row can still make, and the steps that go with it.
 *
 * The rung is the whole priority ({@link LADDER}); a tie goes to the later cell in the row, and a cell
 * always spends its steps before it may leave, because `reductionOf` offers its drop only once they are
 * gone. A cell that is at its last form with `drop: null` offers nothing and is never touched.
 *
 * A chosen step that carries `together` takes every other `together` step in the same pass. Those steps
 * are a fact about the line rather than about a column — the count badges, whose shape must agree
 * wherever they were placed — so taking one alone would draw the very line the rung was added to stop.
 */
function reduceOnce(states: State[]): boolean {
	let best: Reduction | null = null;
	for (const state of states) {
		const candidate = reductionOf(state);
		if (candidate === null) continue;
		if (
			best === null ||
			candidate.rung > best.rung ||
			(candidate.rung === best.rung && candidate.state.order > best.state.order)
		) {
			best = candidate;
		}
	}

	if (best === null) return false;
	if (best.together) {
		for (const state of states) {
			const candidate = reductionOf(state);
			if (candidate?.together) state.step += 1;
		}
		return true;
	}
	if (best.drop) best.state.dropped = true;
	else best.state.step += 1;
	return true;
}

/** The rung a cell is standing on: the reduction it would take next, or `0` when it has none left. */
function rungOf(state: State): number {
	return reductionOf(state)?.rung ?? 0;
}

/** Collapse the padded separator of the cell nearest the top of the ladder to a single space, as a last
 *  resort. A single space is kept so adjacent segments never collide; the first visible segment in each
 *  zone has no separator to collapse. */
function collapseSeparator(states: State[]): boolean {
	const firstLeft = states.find((state) => state.zone === "left" && !state.dropped);
	const firstRight = states.find((state) => state.zone === "right" && !state.dropped);
	let best: State | null = null;
	for (const state of states) {
		if (state.dropped || !state.separator || state.separatorCompact) continue;
		if (state === firstLeft || state === firstRight) continue;
		if (!best || rungOf(state) > rungOf(best) || (rungOf(state) === rungOf(best) && state.order > best.order)) {
			best = state;
		}
	}
	if (!best) return false;
	best.separator = " ";
	best.separatorCompact = true;
	return true;
}

/** Render one line to a single string no wider than `width`. */
export function renderLine(spec: LineSpec, width: number, theme: Theme): string {
	const target = Math.max(1, width);
	const states = makeStates(spec);

	// Each pass keeps the line it measured, so a decision never costs a second assembly and
	// a line that already fits never reaches `truncateToWidth` — which walks the string
	// character by character (14 µs on a footer line, against 0.2 µs for the width scan) and
	// is the whole reason this function was measurable per frame.
	let line = assemble(states, target);
	let measured = visibleWidth(line);
	let guard = 0;
	while (measured > target && guard++ < states.length * 8 + 16) {
		if (!reduceOnce(states)) break;
		line = assemble(states, target);
		measured = visibleWidth(line);
	}
	// Only once every segment is at its floor do we shrink separators, so the
	// truncation ellipsis never replaces a separator's content and adjacent
	// segments always keep at least one column of padding between them.
	while (measured > target) {
		if (!collapseSeparator(states)) break;
		line = assemble(states, target);
		measured = visibleWidth(line);
	}

	return measured > target ? truncateToWidth(line, target, paint(theme, "faint", "…")) : line;
}
