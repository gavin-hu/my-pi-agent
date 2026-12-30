/**
 * The capability brief: the contract and environment lines, and the two assembled faces they feed
 * — the one model index a turn starts with and the `/capability` command's status notice.
 *
 * Capability-local on purpose: no cross-extension brief composer exists yet. The contract and the
 * environment line stay value-only; the environment source caches a repository line for the session,
 * and every caller hands the module plain facts.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { RepoState } from "@gavin-hu/pi-bytefly/lib/host/git/read.ts";
import type { CapabilitySetting } from "./config.ts";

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
		"policy   workspace edits, inline code and scripts run plainly; deletes without recovery evidence, writes outside the workspace, egress, secrets, protected surfaces, destructive git, privilege and unclassifiable commands ask first.",
		"escape   /capability profile [workspace|off] · /capability explain <command>",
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

/** What the gate knows when it renders a brief. */
export interface CapabilityBrief {
	/** The session's effective setting: a profile or `off`. */
	profile: CapabilitySetting;
	/** The environment line git answered for this session's root. */
	environment: string;
	/** The active sandbox backend, when one is registered. */
	sandbox?: string;
	/** Malformed config entries dropped while reading, with their reasons. */
	rejected?: readonly string[];
	/** Whether an untrusted project's `.pi/bytefly.json` existed and was ignored. */
	projectIgnored?: boolean;
}

/** The environment, policy and sandbox rows shared by both brief faces. */
function factLines(brief: CapabilityBrief): string[] {
	return [brief.environment, `policy   ${brief.profile}`, `sandbox  ${brief.sandbox ?? "none"}`];
}

/** The model's one capability message for a turn: contract, environment, policy and sandbox. */
export function modelBrief(brief: CapabilityBrief): string {
	return [contractText(), ...factLines(brief)].join("\n");
}

/** The `/capability` status notice: the effective profile first; `off` hides the contract. */
export function statusBrief(brief: CapabilityBrief): string {
	const lines = [
		`profile ${brief.profile}`,
		...factLines(brief),
		...(brief.projectIgnored === true ? ["project  untrusted — .pi/bytefly.json ignored"] : []),
		...(brief.rejected ?? []).map((entry) => `ignored  ${entry}`),
	];
	return brief.profile === "off" ? lines.join("\n") : `${lines.join("\n")}\n\n${contractText()}`;
}

/** The session's environment line, cached only while the answer is a commit-bearing repository. */
export interface EnvironmentSource {
	lineFor(root: string): Promise<string>;
	reset(): void;
}

/** Create the per-session environment line: an unborn or non-git directory is asked again next call. */
export function createEnvironmentSource(pi: Pick<ExtensionAPI, "exec">): EnvironmentSource {
	let cache: { root: string; line: string } | undefined;
	return {
		reset: () => {
			cache = undefined;
		},
		lineFor: async (root) => {
			if (cache !== undefined && cache.root === root) return cache.line;
			try {
				const { repoStateFor } = await import("@gavin-hu/pi-bytefly/lib/host/git/read.ts");
				const found = await repoStateFor(pi, root);
				const line = environmentLine(found);
				cache = found.kind === "repo" ? { root, line } : undefined;
				return line;
			} catch {
				return "env      unknown";
			}
		},
	};
}
