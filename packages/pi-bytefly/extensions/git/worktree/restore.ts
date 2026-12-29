/**
 * Reconcile a session's worktree binding from the project state stored on its active branch.
 *
 * Session start and `/tree` read the same entry: a recorded active binding is validated and
 * locked, a recorded inactive binding leaves the session unbound, and a branch with no record
 * adopts a linked worktree the session was launched inside. Tree navigation releases the old
 * owned lock before rebuilding, while a borrowed child leaves the parent's binding untouched.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { sessionIdOf } from "@gavin-hu/pi-bytefly/lib/host/session-context.ts";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { adoptedState, linkedWorktreeAt } from "./adopt.ts";
import { checkCheckout, claimLock, liveLockSentence, unlockWorktree } from "./git.ts";
import type { WorktreeRuntime } from "./runtime.ts";
import { loadState, persistState, type WorktreeState } from "./state.ts";
import { refusalMessage, worktreeLabel } from "./status.ts";

function appendTo(pi: ExtensionAPI): (customType: string, data?: unknown) => void {
	return (customType, data) => pi.appendEntry(customType, data);
}

/** Restore the binding recorded on the branch, or adopt a linked worktree when it records nothing. */
export async function reconcileWorktree(
	runtime: WorktreeRuntime,
	ctx: ExtensionContext,
): Promise<WorktreeState | null> {
	const { pi, runGit } = runtime;
	if (runtime.getActive()) return runtime.getActive();
	const recorded = loadState(ctx);

	if (recorded?.active) {
		const check = await checkCheckout(runGit, recorded.path, recorded.repoRoot);
		if (check.ok) {
			// A restored binding is a tree this session is about to work in, so it holds the lock
			// or it says it does not: a `/resume` used to re-bind a worktree whose lock named the
			// process that had died, and a peer's prune read that as stale and could sweep it.
			const claim = await claimLock(runGit, recorded.repoRoot, recorded.path, runtime.lockSelfFor(ctx));
			if (claim.status === "refused") {
				persistState(appendTo(pi), { ...recorded, active: false });
				runtime.setStatus(ctx, undefined);
				ctx.ui.notify(
					`${liveLockSentence(recorded.path, claim.held)} Its recorded binding was cleared and the session continues in ${ctx.cwd}.`,
					"warning",
				);
				return null;
			}
			const restored: WorktreeState = { ...recorded, lockReason: claim.reason };
			runtime.setActive(restored);
			runtime.setStatus(ctx, `${GLYPHS.worktree} ${worktreeLabel(recorded)}`);
			runtime.publishWorktree(restored);
			ctx.ui.notify(`Restored worktree ${worktreeLabel(recorded)}`, "info");
			if (claim.status === "unheld") {
				ctx.ui.notify(
					"Could not lock the restored worktree; a peer's prune may remove it while this session works here.",
					"warning",
				);
			}
			return restored;
		}
		// "unverified" keeps the recorded binding so a later resume can
		// retry; the others clear it because the worktree is gone/unsafe.
		if (check.reason !== "unverified") {
			persistState(appendTo(pi), { ...recorded, active: false });
		}
		runtime.setStatus(ctx, undefined);
		ctx.ui.notify(refusalMessage(check, recorded.path, ctx.cwd), "warning");
		return null;
	}

	// A session launched inside a linked worktree has neither an inherited env root nor a recorded
	// binding. Adopt it only when the branch records nothing at all: an explicit exit writes
	// `active: false`, and a reload of that branch must stay unbound rather than snap back.
	if (recorded === undefined) {
		const linked = await linkedWorktreeAt(pi, ctx.cwd, runGit);
		if (linked !== undefined) {
			const claim = await claimLock(runGit, linked.repoRoot, linked.path, runtime.lockSelfFor(ctx));
			if (claim.status === "refused") {
				ctx.ui.notify(
					`${liveLockSentence(linked.path, claim.held)} This session continues in ${ctx.cwd} without isolation.`,
					"warning",
				);
				return null;
			}
			const adopted = adoptedState(linked, claim.reason);
			runtime.setActive(adopted);
			persistState(appendTo(pi), adopted);
			runtime.setStatus(ctx, `${GLYPHS.worktree} ${worktreeLabel(adopted)}`);
			runtime.publishWorktree(adopted);
			if (claim.status === "unheld") {
				ctx.ui.notify(
					"Could not lock the worktree; a peer's prune may remove it while this session works here.",
					"warning",
				);
			}
			return adopted;
		}
	}

	if (!runtime.getActive()) runtime.setStatus(ctx, undefined);
	return null;
}

/** Rebuild the worktree binding after a `/tree` hop, releasing the old owned lock first. */
export async function reconcileSessionTree(runtime: WorktreeRuntime, ctx: ExtensionContext): Promise<void> {
	const current = runtime.getActive();
	// A child process inherits the parent's worktree and never owns its lifecycle; a tree hop in
	// the parent must not be mirrored into the borrowed session.
	if (current?.borrowed) return;

	if (current) {
		if (current.lockReason) await unlockWorktree(runtime.runGit, current.repoRoot, current.path);
		runtime.setActive(null);
	}
	runtime.clearConfigCache();
	runtime.setBaseCwd(ctx.cwd);
	runtime.setSession(sessionIdOf(ctx));

	const state = await reconcileWorktree(runtime, ctx);
	runtime.applyWorktreeEnv(state, sessionIdOf(ctx));
	runtime.publishWorktree(state);
	if (state) runtime.setStatus(ctx, `${GLYPHS.worktree} ${worktreeLabel(state)}`);
	else runtime.setStatus(ctx, undefined);
}
