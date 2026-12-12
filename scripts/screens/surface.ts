/**
 * How tall a frame is, measured rather than counted (dev tooling).
 *
 * A poster used to pin its own height and justify it in a prose comment — "the frame is its
 * header, summary, five prompts, the detail line and the hint: 13 rows" — which is a number
 * that goes wrong the first time a component draws one more line, leaving a picture with
 * empty cells under its closing rule and nothing that says so.
 *
 * So a shot declares its columns, and the height is what the renderer answers. The registered
 * pin stays available as the window a capture opens at, which is also the height a component
 * with a scrolling viewport is drawn for; a frame shorter than its pin is a poster with spare
 * rows at the bottom, and that is a fact the report prints rather than a comment defends.
 */

import { frameLines } from "./frames.ts";
import type { Screen } from "./index.ts";

/**
 * The viewport a frame without a pin is measured at.
 *
 * Generous enough that a list of a dozen rows is not clipped, small enough that a component
 * which fills whatever it is given lands on a window a reader would open.
 */
export const PROVISIONAL_ROWS = 30;

/** How tall `screen` is at `width`, drawn for `rows` columns of viewport. */
export function measureRows(screen: Screen, width: number, rows: number = PROVISIONAL_ROWS): number {
	return frameLines(screen, width, rows).length;
}

/**
 * The geometry a capture gives `screen`: its columns, and the rows it fills.
 *
 * A session frame fills the window it is handed, so its pin is its height. A surface is
 * measured: its pin, when it has one, is the viewport it is drawn for, and the frame's own
 * last line is where the window ends.
 */
export function shotSize(screen: Screen): { width: number; rows: number } {
	const width = screen.size?.width ?? 100;
	return { width, rows: screen.size?.rows ?? measureRows(screen, width) };
}
