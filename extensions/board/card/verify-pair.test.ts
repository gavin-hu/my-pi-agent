/**
 * A stamp whose commit and tree disagree, and the present that refuses it (#1623).
 *
 * Every recorded run is one producer's: `verifySpotCheck` reads the tree's facts and hands them to the
 * record. What was missing is what a reader assumes of a `sha` and a `tree` that sit beside each other —
 * that the commit *is* the one naming that tree. It was not even read, let alone checked: a present
 * recorded `sha f5b393e74` (that day's `origin/main` tip) with `tree e963e5616` (the branch's), which no
 * commit can name, and five spot-checks refused the run before anyone could see the work.
 *
 * Two rules, and the cases are one each side of them: the pair is asked of git before it becomes
 * evidence, and the pair is read in **one** `rev-parse` so a ref cannot move between the two halves. The
 * fail-open edges are this file's own convention — a commit git will not resolve, or a record carrying
 * one half, refuses nothing.
 */

import { describe, expect, test } from "bun:test";
import { verifyCard } from "../../../test/helpers/fixtures/board-cards.ts";
import { treeOf, verifySpotCheck } from "./verify.ts";

/** The directory every case reads as: the answers are git's, not a real tree's. */
const CWD = "/repo/billing";

/** The contract's line, and the card whose promise it is. */
const VERIFY = "bun run check";
const CARD = verifyCard("1623", "board: a present refuses a stamp whose sha and tree disagree", VERIFY);

/** A spot-check's run: green, and with nothing to say. */
const GREEN = { exit: 0, output: "", killed: false };

/** The commit a tree is on, and that commit's own tree: two ids that belong to each other. */
const SHA = "a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1";
const TREE = "b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2";

/** A tree git placed, committed and clean: the shape every run needs before it starts. */
const placed = async () => ({ sha: SHA, tree: TREE, carries: true });

/** A `pi` whose git answers are the map: the joined args, then what git says. */
const piAnswering = (answers: Record<string, { stdout: string; code: number }>) => ({
	exec: async (_command: string, args: string[]) => ({
		...(answers[args.join(" ")] ?? { stdout: "", code: 128 }),
		stderr: "",
		killed: false,
		truncated: false,
	}),
});

describe("the pair a sign records", () => {
	test("refuses a commit that does not name the recorded tree, and names both", () => {
		// The whole point: a reader told only "the sha names another tree" cannot tell a stale stamp from a
		// moved branch, and those have different fixes. Both trees, and the commit, are in the sentence.
		const other = "cccccccccccccccccccccccccccccccccccccccc";
		return verifySpotCheck(
			CARD,
			CWD,
			async () => GREEN,
			() => 900,
			placed,
			{
				treeOfSha: async () => other,
			},
		).then((answer) => {
			const sentence = (answer as { error: string }).error;
			expect(sentence).toContain("records tree");
			expect(sentence).toContain(TREE.slice(0, 7));
			expect(sentence).toContain(SHA.slice(0, 7));
			expect(sentence).toContain(other.slice(0, 7));
			expect(sentence).toContain("re-present");
			expect(answer).not.toHaveProperty("verified");
		});
	});

	test("signs a pair that agrees, with a record unchanged by the check", async () => {
		const answer = await verifySpotCheck(
			CARD,
			CWD,
			async () => GREEN,
			() => 900,
			placed,
			{
				treeOfSha: async () => TREE,
			},
		);
		expect(answer).toMatchObject({ verified: { sha: SHA, tree: TREE, root: CWD, exit: 0 } });
		// The check adds no field: the record is the one this door wrote before #1623.
		expect(Object.keys((answer as { verified: object }).verified).sort()).toEqual(
			["at", "cmd", "exit", "root", "sha", "subject", "tree"].sort(),
		);
	});

	test("asks nothing of a commit git will not name, and signs as before", async () => {
		// The fail-open edge, and this module's rule for every unproved fact: a read that failed is a
		// silence, never a refusal.
		const answer = await verifySpotCheck(
			CARD,
			CWD,
			async () => GREEN,
			() => 900,
			placed,
			{
				treeOfSha: async () => undefined,
			},
		);
		expect(answer).toHaveProperty("verified");
	});

	test("does not compare a record carrying one half, since it was never asked for one", async () => {
		let asked = 0;
		const half = async () => ({ sha: SHA, carries: true });
		const answer = await verifySpotCheck(
			CARD,
			CWD,
			async () => GREEN,
			() => 900,
			half,
			{
				treeOfSha: async () => {
					asked += 1;
					return "cccccccccccccccccccccccccccccccccccccccc";
				},
			},
		);
		expect(asked).toBe(0);
		expect(answer).toHaveProperty("verified");
	});

	test("holds a cited run to the same pair rule, because a citation is trusted without re-reading", async () => {
		// The reuse path returns a run this board recorded earlier. If its pair contradicts itself the
		// citation spreads the defect rather than repeating the check, so the rule is asked of it too.
		const recorded = [{ card: "7", run: { cmd: VERIFY, exit: 0, at: 1234, sha: SHA, tree: TREE } }];
		const answer = await verifySpotCheck(
			CARD,
			CWD,
			async () => GREEN,
			() => 900,
			placed,
			{
				recorded,
				treeOfSha: async () => "cccccccccccccccccccccccccccccccccccccccc",
			},
		);
		expect((answer as { error: string }).error).toContain("records tree");
	});
});

describe("the pair is read in one answer", () => {
	test("asks git for HEAD and its tree together, so a ref cannot move between the halves", async () => {
		// The cause of the stamp nobody could sign: two `rev-parse` calls run in parallel let a ref move
		// between them, and the record then names a commit taken before the move with a tree taken after.
		// The answers here hold **only** the combined call, so a reader that still asked twice answers
		// nothing at all and this case reds.
		const pi = piAnswering({
			"rev-parse HEAD HEAD^{tree}": { stdout: `${SHA}\n${TREE}\n`, code: 0 },
			"rev-parse --abbrev-ref HEAD": { stdout: "worktree-x\n", code: 0 },
		});
		expect(await treeOf(pi)(CWD)).toMatchObject({ sha: SHA, tree: TREE, branch: "worktree-x" });
	});

	test("a worktree one commit behind main records its own commit, not the base's", async () => {
		// The trigger as a case: the refused present ran while `origin/main` was ahead of the branch, and
		// the record took the base's tip. Being behind is a fact of its own (`behind`), never the commit.
		const base = "d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3d3";
		const pi = piAnswering({
			"rev-parse HEAD HEAD^{tree}": { stdout: `${SHA}\n${TREE}\n`, code: 0 },
			"symbolic-ref --quiet --short refs/remotes/origin/HEAD": { stdout: "origin/main\n", code: 0 },
			"rev-parse --verify --quiet origin/main": { stdout: "", code: 0 },
			"merge-base --is-ancestor origin/main HEAD": { stdout: "", code: 1 },
			"rev-parse origin/main": { stdout: `${base}\n`, code: 0 },
		});
		const facts = await treeOf(pi)(CWD);
		expect(facts).toMatchObject({ sha: SHA, tree: TREE, behind: { base: "origin/main", sha: base } });
	});
});
