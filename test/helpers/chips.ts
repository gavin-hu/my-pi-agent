/**
 * The chip record, given back after a suite that painted one.
 *
 * `setChip` records a live key on `globalThis` so the dock can price the row Pi draws for it — one
 * copy per process, not per extension's module cache (`lib/surface/tui/glyphs.ts`). A suite that
 * drives a real writer paints a chip through its fake context, and a fake UI never clears itself,
 * so the record would outlive the test and make the next suite's price one row short. This is the
 * reset for that: every key the pack publishes, cleared through the same function a writer uses.
 *
 * A case that raises a chip should clear its own in `finally`; this is for the suites whose harness
 * paints one as a side effect and has no clear of its own to call.
 */

import { setChip, STATUS_KEYS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";

/** A target that draws nothing: the record is the only thing this call is about. */
const QUIET = { setStatus: (): void => undefined };

/** Clear every chip key this pack publishes, so a suite starts from no chip up. */
export function clearChips(): void {
	for (const key of Object.values(STATUS_KEYS)) setChip(QUIET, key, undefined);
}
