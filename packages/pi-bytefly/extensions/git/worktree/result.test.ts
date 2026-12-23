import { describe, expect, test } from "bun:test";
import { toWorktreeStructured } from "./result.ts";
import type { WorktreeState } from "./state.ts";

const state: WorktreeState = {
	active: true,
	name: "feature",
	path: "/repo/.pi/worktrees/feature",
	branch: "worktree-feature",
	repoRoot: "/repo",
	baseRef: "origin/main",
	baseRefMode: "fresh",
	createdByUs: true,
};

describe("worktree structuredContent", () => {
	test("mirrors an enter state and omits absent optional fields", () => {
		expect(toWorktreeStructured({ action: "enter", state })).toEqual({
			action: "enter",
			state: {
				active: true,
				name: "feature",
				path: "/repo/.pi/worktrees/feature",
				branch: "worktree-feature",
				repoRoot: "/repo",
				baseRef: "origin/main",
				baseRefMode: "fresh",
				createdByUs: true,
			},
		});
	});

	test("mirrors an exit with its handoff, omitting an unknown commit count", () => {
		expect(
			toWorktreeStructured({
				action: "exit",
				state: { ...state, active: false },
				removed: true,
				handoff: {
					branch: "worktree-feature",
					base: "main",
					ref: "origin/main",
					ahead: 2,
					merged: false,
				},
			}),
		).toEqual({
			action: "exit",
			state: {
				active: false,
				name: "feature",
				path: "/repo/.pi/worktrees/feature",
				branch: "worktree-feature",
				repoRoot: "/repo",
				baseRef: "origin/main",
				baseRefMode: "fresh",
				createdByUs: true,
			},
			removed: true,
			handoff: {
				branch: "worktree-feature",
				base: "main",
				ref: "origin/main",
				ahead: 2,
				merged: false,
			},
		});
	});

	test("mirrors a refusal with its verb and reason", () => {
		expect(toWorktreeStructured({ action: "unknown", error: 'unknown action "nope".' })).toEqual({
			action: "unknown",
			error: 'unknown action "nope".',
		});
	});

	test("mirrors list and prune results, and a cancelled answer", () => {
		expect(
			toWorktreeStructured({
				action: "list",
				active: null,
				inactiveOverrides: ["git"],
				managed: [{ name: "feature", path: ".pi/worktrees/feature", branch: "worktree-feature", marks: ["merged"] }],
			}),
		).toEqual({
			action: "list",
			active: null,
			inactiveOverrides: ["git"],
			managed: [{ name: "feature", path: ".pi/worktrees/feature", branch: "worktree-feature", marks: ["merged"] }],
		});
		expect(toWorktreeStructured({ action: "prune", removed: ["/a"], kept: ["/b"] })).toEqual({
			action: "prune",
			removed: ["/a"],
			kept: ["/b"],
		});
		expect(toWorktreeStructured({ cancelled: true })).toEqual({ cancelled: true });
	});
});
