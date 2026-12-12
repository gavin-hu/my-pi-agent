/**
 * codebase — one checkout, one page, two doors.
 *
 * The tree at `/browse` and the diff at `/review` are one extension: this file is
 * the only entry and the only place the session's enable switch is asked, so one
 * toggle governs both doors. Neither door registers anything long-lived at load —
 * each owns its own `session_start`/`session_shutdown` — and both share one page
 * mounted under `CODEBASE.prefix` on the `serve` extension's one port.
 *
 * Load with:  pi --extension ./extensions/codebase
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { browseDoor, type FileBrowserDeps } from "./doors/browse.ts";
import { reviewDoor, type CodeReviewDeps } from "./doors/review.ts";

export interface CodebaseDeps {
	/** The tree door's seams (tests). */
	browse?: FileBrowserDeps;
	/** The diff door's seams (tests). */
	review?: CodeReviewDeps;
}

export default function codebase(pi: ExtensionAPI, deps: CodebaseDeps = {}): void {
	if (!isExtensionEnabled("codebase")) return;
	// One page for the session: the tree's door makes the holder (the page itself is loaded lazily,
	// so registration pays nothing for it) and the diff's door is handed the same one.
	const pages = browseDoor(pi, deps.browse ?? {});
	reviewDoor(pi, deps.review ?? {}, pages);
}
