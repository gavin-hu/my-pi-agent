/**
 * The tree a team card's work needs: the note a take adds when the option is off, and the sentence
 * that refuses a door when `team.worktree.required` is on.
 *
 * One body for every reader — the card doors (`card-dispatch`), the write gate (`write-gate`) and
 * the take hint — so the premise and its words cannot drift between the door that refuses a claim
 * and the gate that refuses a write. Value-only: a repository state in, text out; no git, no clock.
 */

import type { RepoState } from "@gavin-hu/pi-bytefly/lib/host/git/read.ts";

/**
 * What the tree a session works in adds to a claim when it is not the tree a card's branch wants.
 *
 * The worktree and unborn preconditions are named here, where a card is taken, rather than met at the
 * review or the landing after the work was done in the main checkout or in a repository with no commit.
 * `undefined` is the ordinary answer for a linked worktree in a commit-bearing repository.
 */
export function claimTreeNote(state: Pick<RepoState, "kind" | "inWorktree">): string | undefined {
	if (state.kind === "no-git")
		return "  tree: git is not on PATH — install git and restart Pi before `worktree enter` or a landing";
	if (state.kind === "unborn")
		return '  tree: no commit yet — create a baseline commit (`project({ action: "git" })`) before `worktree enter` or a landing';
	if (state.kind === "repo" && state.inWorktree !== true)
		return "  tree: main checkout — `worktree enter <name>` before executing so the card lands from its own branch";
	return undefined;
}

/**
 * Why this tree is not a linked worktree, as the clause every refusal appends, or `undefined` when it
 * is one. Any linked worktree counts — not only paths under the managed directory — and a state with
 * no repository answer is silence, the gate's standing direction that what cannot be read gates nothing.
 */
export function worktreePremise(state: Pick<RepoState, "kind" | "inWorktree">): string | undefined {
	if (state.kind === "no-git")
		return "git is not on PATH (install git and restart Pi before `worktree enter <name>`)";
	if (state.kind === "unborn")
		return 'this repository has no commit yet (create a baseline commit with `project({ action: "git" })` first so `worktree enter <name>` can branch from it)';
	if (state.kind === "repo" && state.inWorktree !== true)
		return "this session is in the main checkout (`worktree enter <name>` first)";
	return undefined;
}

/** The card door's refusal: `team.worktree.required` is on and the premise is why. */
export function worktreeRequiredRefusal(premise: string): string {
	return `team.worktree.required is on and ${premise}.`;
}

/** The write gate's refusal for the cards in `execute`, naming them before the shared premise. */
export function worktreeCardRefusal(subject: string, premise: string): string {
	return `board: ${subject} — team.worktree.required is on and ${premise}.`;
}
