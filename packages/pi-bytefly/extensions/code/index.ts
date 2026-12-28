/**
 * The `code` extension entrypoint.
 *
 * Registers the deferred read-only `code` tool, activates deferred tool discovery at
 * session start, and keeps the index manager in step with the session: successful
 * tree/process tool results mark their root dirty, a worktree change marks the new root
 * dirty, and session boundaries reset decisions and sync timers. The factory only
 * registers; the manager's closure is created in `registerCodeTool`.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isExtensionEnabled, resolveEffectiveCwd } from "@gavin-hu/pi-bytefly/lib/host/env.ts";
import { WORKTREE_CHANGED_CHANNEL, type WorktreeChangedEvent } from "@gavin-hu/pi-bytefly/lib/host/events.ts";
import { effectOf } from "@gavin-hu/pi-bytefly/lib/host/policy.ts";
import { ensureDeferredToolSearch } from "@gavin-hu/pi-bytefly/lib/host/tool-search.ts";
import { registerCodeTool } from "./tool.ts";
import { queryRootOf } from "./workspace.ts";

export default function code(pi: ExtensionAPI): void {
	if (!isExtensionEnabled("code")) return;
	const manager = registerCodeTool(pi);
	pi.on("session_start", () => {
		manager.reset();
		ensureDeferredToolSearch(pi);
	});
	pi.on("session_shutdown", () => {
		manager.reset();
	});
	pi.on("tool_result", (event, ctx) => {
		if (event.isError) return undefined;
		const effect = effectOf(event.toolName, (event as { input?: unknown }).input);
		if (effect !== "tree" && effect !== "process") return undefined;
		const cwd = typeof ctx?.cwd === "string" ? ctx.cwd : process.cwd();
		manager.markDirty(queryRootOf(cwd));
		return undefined;
	});
	pi.events.on(WORKTREE_CHANGED_CHANNEL, (event: unknown) => {
		const changed = event as WorktreeChangedEvent | undefined;
		const root = changed?.path ?? queryRootOf(resolveEffectiveCwd(process.cwd()));
		manager.markDirty(root);
	});
}
