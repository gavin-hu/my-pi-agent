/**
 * The input a TUI suite feeds a screen: the ANSI chunks a terminal sends, and the two mouse events
 * the host delivers.
 *
 * One owner rather than a copy per suite, because two suites read the same keys once
 * `interaction.test.ts` splits (#1248) and a body two test files share is what
 * `test/shared-helpers.test.ts` fails. The names are `KEY_*` so a second copy reads as one:
 * `extensions/plan/tui.test.ts` still carries its own four, under that guard's ten-token floor, and
 * that is its own card rather than this one's.
 *
 * Value-only, like every helper here: six constants and two builders, no state.
 */

import type { TuiMouseEvent } from "@earendil-works/pi-tui";

export const KEY_UP = "\x1b[A";
export const KEY_DOWN = "\x1b[B";
export const KEY_PAGE_UP = "\x1b[5~";
export const KEY_PAGE_DOWN = "\x1b[6~";
export const KEY_HOME = "\x1b[H";
export const KEY_END = "\x1b[F";
export const KEY_ESCAPE = "\x1b";
export const KEY_CTRL_C = "\x03";
export const KEY_Q = "q";

/** A complete wheel event, as the host delivers it. */
export function wheelEvent(delta: number): TuiMouseEvent {
	return {
		type: "wheel",
		button: "none",
		x: 0,
		y: 0,
		screenX: 0,
		screenY: 0,
		width: 80,
		height: 24,
		shift: false,
		alt: false,
		ctrl: false,
		wheelDelta: delta,
	};
}

/** A complete non-wheel event, to prove the wheel helpers ignore it. */
export function clickEvent(): TuiMouseEvent {
	return { ...wheelEvent(0), type: "click", button: "left" };
}
