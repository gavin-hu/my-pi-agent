/**
 * Worktree exit: release the binding, optionally remove the worktree, and
 * decide whether its branch can be deleted.
 */

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { currentBranch, defaultBranch, type RunGit } from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import { sessionIdOf } from "@gavin-hu/pi-bytefly/lib/host/session-context.ts";
import { loadConfig } from "./config.ts";
import { WorktreeCancelledError } from "./errors.ts";
import {
	commitsAheadOf,
	deleteBranch,
	inspectWork,
	isBranchMerged,
	lockWorktree,
	refExists,
	unlockWorktree,
	worktreePath,
	worktreeRemove,
} from "./git.ts";
import { handoffLines, type Handoff } from "./handoff.ts";
import { removeRecord, touchRecord, registryFileFor } from "./registry.ts";
import type { WorktreeRuntime } from "./runtime.ts";
import { persistState, type WorktreeState } from "./state.ts";
import { worktreeLabel } from "./status.ts";

export interface ExitOptions {
	remove?: boolean;
	keepBranch?: boolean;
	/** Remove even though uncommitted files would be lost, which is the one thing removal destroys. */
	force?: boolean;
}

/** What a branch holds relative to the branch a merge would land on. */
interface BranchStanding {
	/** The branch a merge would target, when one could be resolved. */
	base: string | null;
	/** The ref the verdict was read against: `origin/<base>` when it answers, else `<base>`. */
	ref: string | null;
	/** Every ref that was asked and resolved, in the order they were asked. */
	refs: readonly string[];
	/** Commits the branch holds that `ref` does not; 0 when merged, undefined when it could not be counted. */
	ahead: number | undefined;
	/** Whether `ref` already contains the branch. */
	merged: boolean;
}

/**
 * Read the branch the exit may delete against the trunk a merge lands on.
 *
 * Two refs, asked in this order: the published `origin/<base>` first, then the checkout's own
 * `<base>`. A landing merges in a detached arena cut from `origin/main` and pushes, so it never
 * writes a checkout's local `main` — the ref a pane that has not pulled still carries — and reading
 * the local one first is what called a landed branch unmerged (#1571).
 *
 * Each ref answers both questions or neither: a count taken against one ref and an ancestry test
 * against another would call a branch one commit ahead of the trunk merged because a stale local ref
 * happened to be level with it. The second ref is the fallback for both, which is what a repository
 * with no remote needs, and neither ref existing is "cannot tell" rather than a quiet yes.
 *
 * Taken before removal, and in the main checkout: the branch ref outlives the worktree directory, and
 * it — not the checkout's `HEAD` — is what a delete takes.
 */
async function branchStanding(run: RunGit, state: WorktreeState): Promise<BranchStanding> {
	const unknown: BranchStanding = { base: null, ref: null, refs: [], ahead: undefined, merged: false };
	if (!state.branch) return unknown;
	try {
		// `origin/HEAD` names the merge target when the repository has a remote; a local-only
		// repository has none, and the main checkout's own branch is the branch a merge would land on.
		const base = (await defaultBranch(run, state.repoRoot)) ?? (await currentBranch(run, state.repoRoot)) ?? null;
		if (!base) return unknown;
		const root = state.repoRoot;
		const refs: string[] = [];
		for (const ref of [`origin/${base}`, base]) {
			if (refs.includes(ref)) continue;
			if (await refExists(run, root, ref)) refs.push(ref);
		}
		// Nothing resolved is no reading at all: a fresh clone with no remote, or a store whose refs
		// are gone, is a reason to keep the branch rather than a licence to delete it.
		if (refs.length === 0) return { base, ref: null, refs, ahead: undefined, merged: false };
		// The first count that was read, with the ref it was read against, is what the refusal quotes:
		// a count git refused leaves the branch kept and the number unclaimed.
		let read: { ref: string; ahead: number | undefined } | undefined;
		for (const ref of refs) {
			const ahead = await commitsAheadOf(run, root, state.branch, ref);
			if (ahead === 0 && (await isBranchMerged(run, root, state.branch, ref))) {
				return { base, ref, refs, ahead: 0, merged: true };
			}
			if (read === undefined || (read.ahead === undefined && ahead !== undefined)) read = { ref, ahead };
		}
		return { base, ref: read?.ref ?? refs[0] ?? null, refs, ahead: read?.ahead, merged: false };
	} catch {
		return unknown;
	}
}

/**
 * The handoff a finished exit reports, from the facts the exit already took: a failed
 * lookup degrades to what is in hand rather than failing an exit that succeeded.
 */
function handoffFrom(state: WorktreeState, standing: BranchStanding, recorded?: number): Handoff {
	if (!state.branch) return { branch: null, base: null, ahead: recorded, merged: false };
	// `commits` is the count since the worktree was created, which only a recorded fork
	// point allows: without one the handoff has no "of its own" to report.
	const commits = state.baseCommit ? recorded : undefined;
	return {
		branch: state.branch,
		base: standing.base,
		// The ref the count and the verdict came from, so the sentence can say which trunk it judged.
		ref: standing.ref ?? undefined,
		// A base that could not be resolved leaves the created-at count as the only lead.
		ahead: standing.base === null ? recorded : standing.ahead,
		commits,
		merged: standing.merged && commits !== 0,
	};
}

export async function exitWorktree(
	runtime: WorktreeRuntime,
	ctx: ExtensionContext,
	options: ExitOptions,
): Promise<{ state: WorktreeState; removed: boolean; handoff: Handoff; output: string }> {
	const { pi, runGit } = runtime;
	const state = runtime.getActive();
	if (!state) throw new Error("Not currently in a worktree.");
	if (state.borrowed) {
		throw new Error(
			"This worktree was inherited from the parent session, which owns it. Ask the parent to call `worktree` action `exit`.",
		);
	}
	runtime.clearConfigCache();
	const config = loadConfig(state.repoRoot);

	const { dirty, ahead, sub, unverifiable, hasWork } = await inspectWork(
		runGit,
		state.path,
		state.baseCommit,
		state.branch,
	);
	// The commits the branch made since entry, asked of the branch by name: that is the
	// count the handoff's "created at" line is about, and the checkout's HEAD is not it.
	const recorded =
		state.baseCommit && state.branch
			? await commitsAheadOf(runGit, state.path, state.branch, state.baseCommit)
			: undefined;
	// The branch's standing is read while the directory is still there, so the delete
	// below and the handoff after it are one reading of the same count.
	const standing = await branchStanding(runGit, state);
	const workSummary =
		(dirty === undefined ? "its status could not be read" : `${dirty.length} changed file(s)`) +
		((ahead ?? 0) > 0 ? `, ${ahead} new commit(s)` : "") +
		(sub.count > 0 ? `, ${sub.count} changed submodule file(s)` : "") +
		(unverifiable && dirty !== undefined ? ", some work could not be inspected" : "");

	let remove: boolean;
	let keepBranch = options.keepBranch ?? false;
	// A caller's `remove` is "take it away if nothing is lost": commits stay in the branch, which is
	// kept whenever it holds any, but uncommitted and untracked files exist nowhere else. So
	// discarding them needs `force`, or the standing rule a person wrote in config — one tool call
	// is not a person agreeing to lose them. A status that could not be read counts as work hidden,
	// because the count that would have cleared it never came back. A person who answers the prompt
	// is the other case: they were told what removal deletes, so their answer stands.
	const discard = options.force === true || config.onExit === "remove";
	const losesWork = dirty === undefined || dirty.length > 0;
	let keepBecause = "";

	if (options.remove === true) {
		remove = discard || !losesWork;
		if (!remove) {
			keepBecause =
				dirty === undefined
					? "its status could not be read, so removal could discard the changes it hides"
					: `it has ${dirty.length} uncommitted file(s), which removal would discard`;
		}
	} else if (options.remove === false) {
		remove = false;
	} else if (config.onExit === "remove") {
		remove = true;
	} else if (config.onExit === "keep") {
		remove = false;
	} else if (!hasWork && !unverifiable && state.createdByUs) {
		// Claude Code parity: a clean worktree we created is removed
		// automatically. A worktree the user pointed us at is never removed
		// without confirmation.
		remove = true;
	} else if (ctx.hasUI) {
		const why =
			hasWork || unverifiable
				? `has work that removal would delete: ${workSummary}`
				: "was entered by path and is not managed by this session";
		const choice = await ctx.ui.select(`Worktree "${worktreeLabel(state)}" ${why}.`, [
			"Keep it for later",
			"Remove it and its branch",
			"Cancel",
		]);
		if (choice === undefined || choice.startsWith("Cancel"))
			throw new WorktreeCancelledError("Worktree exit cancelled.");
		remove = choice.startsWith("Remove");
	} else {
		remove = false;
	}

	// A caller's `remove` is "take it away if nothing is lost", and the gate at the top of the
	// chain is where that was decided; the rest of the chain is a person's own answer.

	if (state.lockReason) await unlockWorktree(runGit, state.repoRoot, state.path);

	runtime.setActive(null);
	persistState((customType, data) => pi.appendEntry(customType, data), { ...state, active: false });
	runtime.applyWorktreeEnv(null, sessionIdOf(ctx));
	runtime.publishWorktree(null);
	runtime.setStatus(ctx, undefined);

	const lines: string[] = [];
	const forceRemove = hasWork || unverifiable;
	// Never delete a branch that still holds work: uncommitted changes that
	// removal discards, or commits the merge target does not contain. Only a count that
	// came back zero is proof of no work — an unrecorded fork point, a base branch git
	// could not name, and a refused count are each a reason to keep it.
	if (remove && (dirty?.length ?? 0) > 0) keepBranch = true;
	const keptFor = (): string => {
		if (standing.ahead === undefined) {
			const asked = standing.refs.length > 0 ? ` against ${standing.refs.join(" or ")}` : "";
			return `its commits could not be counted${asked}`;
		}
		if (!state.baseCommit) return "no fork point on record";
		return `${standing.ahead} commit(s) not merged into ${standing.ref ?? standing.base}`;
	};
	// The trunk is never a deletion target, and neither is the branch this exit stands on: a worktree
	// attached to `<base>` reads as "contained in itself" and would otherwise delete the branch a
	// landing publishes.
	const trunk = state.branch === "main" || (standing.base !== null && state.branch === standing.base);
	let removed = false;
	// Resolved once for this command: the registry is state, and it lives with the rest of the
	// repository's state rather than beside the checkouts.
	const registryFile = await registryFileFor(pi, state.repoRoot);

	if (remove) {
		const outcome = await worktreeRemove(runGit, state.repoRoot, state.path, forceRemove);
		if (!outcome.ok) {
			lines.push(`Kept the worktree: ${outcome.error}`);
			// Re-lock so a concurrent prune cannot sweep a worktree we kept.
			if (state.lockReason) await lockWorktree(runGit, state.repoRoot, state.path, state.lockReason);
			touchRecord(registryFile, state.path);
		} else {
			removed = true;
			removeRecord(registryFile, state.path);
			// What the removal took with it, named: a `force` call and a standing `onExit: remove`
			// both land here, and the transcript is the only place that says what they cost.
			const discarded = discard && (dirty?.length ?? 0) > 0 ? `, discarding ${dirty?.length} uncommitted file(s)` : "";
			lines.push(`Removed worktree ${state.path}${discarded}`);
			if (state.branch) {
				if (keepBranch) {
					lines.push(`Kept branch ${state.branch}`);
				} else if (trunk) {
					lines.push(`Kept branch ${state.branch}: the trunk is never a deletion target`);
				} else if (standing.ahead !== 0 || !state.baseCommit) {
					lines.push(`Kept branch ${state.branch} (${keptFor()}; delete it yourself if unwanted)`);
				} else {
					const deleted = await deleteBranch(runGit, state.repoRoot, state.branch, true);
					lines.push(deleted.ok ? `Deleted branch ${state.branch}` : `Kept branch ${state.branch}: ${deleted.error}`);
				}
			}
		}
	} else {
		lines.push(`Kept worktree ${state.path}`);
		if (keepBecause) lines.push(`  ${keepBecause}. Commit it, or pass \`force\` to discard it.`);
		if (state.branch) {
			// Name entry only reaches a managed worktree; a path the user pointed at is
			// re-entered through the tool.
			const label = worktreeLabel(state);
			lines.push(
				worktreePath(state.repoRoot, config, label) === state.path
					? `Re-enter with /worktree enter ${label}`
					: `Re-enter with \`worktree\` action \`enter\` (path: ${state.path}); /worktree enter only manages ${config.dir}`,
			);
		}
		touchRecord(registryFile, state.path);
	}

	const handoff = handoffFrom(state, standing, recorded);
	lines.push(...handoffLines(handoff));

	return { state, removed, handoff, output: lines.join("\n") };
}
