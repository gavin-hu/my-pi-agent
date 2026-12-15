/**
 * The landing's order, its argv, and the two refusals a card's own record earns.
 *
 * Split from `verb.test.ts`, which owns the digest and the per-call loader: this suite is about
 * `land.ts` running, and every case hands {@link REAL_VERB} so the order is the only thing read.
 */

import { describe, expect, test } from "bun:test";
import { landCard } from "./land.ts";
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
	PUSH,
	REAL_VERB,
	REVIEWED,
	SUBJECT,
	TREE,
} from "../../../../../test/helpers/land-git.ts";

/** The sentence a refusal answers with, for the two cases that assert its words. */
function errorOf(result: { error: string } | object): string {
	return "error" in result ? result.error : "";
}

describe("the landing's order and its argv", () => {
	test("lands a reviewed card: fetch, the arena, the branch's tip, the merge, the proof and the push", async () => {
		const { git, answer } = landingWith(cleanLanding());
		const result = await answer;
		if ("error" in result) throw new Error(result.error);
		expect(result.merge).toBe(MERGE);
		// The push is the landing's: the answer names the ref that now carries the merge.
		expect(result.published).toBe("origin main");
		// And the branch it landed is gone, with `-d`: git's own merged-check is the proof nothing was lost.
		expect(result.branch).toBe("deleted the branch `worktree-one` it landed");
		expect(git.argv("branch")).toEqual([["branch", "-d", "worktree-one"]]);
		expect(result.rows).toEqual([{ path: "extensions/team/lead-gate.test.ts", added: 59, deleted: 0 }]);
		expect(git.calls.map((args) => args[0])).toEqual([
			"fetch",
			"rev-parse",
			"worktree",
			"worktree",
			"worktree",
			"rev-parse",
			"rev-parse",
			// The trunk the sign was cut from, asked before anything is merged: equal to the tip here, so the
			// merge changes nothing but the signed tree — and a base that moved refuses instead (#1658).
			"merge-base",
			"merge",
			"rev-parse",
			"merge-base",
			"diff",
			"push",
			// The branch the merge landed goes after the push and before the answer the close reads.
			"branch",
			"worktree",
			"worktree",
		]);
		// The first `merge-base` is the trunk against the sign, the second is the merge against the sign:
		// two questions about one commit, asked about different trees.
		expect(git.argv("merge-base")).toEqual([
			["merge-base", BASE, REVIEWED],
			["merge-base", "--is-ancestor", REVIEWED, MERGE],
		]);
		// The arena is a detached worktree at the fetched trunk, and it is removed on the way out.
		expect(git.argv("worktree")).toContainEqual(["worktree", "add", "--detach", ARENA, "origin/main"]);
		expect(git.argv("worktree")).toContainEqual(["worktree", "remove", "--force", ARENA]);
		// The merge is the card's subject over the tree the review named, and nothing else: no `add`, no
		// `commit`, and no file written between the two.
		expect(git.argv("merge")).toEqual([
			["merge", "--no-ff", "-m", "merge(team): land is a reviewed card's verb, not a mode exit (#856)", REVIEWED],
		]);
		expect(git.argv("add")).toEqual([]);
		expect(git.argv("commit")).toEqual([]);
		// The proof reads the merge against the commit it started from, and the push publishes it.
		expect(git.argv("diff")).toEqual([["diff", "--numstat", BASE, MERGE]]);
		expect(git.argv("push")).toEqual([PUSH]);
	});

	test("names the worktree cleanup when git refuses a checked-out branch", async () => {
		// The landing stands; the branch a worktree still holds is left alone with the two words that
		// free it, rather than git's raw refusal (#1805).
		const { answer } = landingWith(
			cleanLanding({
				branch: {
					code: 1,
					stderr: "error: cannot delete branch 'worktree-one' checked out at '/repo/.pi/worktrees/one'",
				},
			}),
		);
		const result = await answer;
		if ("error" in result) throw new Error(result.error);
		expect(result.branch).toBe(
			"left `worktree-one` alone — its worktree still holds it: `worktree enter /repo/.pi/worktrees/one`, then `worktree exit remove: true`",
		);
	});

	test("a moved branch keeps its own refusal, and nothing is merged", async () => {
		// The branch-tip refusal runs before the merge, so a holder hears what to act on rather than a
		// sentence about the tree they cannot change.
		const moved = await landingWith(cleanLanding({ "rev-parse worktree-one": { stdout: `${BRANCH}\n` } })).answer;
		expect(errorOf(moved)).toContain("the branch moved past the sign");
	});
});

describe("the trunk a merge lands onto", () => {
	/** A trunk that moved past the sign: the two lines part below the trunk's tip. */
	const PARTED = "6666666666666666666666666666666666666666";

	test("refuses a trunk that moved past the sign, and merges and publishes nothing", async () => {
		// jack's find on #1655: the arena is cut at the fetched trunk, so a branch two commits behind merged
		// to a tree no spot-check had read, and the door published it with proof rows and no reading (#1658).
		const { git, answer } = landingWith(cleanLanding({ [`merge-base ${BASE}`]: { stdout: `${PARTED}\n` } }));
		const error = errorOf(await answer);
		expect(error).toContain(`\`origin/main\` holds commits \`worktree-one\` does not`);
		expect(error).toContain(`only \`${REVIEWED.slice(0, 7)}\` was read`);
		// The sentence is the only instruction the seat gets, so it is the ceremony, in order and runnable.
		expect(error).toContain("merge `origin/main` into `worktree-one`, run `bun run check` on that merge");
		expect(error).toContain(`\`card resign 856\` and \`card present 856\``);
		expect(error).toContain("nothing was merged and nothing was pushed");
		// Nothing is merged onto an unread trunk, and nothing shared changes: the arena is the only tree.
		expect(git.argv("merge")).toEqual([]);
		expect(git.argv("diff")).toEqual([]);
		expect(git.argv("push")).toEqual([]);
		expect(git.argv("worktree")).toContainEqual(["worktree", "remove", "--force", ARENA]);
	});

	test("a trunk git will not place refuses too, because this is a gate and silence is not a pass", async () => {
		// The read that answers nothing is the one case a gate cannot treat as evidence: a landing whose
		// trunk cannot be placed might be publishing a merge nobody read, so it refuses in the same words.
		const { git, answer } = landingWith(
			cleanLanding({ [`merge-base ${BASE}`]: { code: 128, stderr: `bad object ${BASE}` } }),
		);
		expect(errorOf(await answer)).toContain("holds commits `worktree-one` does not");
		expect(git.argv("merge")).toEqual([]);
		expect(git.argv("push")).toEqual([]);
	});

	test("lands a sign whose trunk is the tip it was cut from", async () => {
		// The ordinary landing: the trunk is an ancestor of the sign, so the merge adds nothing but the
		// tree the gate read, and the whole argv is the one the landing always ran.
		const { git, answer } = landingWith(cleanLanding());
		expect(await answer).toMatchObject({ merge: MERGE });
		expect(git.argv("merge-base")[0]).toEqual(["merge-base", BASE, REVIEWED]);
	});
});

describe("the tree a sign names", () => {
	/** The sign a case hands in: the reviewed commit, its branch, and the tree the gate ran on. */
	const signed = (tree: string) => ({ sha: REVIEWED, branch: "worktree-one", tree });

	test("refuses a sign whose tree the commit does not carry, naming both oids", async () => {
		// #1320's belt: a record written against another tree is evidence about work that is not landing.
		const { git, answer } = landingFor(CARD, cleanLanding(), REAL_VERB, signed("7d1b7c0e"));
		const error = errorOf(await answer);
		expect(error).toContain("the sign names tree 7d1b7c0e");
		expect(error).toContain(`carries ${TREE.slice(0, 8)}`);
		expect(error).toContain("re-present at the tip that has the fix");
		// Nothing is merged under a sign the landing cannot reproduce.
		expect(git.argv("merge")).toEqual([]);
	});

	test("lands a sign whose tree the commit carries", async () => {
		const { answer } = landingFor(CARD, cleanLanding(), REAL_VERB, signed(TREE));
		expect(await answer).toMatchObject({ merge: MERGE });
	});

	test("lands a sign written before trees were recorded, because an absent fact binds nothing", async () => {
		// The compatibility promise, and the reason no read is made: a sign with no tree binds nothing.
		const older = landingWith(cleanLanding());
		expect(await older.answer).toMatchObject({ merge: MERGE });
		// The older sign costs no tree read: the comparison is the sign's, never the landing's own question.
		expect(older.git.calls.some((args) => args[0] === "rev-parse" && String(args[1]).endsWith("^{tree}"))).toBe(false);
	});

	test("a tree git will not name refuses nothing, so a broken read cannot stop a landing", async () => {
		// Exit 128 is the read every fact in verify.ts treats as an absence: the belt is silent, and the
		// landing runs the argv it always ran.
		const unreadable = cleanLanding({ [`rev-parse ${REVIEWED}^{tree}`]: { code: 128 } });
		const { answer } = landingFor(CARD, unreadable, REAL_VERB, signed(TREE));
		expect(await answer).toMatchObject({ merge: MERGE });
	});
});

describe("the record and the arena an attempt owns", () => {
	/** The arena one attempt removed, from the argv its own seam recorded. */
	function arenaRemovedBy(git: ReturnType<typeof fakeGit>): string | undefined {
		return git.argv("worktree").find((args) => args[1] === "remove")?.[3];
	}

	test("a fence that refuses after the merge leaves no record on the card", async () => {
		// The record is a claim about a landing, so it is written at the last moment it can still be
		// undone: a seat stolen between the merge and the push must leave the card exactly as it was.
		const git = fakeGit(cleanLanding());
		const written: string[] = [];
		const answer = await landCard({
			card: CARD,
			cwd: "/checkout",
			reviewed: { sha: REVIEWED, branch: "worktree-one" },
			run: git.run,
			verb: REAL_VERB,
			token: "attempt-one",
			record: async (subject) => {
				written.push(subject);
				return undefined;
			},
			fence: async () => "the seat is somebody else's",
		});
		expect(errorOf(answer)).toBe("the seat is somebody else's");
		expect(written).toEqual([]);
		expect(git.argv("push")).toEqual([]);
	});

	test("two attempts keep their own arena, even when the second opens while the first is mid-merge", async () => {
		// The steal the fence exists for: the first attempt has merged and not yet pushed when the second
		// runs. One arena path for the repository would let the second's arena destroy the first's, and the
		// first's `finally` destroy the second's — so each attempt is addressed by its own token.
		const first = fakeGit(cleanLanding());
		const second = fakeGit(cleanLanding());
		let release: (() => void) | undefined;
		const secondLanded = new Promise<void>((resolve) => {
			release = resolve;
		});
		const firstAnswer = landCard({
			card: CARD,
			cwd: "/checkout",
			reviewed: { sha: REVIEWED, branch: "worktree-one" },
			run: first.run,
			verb: REAL_VERB,
			token: "attempt-one",
			record: async () => undefined,
			fence: async () => {
				await secondLanded;
				return "the seat is somebody else's";
			},
		});
		const landedSecond = await landCard({
			card: CARD,
			cwd: "/checkout",
			reviewed: { sha: REVIEWED, branch: "worktree-one" },
			run: second.run,
			verb: REAL_VERB,
			token: "attempt-two",
			record: async () => undefined,
		});
		release?.();
		expect(errorOf(await firstAnswer)).toBe("the seat is somebody else's");
		expect(landedSecond).toMatchObject({ merge: MERGE });
		const one = arenaRemovedBy(first);
		const two = arenaRemovedBy(second);
		expect(one).toBeDefined();
		expect(two).toBeDefined();
		expect(one).not.toBe(two);
	});

	test("records the subject the merge carries", async () => {
		// The record is the words and the tree the landing was handed, and the words are the subject the
		// merge was made with: whatever else moves, the two cannot drift.
		const written: string[] = [];
		const answer = await landCard({
			card: CARD,
			cwd: "/checkout",
			reviewed: { sha: REVIEWED, branch: "worktree-one" },
			run: fakeGit(cleanLanding()).run,
			verb: REAL_VERB,
			token: "attempt-one",
			record: async (subject) => {
				written.push(subject);
				return undefined;
			},
		});
		expect(answer).toMatchObject({ merge: MERGE });
		expect(written).toEqual([SUBJECT]);
	});
});

describe("the scope a card names", () => {
	test("a card whose work is all `lib/` refuses before any git runs, naming the retitle", async () => {
		// #1028's landing, one door earlier: the area rung would answer `lib`, which is a module, and a
		// landed subject cannot be repaired — so nothing is fetched or merged.
		const { git, answer } = landingFor(LIB_CARD, cleanLanding());
		const result = await answer;
		expect(errorOf(result)).toContain("this card names no surface");
		expect(errorOf(result)).toContain("Retitle it");
		expect(errorOf(result)).toContain("`lib`");
		expect(git.calls).toEqual([]);
	});

	test("the same card with its surface in the title lands, under that scope", async () => {
		// The remedy the refusal prints, taken: `#868`'s rung names the surface, so the area rung is
		// never the answer.
		const title = "session-bus: a roster read of its own record";
		const { answer } = landingFor({ ...LIB_CARD, title }, cleanLanding());
		expect(await answer).toMatchObject({ subject: `merge(session-bus): a roster read of its own record (#857)` });
	});
});

describe("a seam that breaks", () => {
	test("is a failed command, and its message is the refusal's", async () => {
		// The `try`/`catch` that used to live in `callAt`, now the shared seam's: a runner that throws
		// is a failed fetch rather than a landing, and the sentence still quotes what broke.
		const result = await landCard({
			card: CARD,
			cwd: "/checkout",
			reviewed: { sha: REVIEWED, branch: "worktree-one" },
			run: async () => {
				throw new Error("timed out");
			},
			verb: REAL_VERB,
		});
		expect(errorOf(result)).toBe("could not fetch origin (timed out) — `/lead take` and land by hand.");
	});
});
