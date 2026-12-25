/**
 * The `git` extension entrypoint.
 *
 * One repository, three surfaces: the sixteen-verb tool, the checkout area (the `worktree` tool, its
 * root-tool overrides and `/worktree`) and the undo area (`/rewind` and its snapshots). The factory
 * registers and nothing more — each area starts its own long-lived work in `session_start` and releases
 * it in `session_shutdown`, and none of them runs anything at import time.
 *
 * The entry is switched off by its own name; an area is additionally switched off by the name it
 * answered to before the merge (`worktree`, `rewind`), which is the switch a person already has.
 */

import { fileURLToPath } from "node:url";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { realPathOfNearest } from "@gavin-hu/pi-bytefly/lib/host/real-path.ts";
import { ensureDeferredToolSearch } from "@gavin-hu/pi-bytefly/lib/host/tool-search.ts";
import { registerRewind } from "./rewind/index.ts";
import { registerGitTool } from "./tool.ts";
import { registerWorktree } from "./worktree/index.ts";

export default function git(pi: ExtensionAPI): void {
	if (!isExtensionEnabled("git")) return;
	registerGitTool(pi);
	// The entry that loads the checkout area is this file, so it is the path the area reports when a
	// host override leaves it inactive.
	registerWorktree(pi, { entryPath: realPathOfNearest(fileURLToPath(import.meta.url)) });
	registerRewind(pi);
	pi.on("session_start", () => ensureDeferredToolSearch(pi));
}
