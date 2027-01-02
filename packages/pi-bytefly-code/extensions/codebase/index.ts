/**
 * codebase — one checkout, two page lifetimes, two doors.
 *
 * The tree at `/code` is a workspace page on the repository's shared server, while the
 * review at `/code/review` is a session page on the session's own server. This file is the only
 * entry and the only place the session's enable switch is asked, so one toggle governs both
 * doors. Neither door registers anything long-lived at load — each owns its own
 * `session_start`/`session_shutdown` and its own mount under `CODEBASE.prefix`.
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
	// The tree is a workspace page; the review is its own session page, so the two doors never
	// share a holder, a lifetime or a mutable review seam.
	const repo = deps.repo === undefined ? {} : { repo: deps.repo };
	browseDoor(pi, { ...(deps.browse ?? {}), ...repo });
	reviewDoor(pi, { ...(deps.review ?? {}), ...repo });
	pi.on("session_start", () => ensureDeferredToolSearch(pi));
}
