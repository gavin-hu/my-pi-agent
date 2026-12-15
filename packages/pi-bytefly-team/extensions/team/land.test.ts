/**
 * The landing verb: the arena's argv, the proof it refuses on, and the push that publishes it.
 *
 * The seam is a fake `RunGit`, so every case is a script of git's answers rather than a repository:
 * what is pinned here is the order the commands run in, the exact argv of the three that touch work
 * (`worktree add --detach`, `merge --no-ff`, `push`), and that no failure before the push leaves
 * anything shared changed. The door's gates and the close are `land-door.test.ts`'s.
 */

import { describe, expect, test } from "bun:test";
import { landCard } from "./card/land.ts";
import { type LandRow, parseNumstat } from "./card/git-call.ts";
import {
	ARENA,
	BASE,
	BRANCH,
	CARD,
	cleanLanding,
	fakeGit,
	landingFor,
	landingWith,
	LIB_CARD,
	MERGE,
	REAL_VERB,
	REVIEWED,
	SUBJECT,
	PUSH,
	TOKEN,
} from "../../../../test/helpers/land-git.ts";

describe("landCard — every refusal, and what it leaves behind", () => {
	test("refuses a fetch it could not make, before anything is read", async () => {
		const { git, answer } = landingWith(
			cleanLanding({ fetch: { code: 128, stderr: "Permission denied (publickey)" } }),
		);
		expect(await answer).toEqual({
			error: "could not fetch origin (Permission denied (publickey)) — `/lead take` and land by hand.",
		});
		expect(git.calls.map((args) => args[0])).toEqual(["fetch"]);
	});

	test("refuses a branch that moved past the sign, before any merge", async () => {
		const { git, answer } = landingWith(cleanLanding({ "rev-parse worktree-one": { stdout: `${BRANCH}\n` } }));
		// Read before any matcher touches it: `toMatchObject` rewrites the plain value it matched, so a
		// second assertion on a re-awaited answer would be reading the first expectation's matcher.
		const said = await answer;
		const text = typeof said === "object" && said !== null && "error" in said ? String(said.error) : "";
		expect(text).toContain("the branch moved past the sign");
		// The door, not just the fact: `resign` is the one call that drops the review and keeps the
		// contract and the approval, and a presentation then signs the tip (#1258).
		expect(text).toContain("`card resign " + CARD.id + "`");
		expect(text).toContain("`card present " + CARD.id + "`");
		expect(text).toContain("drops the spot-check and keeps the contract and its approval");
		// The signed tree is the branch, not merely an ancestor of it: nothing is merged, and the arena
		// is removed on the way out.
		expect(git.argv("merge")).toEqual([]);
		expect(git.argv("worktree")).toContainEqual(["worktree", "remove", "--force", ARENA]);
	});

	test("leaves a branch another checkout still holds, and names the worktree repair", async () => {
		// The ordinary answer when a card is landed from its own worktree: git refuses, the merge is
		// already published, and the landing is a success with a sentence naming the two words that
		// free the branch (#1805).
		const { git, answer } = landingWith(
			cleanLanding({
				branch: {
					code: 1,
					stderr: "error: cannot delete branch 'worktree-one' checked out at '/repo/.pi/worktrees/one'",
				},
			}),
		);
		const landed = await answer;
		if ("error" in landed) throw new Error(landed.error);
		expect(landed.branch).toBe(
			"left `worktree-one` alone — its worktree still holds it: `worktree enter /repo/.pi/worktrees/one`, then `worktree exit remove: true`",
		);
		expect(git.argv("branch")).toEqual([["branch", "-d", "worktree-one"]]);
		// `-d` and nothing else: no force reaches a branch ref, in this or any other command.
		expect(git.argv("branch").some((args) => args.includes("-D") || args.includes("--force"))).toBe(false);
	});

	test("names the repair for a double-quoted worktree path too", async () => {
		const { answer } = landingWith(
			cleanLanding({
				branch: {
					code: 1,
					stderr: 'error: cannot delete branch \'worktree-one\' checked out at "/repo/.pi/worktrees/one"',
				},
			}),
		);
		const landed = await answer;
		if ("error" in landed) throw new Error(landed.error);
		expect(landed.branch).toBe(
			"left `worktree-one` alone — its worktree still holds it: `worktree enter /repo/.pi/worktrees/one`, then `worktree exit remove: true`",
		);
	});

	test("leaves a branch git cannot see as merged, and still reports the landing", async () => {
		const { answer } = landingWith(
			cleanLanding({ branch: { code: 1, stderr: "error: the branch 'worktree-one' is not fully merged" } }),
		);
		const landed = await answer;
		if ("error" in landed) throw new Error(landed.error);
		expect(landed.branch).toBe("left `worktree-one` alone (error: the branch 'worktree-one' is not fully merged)");
		expect(landed.published).toBe("origin main");
	});

	test("never asks git to delete the trunk a landing publishes", async () => {
		// A card whose spot-check ran on `main` — the hand-landing's shape — must not turn the one ref
		// every landing publishes into a deletion target.
		const { git, answer } = landingFor(
			CARD,
			cleanLanding({ "rev-parse main": { stdout: `${REVIEWED}\n` } }),
			REAL_VERB,
			{ sha: REVIEWED, branch: "main" },
		);
		const landed = await answer;
		if ("error" in landed) throw new Error(landed.error);
		expect(landed.branch).toBe("left `main` alone: a landing publishes it");
		expect(git.argv("branch")).toEqual([]);
	});

	test("aborts a conflicting merge and says the branch is untouched", async () => {
		const { git, answer } = landingWith(cleanLanding({ merge: { code: 1, stdout: "CONFLICT (content): own.ts" } }));
		expect(await answer).toMatchObject({ error: expect.stringContaining("the branch is untouched") });
		expect(git.calls).toContainEqual(["merge", "--abort"]);
		expect(git.argv("reset")).toEqual([]);
	});

	test("discards a merge whose sha it cannot read, and never with --hard", async () => {
		// The merge is private to the arena, so the failure is a discarded tree rather than a shared
		// checkout to put back: no `reset`, and certainly no `--hard`.
		const { git, answer } = landingWith(
			cleanLanding({ "rev-parse HEAD": [{ stdout: `${BASE}\n` }, { code: 128, stderr: "bad revision" }] }),
		);
		expect(await answer).toMatchObject({ error: expect.stringContaining("the merge was discarded") });
		expect(git.argv("reset")).toEqual([]);
		expect(git.calls.some((args) => args.includes("--hard"))).toBe(false);
		expect(git.argv("worktree")).toContainEqual(["worktree", "remove", "--force", ARENA]);
	});

	test("discards a merge that does not carry the signed tree", async () => {
		const { git, answer } = landingWith(cleanLanding({ "merge-base --is-ancestor": { code: 1 } }));
		expect(await answer).toMatchObject({ error: expect.stringContaining("does not carry the signed tree") });
		expect(git.argv("reset")).toEqual([]);
		expect(git.argv("worktree")).toContainEqual(["worktree", "remove", "--force", ARENA]);
	});

	test("lands the merge and publishes it, from a detached arena at the fetched trunk", async () => {
		const { git, answer } = landingWith(cleanLanding());
		const landed = await answer;
		if ("error" in landed) throw new Error(landed.error);
		expect(landed).toMatchObject({ merge: MERGE, published: "origin main" });
		expect(git.argv("worktree")).toContainEqual(["worktree", "add", "--detach", ARENA, "origin/main"]);
		expect(git.argv("push")).toEqual([PUSH]);
		expect(git.argv("worktree")).toContainEqual(["worktree", "remove", "--force", ARENA]);
	});

	test("a moved remote rejects the push and leaves nothing shared changed", async () => {
		const { git, answer } = landingWith(
			cleanLanding({ push: { code: 1, stderr: "! [rejected] main -> main (fetch first)" } }),
		);
		const said = await answer;
		const text = "error" in said ? said.error : "";
		expect(text).toContain("the push to origin main was refused");
		expect(text).toContain("nothing shared changed");
		expect(git.argv("worktree")).toContainEqual(["worktree", "remove", "--force", ARENA]);
	});

	test("records the subject before the push, so a dead process leaves the words and a refusal writes none", async () => {
		const git = fakeGit(cleanLanding());
		const subjects: string[] = [];
		const answer = await landCard({
			card: CARD,
			cwd: "/checkout",
			reviewed: { sha: REVIEWED, branch: "worktree-one" },
			run: git.run,
			verb: REAL_VERB,
			token: TOKEN,
			record: async (subject) => {
				// The record is taken against a merge that is already made and a push nobody has shared yet: the
				// only instant at which it cannot outlive nothing and cannot precede a refusal.
				expect(git.argv("merge")).toHaveLength(1);
				expect(git.argv("push")).toEqual([]);
				subjects.push(subject);
				return undefined;
			},
		});
		expect("error" in answer ? answer.error : "").toBe("");
		expect(subjects).toEqual([SUBJECT]);
	});

	test("fences the push: a seat that moved refuses before anything is published", async () => {
		const git = fakeGit(cleanLanding());
		const answer = await landCard({
			card: CARD,
			cwd: "/checkout",
			reviewed: { sha: REVIEWED, branch: "worktree-one" },
			run: git.run,
			verb: REAL_VERB,
			token: TOKEN,
			fence: async () => "the seat is somebody else's",
		});
		expect(answer).toMatchObject({ error: "the seat is somebody else's" });
		expect(git.argv("push")).toEqual([]);
		expect(git.argv("worktree")).toContainEqual(["worktree", "remove", "--force", ARENA]);
	});

	test("resumes a landing already published: no arena, no merge, no push", async () => {
		// The retry after a crash between the push and the close: the chain names the merge, so the
		// second call is the close rather than a second merge of the same tree.
		const git = fakeGit(cleanLanding());
		const answer = await landCard({
			card: CARD,
			cwd: "/checkout",
			reviewed: { sha: REVIEWED, branch: "worktree-one" },
			run: git.run,
			verb: REAL_VERB,
			token: TOKEN,
			resume: async () => ({ merge: MERGE, subject: SUBJECT }),
		});
		expect(answer).toMatchObject({ merge: MERGE, subject: SUBJECT, resumed: true, published: "origin main" });
		// The push happened in the process that died, so the branch is still there and is owed the same
		// clear: the retry is the close, and the ref does not outlive it.
		expect(answer).toMatchObject({ branch: "deleted the branch `worktree-one` it landed" });
		expect(git.calls.map((args) => args[0])).toEqual(["fetch", "branch"]);
	});

	test("a retry before the push re-merges and publishes", async () => {
		// The other half of the crash: the record is on the card but the trunk does not carry the merge,
		// so the retry takes the whole path and the answer is a fresh landing.
		const git = fakeGit(cleanLanding());
		const answer = await landCard({
			card: CARD,
			cwd: "/checkout",
			reviewed: { sha: REVIEWED, branch: "worktree-one" },
			run: git.run,
			verb: REAL_VERB,
			token: TOKEN,
			resume: async () => undefined,
		});
		expect("resumed" in answer).toBe(false);
		expect(git.argv("worktree")).toContainEqual(["worktree", "add", "--detach", ARENA, "origin/main"]);
		expect(git.argv("push")).toEqual([PUSH]);
	});

	test("a resume read that failed refuses without opening an arena", async () => {
		// A chain that could not be read is not evidence that the merge is absent: the retry refuses
		// rather than risking a second landing of a tree the trunk may already carry.
		const git = fakeGit(cleanLanding());
		const answer = await landCard({
			card: CARD,
			cwd: "/checkout",
			reviewed: { sha: REVIEWED, branch: "worktree-one" },
			run: git.run,
			verb: REAL_VERB,
			token: TOKEN,
			resume: async () => ({ error: "the landing read failed: the chain could not be read" }),
		});
		expect(answer).toMatchObject({ error: "the landing read failed: the chain could not be read" });
		expect(git.argv("worktree")).toEqual([]);
	});
});

describe("the phases a landing states", () => {
	/** A clean landing, and the git verbs that had run each time a phase was announced. */
	async function phasesOf(script = cleanLanding(), card = CARD) {
		const git = fakeGit(script);
		const seen: Array<{ phase: string; calls: string[] }> = [];
		const answer = await landCard({
			card,
			cwd: "/checkout",
			reviewed: { sha: REVIEWED, branch: "worktree-one" },
			run: git.run,
			verb: REAL_VERB,
			token: TOKEN,
			phase: (phase) => seen.push({ phase, calls: git.calls.map((args) => args[0] ?? "") }),
		});
		return { git, answer, seen };
	}

	test("states the verb's own four, each before the command it names", async () => {
		const { seen } = await phasesOf();
		expect(seen.map((entry) => entry.phase)).toEqual(["fetch", "arena", "merge", "push"]);
		// Nothing had run when the fetch was announced, and each later phase is announced after the command
		// that reached it and before the one it names — the order a reader watching the line infers.
		expect(seen[0]?.calls).toEqual([]);
		expect(seen[1]?.calls).toContain("worktree");
		expect(seen[1]?.calls).not.toContain("merge");
		expect(seen[2]?.calls).not.toContain("merge");
		expect(seen[3]?.calls).toContain("merge");
		expect(seen[3]?.calls).not.toContain("push");
	});

	test("states nothing for a refusal the verb can answer before the fetch", async () => {
		// A card whose paths name no surface is refused before its first command, so no phase fires and a
		// caller drawing the phases paints nothing at all — the defect the old toast shipped (#1769).
		const { seen, git } = await phasesOf(cleanLanding(), LIB_CARD);
		expect(seen).toEqual([]);
		expect(git.calls).toEqual([]);
	});

	test("names only the phases it reached when a refusal stops it half way", async () => {
		const { seen } = await phasesOf(cleanLanding({ "rev-parse worktree-one": { stdout: `${BRANCH}\n` } }));
		// The branch moved past the sign: the arena was opened and the branch read, and no merge ran.
		expect(seen.map((entry) => entry.phase)).toEqual(["fetch", "arena"]);
	});
});

describe("parseNumstat", () => {
	test("reads a binary file's dashes as zero rather than a count", () => {
		const rows: LandRow[] = parseNumstat("-\t-\tassets/logo.png\n3\t1\tlib/a.ts\n");
		expect(rows).toEqual([
			{ path: "assets/logo.png", added: 0, deleted: 0 },
			{ path: "lib/a.ts", added: 3, deleted: 1 },
		]);
	});
});
