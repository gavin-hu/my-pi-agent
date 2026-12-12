/**
 * The exit capability: the branch an exit may delete.
 *
 * `exit` deletes a branch only when it has counted that branch's commits against the
 * branch a merge would land on, and keeps it when the count cannot be read. Every case
 * binds the count to the branch rather than to the checkout's `HEAD`, and each one
 * creates a real repository, so the suite is gated by `test/helpers/slow-suite.ts`.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execP, gitOk, makeRepo, makeRepoWithRemote } from "../../../../../test/helpers/git.ts";
import { runSlowSuites } from "../../../../../test/helpers/slow-suite.ts";
import {
	bootWorktree,
	makeBareWorktreePi,
	makeTempTracker,
	managedPath,
} from "../../../../../test/helpers/fixtures/worktree.ts";
import { commitsAhead, inspectWork } from "./git.ts";

const temps = makeTempTracker();
afterAll(() => temps.flush());

/** Commit a file in `dir`, so the branch there holds work of its own. */
async function commitIn(dir: string, name: string): Promise<void> {
	writeFileSync(join(dir, name), "x");
	await execP("git", ["add", "."], { cwd: dir });
	await execP("git", ["commit", "-qm", `work ${name}`], { cwd: dir });
}

describe.skipIf(!runSlowSuites)("the branch an exit may delete", () => {
	test("counts the branch it deletes, not a checkout on another branch", async () => {
		const repo = temps.track(await makeRepo("pi-wt-exit-branch-"));
		const harness = await bootWorktree(repo);
		await harness.action("enter", { name: "detached" });
		const dir = managedPath(repo, "detached");
		await commitIn(dir, "work.txt");
		// A bisect or a second branch checked out here leaves the worktree's HEAD away from
		// the branch the exit would delete; the commits are the branch's, not HEAD's.
		await execP("git", ["checkout", "--detach"], { cwd: dir });

		const result = await harness.action("exit", { remove: true });
		const text = result.content[0].text;

		expect(text).toContain("Kept branch worktree-detached (1 commit(s) not merged");
		expect(text).not.toContain("Deleted branch");
		expect(text).toContain("Handoff: worktree-detached is 1 commit ahead of main.");
		expect((await execP("git", ["branch"], { cwd: repo })).stdout).toContain("worktree-detached");
	});

	test("keeps the branch when the count cannot be read", async () => {
		const repo = temps.track(await makeRepo("pi-wt-exit-uncounted-"));
		const harness = await bootWorktree(repo);
		await harness.action("enter", { name: "uncounted" });
		const dir = managedPath(repo, "uncounted");
		await commitIn(dir, "work.txt");
		const realExec = harness.pi.exec;
		harness.pi.exec = async (command: string, args: string[], options?: { cwd?: string; timeout?: number }) => {
			if (command === "git" && args[0] === "rev-list") {
				return { stdout: "", stderr: "boom", code: 1, killed: false };
			}
			return realExec(command, args, options);
		};

		const result = await harness.action("exit", { remove: true });
		const text = result.content[0].text;

		// A refused count is not a branch with nothing on it.
		expect(text).toContain("Kept branch worktree-uncounted (its commits could not be counted");
		expect(text).not.toContain("Deleted branch");
		expect(text).toContain("Handoff: worktree-uncounted could not be counted against main");
		expect(text).not.toContain("git merge --no-ff");
		expect((await execP("git", ["branch"], { cwd: repo })).stdout).toContain("worktree-uncounted");
	});

	test("deletes a branch the base branch has since taken in", async () => {
		const repo = temps.track(await makeRepo("pi-wt-exit-merged-"));
		const harness = await bootWorktree(repo);
		await harness.action("enter", { name: "landed" });
		const dir = managedPath(repo, "landed");
		await commitIn(dir, "work.txt");
		// The base moves on and takes the branch with it, which is what a merge from another
		// checkout does: counting against the fork point would call this 1 commit of work
		// forever and never delete the branch.
		await execP("git", ["merge", "--no-ff", "-m", "land the work", "worktree-landed"], { cwd: repo });

		const result = await harness.action("exit", { remove: true });
		const text = result.content[0].text;

		expect(text).toContain("Deleted branch worktree-landed");
		expect(text).toContain("Handoff: worktree-landed is merged into main — nothing to merge.");
		expect((await execP("git", ["branch"], { cwd: repo })).stdout).not.toContain("worktree-landed");
	});

	test("deletes a branch the published trunk took in while the checkout's main is behind", async () => {
		const { repo, remote } = await makeRepoWithRemote();
		temps.track(repo);
		temps.track(remote);
		const harness = await bootWorktree(repo);
		await harness.action("enter", { name: "landed" });
		const dir = managedPath(repo, "landed");
		await commitIn(dir, "work.txt");
		// The landing, reproduced as `card land` does it: a `--no-ff` merge made in a detached arena cut
		// from `origin/main`, pushed. The checkout's own `main` never moves, which is the state that used
		// to make this branch read as unmerged.
		await gitOk(["switch", "--detach", "origin/main"], repo);
		await gitOk(["merge", "--no-ff", "-m", "land the work", "worktree-landed"], repo);
		await gitOk(["push", "-q", "origin", "HEAD:main"], repo);
		await gitOk(["switch", "main"], repo);

		const result = await harness.action("exit", { remove: true });
		const text = result.content[0].text;

		expect(text).toContain("Deleted branch worktree-landed");
		expect(text).toContain("Handoff: worktree-landed is merged into origin/main — nothing to merge.");
		expect((await execP("git", ["branch"], { cwd: repo })).stdout).not.toContain("worktree-landed");
		// The premise, restated: the checkout's own trunk is still behind the landing.
		expect((await execP("git", ["merge-base", "--is-ancestor", "origin/main", "main"], { cwd: repo })).code).not.toBe(
			0,
		);
	});

	test("names both refs when neither trunk contains the branch", async () => {
		const { repo, remote } = await makeRepoWithRemote();
		temps.track(repo);
		temps.track(remote);
		const harness = await bootWorktree(repo);
		await harness.action("enter", { name: "unpushed" });
		const dir = managedPath(repo, "unpushed");
		await commitIn(dir, "work.txt");

		const result = await harness.action("exit", { remove: true });
		const text = result.content[0].text;

		// The count is the published trunk's, and the sentence says so: unpublished is a different
		// repair from unfetched, and a reader has to be able to tell them apart.
		expect(text).toContain("Kept branch worktree-unpushed (1 commit(s) not merged into origin/main");
		expect(text).toContain("Handoff: worktree-unpushed is 1 commit ahead of origin/main.");
		// The sentence names the ref the verdict read; the command names the branch a person merges
		// into, because `git switch origin/main` is not a branch anyone lands on.
		expect(text).toContain("git switch main && git merge --no-ff worktree-unpushed");
		expect((await execP("git", ["branch"], { cwd: repo })).stdout).toContain("worktree-unpushed");
	});

	test("never deletes the trunk, even when it reads as contained in itself", async () => {
		const repo = temps.track(await makeRepo("pi-wt-exit-trunk-"));
		const harness = await bootWorktree(repo);
		// The one state where the branch an exit would delete is the trunk: a worktree attached to
		// `main`, which git only allows while the checkout itself sits on another branch. The count
		// against `main` is zero because a branch contains itself, so the guard is the whole refusal.
		await gitOk(["switch", "-c", "elsewhere"], repo);
		await gitOk(["worktree", "add", managedPath(repo, "trunk"), "main"], repo);
		await harness.action("enter", { path: managedPath(repo, "trunk") });

		const result = await harness.action("exit", { remove: true });
		const text = result.content[0].text;

		expect(text).toContain("Kept branch main: the trunk is never a deletion target");
		expect((await execP("git", ["branch"], { cwd: repo })).stdout).toContain("main");
	});

	test("keeps a worktree holding uncommitted files instead of discarding them", async () => {
		const repo = temps.track(await makeRepo("pi-wt-exit-dirty-"));
		const harness = await bootWorktree(repo);
		await harness.action("enter", { name: "dirty" });
		const dir = managedPath(repo, "dirty");
		writeFileSync(join(dir, "work.txt"), "x");

		const result = await harness.action("exit", { remove: true });
		const text = result.content[0].text;

		// `remove` says "take it away if nothing is lost". The file exists nowhere else, and one
		// tool call is not a person agreeing to lose it, so the tree and the file both stay.
		expect(text).toContain("Kept worktree");
		expect(text).toContain("it has 1 uncommitted file(s), which removal would discard");
		expect(existsSync(dir)).toBe(true);
		expect(existsSync(join(dir, "work.txt"))).toBe(true);
	});

	test("removes a dirty worktree when force says to, and names what it discarded", async () => {
		const repo = temps.track(await makeRepo("pi-wt-exit-force-"));
		const harness = await bootWorktree(repo);
		await harness.action("enter", { name: "forced" });
		const dir = managedPath(repo, "forced");
		writeFileSync(join(dir, "work.txt"), "x");

		const result = await harness.action("exit", { remove: true, force: true });
		const text = result.content[0].text;

		expect(text).toContain("Removed worktree");
		expect(text).toContain("discarding 1 uncommitted file(s)");
		expect(text).toContain("Kept branch worktree-forced");
		expect(existsSync(dir)).toBe(false);
	});

	test("reports an uncountable range as unknown rather than zero", async () => {
		const repo = temps.track(await makeRepo("pi-wt-exit-count-"));
		const dir = managedPath(repo, "counted");
		const pi = makeBareWorktreePi();

		expect(await commitsAhead(pi, repo, "no-such-ref")).toBeUndefined();

		await execP("git", ["worktree", "add", "-b", "worktree-counted", dir, "HEAD"], { cwd: repo });
		const inspected = await inspectWork(pi, dir, "no-such-ref", "worktree-counted");
		expect(inspected.ahead).toBeUndefined();
		expect(inspected.unverifiable).toBe(true);
		expect(inspected.hasWork).toBe(false);
	});
});
