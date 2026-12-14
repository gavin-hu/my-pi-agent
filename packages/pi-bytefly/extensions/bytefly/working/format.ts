/**
 * Pure text for the live working line.
 *
 * One word and one clock: `working · 42s`. The tool count the line used to carry was a number a
 * reader cannot act on — the transcript already draws each call as its own block — and the columns
 * it spent are the ones a border status needs at the other end of the same row (#1769). Whole
 * seconds, because the tick advances once a second; negative and non-finite input reads as `0s`.
 */

import { SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { WORKING_CONFIG } from "./config.ts";

/** Compact elapsed time in whole seconds: `0s`, `42s`, `1m05s`, `1h02m`. */
export function formatElapsed(ms: number): string {
	const total = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
	const seconds = total % 60;
	const minutes = Math.floor(total / 60) % 60;
	const hours = Math.floor(total / 3600);
	if (hours > 0) return `${hours}h${String(minutes).padStart(2, "0")}m`;
	if (minutes > 0) return `${minutes}m${String(seconds).padStart(2, "0")}s`;
	return `${seconds}s`;
}

/** The working line's message: `working · 4s`. */
export function workingLine(ms: number): string {
	return [WORKING_CONFIG.working, formatElapsed(ms)].join(SEPARATORS.item);
}
