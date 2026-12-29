/**
 * The `git` extension entrypoint.
 *
 * One repository, three surfaces: the eighteen-verb tool, the checkout area (the `worktree` tool, its
 * root-tool overrides and `/worktree`) and the undo area (`/rewind` and its snapshots). The factory
 * registers and nothing more — each area starts its own long-lived work in `session_start` and releases
 * it in `session_shutdown`, and none of them runs anything at import time.
 *
 * The entry is switched off by its own name; an area is additionally switched off by the name it
 * answered to before the merge (`worktree`, `rewind`), which is the switch a person already has.
 */

import { fileURLToPath } from "node:url";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { effectiveCwdOf } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import { isExtensionEnabled } from "@gavin-hu/pi-bytefly/lib/host/environment.ts";
import { ensureBaselineCommit, initializeRepository } from "@gavin-hu/pi-bytefly/lib/host/git/activate.ts";
import { gitOnPath, insideRepository } from "@gavin-hu/pi-bytefly/lib/host/git/probe.ts";
import { repoStateFor } from "@gavin-hu/pi-bytefly/lib/host/git/read.ts";
import { createExecRunner } from "@gavin-hu/pi-bytefly/lib/host/git/runner.ts";
import { EDIT_TOOL, WRITE_TOOL } from "@gavin-hu/pi-bytefly/lib/host/tool-names.ts";
import { realPathOfNearest } from "@gavin-hu/pi-bytefly/lib/host/real-path.ts";
import { registerRewind } from "./rewind/index.ts";
import { registerGitTool } from "./tool.ts";
import { registerWorktree } from "./worktree/index.ts";

/** Host seams for tests: whether git can run, instead of reading process PATH. */
export interface ProjectActivationDeps {
	readonly gitAvailable?: () => boolean;
}

/**
 * Offer repository activation at the first write in a non-repo directory, or a baseline commit in
 * an unborn repository. The hook asks once per directory per session and allows the write to
 * continue after the confirmed action. A missing git on PATH is named once instead of offering a
 * confirm that cannot run.
 */
export function registerProjectActivation(pi: ExtensionAPI, deps: ProjectActivationDeps = {}): void {
	let offeredFor: string | undefined;
	pi.on("session_start", () => {
		offeredFor = undefined;
	});
	pi.on("tool_call", async (event, ctx) => {
		if (event.toolName !== WRITE_TOOL && event.toolName !== EDIT_TOOL) return undefined;
		if (!ctx.hasUI) return undefined;
		const root = effectiveCwdOf(ctx);
		if (offeredFor === root) return undefined;
		offeredFor = root;
		if (!insideRepository(root)) {
			if (!(deps.gitAvailable ?? gitOnPath)()) {
				ctx.ui.notify(
					"Git is not installed or not on PATH — install git, then restart Pi to enable repository setup.",
					"warning",
				);
				return undefined;
			}
			const ok = await ctx.ui.confirm(
				"Initialize a git repository?",
				"This folder isn't under version control yet. Initialize git on main so rewind and worktrees can protect your work?",
			);
			if (!ok) return undefined;
			const answer = await initializeRepository(createExecRunner(pi), root);
			if (!answer.ok) ctx.ui.notify(`Could not initialize git: ${answer.error}`, "warning");
			else ctx.ui.notify("Initialized git on main with a baseline commit", "info");
			return undefined;
		}
		const state = await repoStateFor(pi, root, { gitAvailable: deps.gitAvailable ?? gitOnPath });
		if (state.kind !== "unborn") return undefined;
		const ok = await ctx.ui.confirm(
			"Create a baseline commit?",
			"This repository has no commits yet. Create an empty baseline commit so rewind and worktrees can protect your work?",
		);
		if (!ok) return undefined;
		const answer = await ensureBaselineCommit(createExecRunner(pi), state.root ?? root);
		if (!answer.ok) ctx.ui.notify(`Could not create the baseline commit: ${answer.error}`, "warning");
		else
			ctx.ui.notify(
				answer.committed
					? "Created the baseline commit"
					: "The repository already has a commit; .pi/ is ignored privately",
				"info",
			);
		return undefined;
	});
}

export default function git(pi: ExtensionAPI): void {
	if (!isExtensionEnabled("git")) return;
	registerGitTool(pi);
	registerProjectActivation(pi);
	// The entry that loads the checkout area is this file, so it is the path the area reports when a
	// host override leaves it inactive.
	registerWorktree(pi, { entryPath: realPathOfNearest(fileURLToPath(import.meta.url)) });
	registerRewind(pi);
}
