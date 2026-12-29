/**
 * The capability register: the contract a turn starts with and the environment line it carries.
 *
 * The contract is a short index of the policy door and the escape hatches; install register and
 * missing-program guidance live in `tool-guide`. Value-only: a string in, a string out, no Pi and
 * no I/O.
 */

import type { RepoState } from "@gavin-hu/pi-bytefly/lib/host/git/read.ts";

/**
 * The contract a turn starts with: the effect rule and the doors.
 *
 * It names no tool. The harness prints its own tool block beside this one, from the tools the session
 * actually has, so the list here would be a second copy of the same fact — and the copy is the one
 * that can be wrong.
 */
export function contractText(): string {
	return [
		"Capabilities: use a tool before a shell command.",
		"",
		"policy   risky effects ask first; ordinary workspace commands run plainly.",
		"escape   /capability profile [workspace|strict|off] · /capability explain <command>",
	].join("\n");
}

/**
 * The one line the capability block carries for this session's environment, by the state git answered.
 *
 * It states what a tool may assume before a gate deep in a workflow refuses: a non-git directory still
 * has `plan` and `todo`, an unborn repository needs a commit before a worktree or a landing, and a
 * repository names whether this tree is its main checkout or one of its worktrees.
 */
export function environmentLine(state: Pick<RepoState, "kind" | "inWorktree">): string {
	const what =
		state.kind === "no-git"
			? "no-git — git is not on PATH; install git and restart Pi (plan and todo still work)"
			: state.kind === "none"
				? "none — plan and todo still work; the round, worktree and git history are closed"
				: state.kind === "unborn"
					? "unborn — make a commit before worktree or landing"
					: state.inWorktree === true
						? "repository · worktree"
						: "repository · main checkout";
	return `env      ${what}`;
}
