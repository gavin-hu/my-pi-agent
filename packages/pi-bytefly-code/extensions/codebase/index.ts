/**
 * codebase — one checkout, one page, two doors.
 *
 * The tree at `/code` and the diff at `/code/review` are one page served by one
 * extension: this file is the only entry and the only place the session's enable
 * switch is asked, so one toggle governs both doors. Neither door registers
 * anything long-lived at load — each owns its own
 * `session_start`/`session_shutdown` — and both share the page mounted under
 * `CODEBASE.prefix` on the `serve` extension's one port.
 *
 * Load with:  pi --extension ./extensions/codebase
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/environment.ts";
import type { RepoHint } from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import { registerPolicyContribution } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { ensureDeferredToolSearch } from "@gavin-hu/pi-bytefly/lib/host/tool-search.ts";
import { CODEBASE_POLICY } from "./contribution.ts";
import { browseDoor, type FileBrowserDeps } from "./doors/browse.ts";
import { reviewDoor, type CodeReviewDeps } from "./doors/review.ts";

export interface CodebaseDeps {
	/** Test seam: what the caller already knows about repository presence, for both doors. */
	repo?: RepoHint;
	/** The tree door's seams (tests). */
	browse?: FileBrowserDeps;
	/** The diff door's seams (tests). */
	review?: CodeReviewDeps;
}

export default function codebase(pi: ExtensionAPI, deps: CodebaseDeps = {}): void {
	if (!isExtensionEnabled("codebase")) return;
	// The pack's policy rows, plan rule and route exemption answer the base policy bus.
	registerPolicyContribution(pi, CODEBASE_POLICY);
	// One page for the session: the tree's door makes the holder (the page itself is loaded lazily,
	// so registration pays nothing for it) and the diff's door is handed the same one.
	const repo = deps.repo === undefined ? {} : { repo: deps.repo };
	const pages = browseDoor(pi, { ...(deps.browse ?? {}), ...repo });
	reviewDoor(pi, { ...(deps.review ?? {}), ...repo }, pages);
	pi.on("session_start", () => ensureDeferredToolSearch(pi));
}
