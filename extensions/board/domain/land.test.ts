/**
 * The landing's order, its argv, and the two refusals a card's own record earns.
 *
 * Split from `verb.test.ts`, which owns the digest and the per-call loader: this suite is about
 * `land.ts` running, and every case hands {@link REAL_VERB} so the order is the only thing read.
 */

import { describe, expect, test } from "bun:test";
import {
	BASE,
	BRANCH,
	CARD,
	cleanLanding,
	landingFor,
	landingWith,
	LIB_CARD,
	MERGE,
	REAL_VERB,
	REVIEWED,
	TREE,
} from "../../../test/helpers/land-git.ts";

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
		expect(result.rows).toEqual([{ path: "extensions/board/lead-gate.test.ts", added: 59, deleted: 0 }]);
		expect(git.calls.map((args) => args[0])).toEqual([
			"fetch",
			"rev-parse",
			"worktree",
			"worktree",
			"worktree",
			"rev-parse",
			"rev-parse",
			"merge",
			"rev-parse",
			"merge-base",
			"diff",
			"push",
			"worktree",
			"worktree",
		]);
		// The arena is a detached worktree at the fetched trunk, and it is removed on the way out.
		expect(git.argv("worktree")).toContainEqual(["worktree", "add", "--detach", "/repo/.pi/landing", "origin/main"]);
		expect(git.argv("worktree")).toContainEqual(["worktree", "remove", "--force", "/repo/.pi/landing"]);
		// The merge is the card's subject over the tree the review named, and nothing else: no `add`, no
		// `commit`, and no file written between the two.
		expect(git.argv("merge")).toEqual([
			["merge", "--no-ff", "-m", "merge(board): land is a reviewed card's verb, not a mode exit (#856)", REVIEWED],
		]);
		expect(git.argv("add")).toEqual([]);
		expect(git.argv("commit")).toEqual([]);
		// The proof reads the merge against the commit it started from, and the push publishes it.
		expect(git.argv("diff")).toEqual([["diff", "--numstat", BASE, MERGE]]);
		expect(git.argv("push")).toEqual([["push", "origin", "HEAD:main"]]);
	});

	test("a moved branch keeps its own refusal, and nothing is merged", async () => {
		// The branch-tip refusal runs before the merge, so a holder hears what to act on rather than a
		// sentence about the tree they cannot change.
		const moved = await landingWith(cleanLanding({ "rev-parse worktree-one": { stdout: `${BRANCH}\n` } })).answer;
		expect(errorOf(moved)).toContain("the branch moved past the sign");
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
