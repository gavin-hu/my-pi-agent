/**
 * Adopt a linked worktree the session was started in.
 *
 * A session launched from a manually created worktree (`git worktree add …; cd …; pi`) has no
 * recorded binding and no `PI_WORKTREE_ROOT` to inherit, so the extension used to stay inactive while
 * the tree itself was a linked worktree. Detection is read-only and zero-spawn on an ordinary
 * checkout: only a `.git` pointer above `cwd` can be a linked worktree, then git answers which tree
 * it is and the pointer names the main checkout that owns it.
 */

import { basename } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { linkedWorktreeCheckout } from "@gavin-hu/pi-bytefly/lib/host/worktree.ts";
import {
	createExecRunner,
	hasGitPointerFile,
	headSha,
	probeLocalRepository,
	repoStateFor,
	type RunGit,
} from "@gavin-hu/pi-bytefly/lib/host/git/index.ts";
import { realPathOfNearest } from "@gavin-hu/pi-bytefly/lib/host/real-path.ts";
import { mergeBase } from "./git.ts";
import type { WorktreeState } from "./state.ts";

/** The facts a session started in a linked worktree contributes to its binding. */
export interface LinkedWorktree {
	/** Canonical worktree root. */
	path: string;
	/** Canonical main checkout that owns the worktree. */
	repoRoot: string;
	branch?: string;
	baseCommit?: string;
}

/**
 * The linked worktree containing `cwd`, or `undefined` outside one.
 *
 * `hasGitPointerFile` skips every ordinary checkout without starting git, and a pointer that names
 * no `.git/worktrees/<name>` store (a submodule, a separate git dir) answers no tree: only a real
 * linked worktree binds the session.
 */
export async function linkedWorktreeAt(
	pi: ExtensionAPI,
	cwd: string,
	run: RunGit = createExecRunner(pi),
): Promise<LinkedWorktree | undefined> {
	if (!hasGitPointerFile(cwd)) return undefined;
	const local = probeLocalRepository(cwd);
	let root: string;
	let branch: string | undefined;
	if (local.kind === "repo" || local.kind === "unborn") {
		if (local.kind !== "repo" || !local.inWorktree) return undefined;
		root = local.root;
		branch = local.branch;
	} else {
		const state = await repoStateFor(pi, cwd);
		if (state.kind !== "repo" || state.inWorktree !== true || state.root === undefined) return undefined;
		root = state.root;
		branch = state.branch;
	}
	const path = realPathOfNearest(root);
	const main = linkedWorktreeCheckout(path);
	if (main === undefined) return undefined;
	const repoRoot = realPathOfNearest(main);
	if (repoRoot === path) return undefined;
	const mainLocal = probeLocalRepository(repoRoot);
	const mainHead =
		mainLocal.kind === "repo" && mainLocal.head !== undefined ? mainLocal.head : await headSha(run, repoRoot);
	const baseCommit = mainHead === undefined ? undefined : await mergeBase(run, path, mainHead);
	return {
		path,
		repoRoot,
		...(branch === undefined ? {} : { branch }),
		...(baseCommit === undefined ? {} : { baseCommit }),
	};
}

/** The session binding an adopted linked worktree starts with. */
export function adoptedState(linked: LinkedWorktree, lockReason?: string): WorktreeState {
	return {
		active: true,
		name: basename(linked.path),
		path: linked.path,
		...(linked.branch === undefined ? {} : { branch: linked.branch }),
		repoRoot: linked.repoRoot,
		baseRef: "HEAD",
		baseRefMode: "head",
		...(linked.baseCommit === undefined ? {} : { baseCommit: linked.baseCommit }),
		createdByUs: false,
		...(lockReason === undefined ? {} : { lockReason }),
	};
}
