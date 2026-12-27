/**
 * The tree preconditions' words: the take hint when the option is off, and the clause and refusal the
 * required setting shares between the card doors and the write gate.
 */

import { describe, expect, test } from "bun:test";
import { claimTreeNote, worktreeCardRefusal, worktreePremise, worktreeRequiredRefusal } from "./worktree.ts";

describe("claimTreeNote", () => {
	test("names no commit yet in an unborn repository", () => {
		const note = claimTreeNote({ kind: "unborn" });
		expect(note).toContain("no commit yet");
		expect(note).toContain("project");
	});

	test("names a missing git on PATH and the install door", () => {
		const note = claimTreeNote({ kind: "no-git" });
		expect(note).toContain("git is not on PATH");
		expect(note).toContain("install git");
	});

	test("names the main checkout and the worktree door", () => {
		const note = claimTreeNote({ kind: "repo" });
		expect(note).toContain("main checkout");
		expect(note).toContain("worktree enter");
	});

	test("is silent for a linked worktree and outside a repository", () => {
		expect(claimTreeNote({ kind: "repo", inWorktree: true })).toBeUndefined();
		expect(claimTreeNote({ kind: "none" })).toBeUndefined();
	});
});

describe("worktreePremise", () => {
	test("names the commit an unborn repository owes before a worktree can branch", () => {
		const premise = worktreePremise({ kind: "unborn" });
		expect(premise).toContain("no commit yet");
		expect(premise).toContain("project");
		expect(premise).toContain("worktree enter");
	});

	test("names missing git as the premise when git is not on PATH", () => {
		const premise = worktreePremise({ kind: "no-git" });
		expect(premise).toContain("git is not on PATH");
		expect(premise).toContain("install git");
	});

	test("names the main checkout when the repository has commits", () => {
		const premise = worktreePremise({ kind: "repo" });
		expect(premise).toContain("main checkout");
		expect(premise).toContain("worktree enter <name>");
	});

	test("is silent in a linked worktree and outside a repository", () => {
		expect(worktreePremise({ kind: "repo", inWorktree: true })).toBeUndefined();
		expect(worktreePremise({ kind: "none" })).toBeUndefined();
	});
});

describe("the required refusals", () => {
	test("the card door names the setting and the premise", () => {
		const sentence = worktreeRequiredRefusal(worktreePremise({ kind: "repo" }) ?? "");
		expect(sentence).toContain("team.worktree.required");
		expect(sentence).toContain("main checkout");
		expect(sentence).toContain("worktree enter <name>");
	});

	test("the write gate names the execute cards before the same premise", () => {
		const sentence = worktreeCardRefusal("#4 in execute", worktreePremise({ kind: "repo" }) ?? "");
		expect(sentence.startsWith("board: #4 in execute —")).toBe(true);
		expect(sentence).toContain("team.worktree.required");
		expect(sentence).toContain("worktree enter <name>");
	});
});
