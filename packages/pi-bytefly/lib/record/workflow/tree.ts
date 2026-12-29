/**
 * The repository state a door names before the work needs it: an unborn repository (no commit yet),
 * a missing git on PATH, and a detached HEAD — the states a card's take line does not cover at join and plan entry.
 *
 * One body for the team join doors (`/team join`, the `team` tool) and the plan entry, so the same
 * state reads the same sentence wherever a session meets it. `repoStateNote` is value-only; the
 * async wrapper resolves the effective working directory (the active worktree) and asks git without
 * spawning outside a repository.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { RepoState } from "../../host/git/index.ts";

/**
 * The note for the two tree states worth naming at join and plan entry, or `undefined` for the
 * ordinary ones: a commit-bearing repository on a branch, a linked worktree, or no repository answer.
 */
export function repoStateNote(state: Pick<RepoState, "kind" | "branch">): string | undefined {
	if (state.kind === "no-git")
		return "tree: git is not on PATH — install git and restart Pi before `worktree enter` or a landing";
	if (state.kind === "unborn") return "tree: no commit yet — `git commit` before `worktree enter` or a landing";
	if (state.kind === "repo" && state.branch === undefined)
		return "tree: detached HEAD — check out a branch before a review or a landing";
	return undefined;
}

/** The same note over a host, asking git for the session's effective working directory. */
export async function repoStateNoteFor(pi: Pick<ExtensionAPI, "exec">, cwd: string): Promise<string | undefined> {
	const [{ repoStateFor }, { resolveEffectiveCwd }] = await Promise.all([
		import("../../host/git/index.ts"),
		import("../../host/worktree.ts"),
	]);
	return repoStateNote(await repoStateFor(pi, resolveEffectiveCwd(cwd)));
}
