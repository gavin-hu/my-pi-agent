/**
 * The tree a spot-check runs in: the commit, the branch, which tree of the repository it is, and
 * whether it carries work of its own.
 *
 * `treeOf` is the production reader both review doors hand to `spotCheck`, so its cases drive the
 * git answers a real tree gives — including the one the gate refuses on: a HEAD already in the base.
 */

import { describe, expect, test } from "bun:test";
import { win32 } from "node:path";
import { verifyCard } from "../../../test/helpers/fixtures/board-cards.ts";
import { treeOf, verifySpotCheck } from "./verify.ts";

/** The directory every case reads as: the answers are git's, not a real tree's. */
const CWD = "/repo/billing";

/** The ref git names for the repository's default branch, and the two questions asked about it. */
const HEAD_REF = "symbolic-ref --quiet --short refs/remotes/origin/HEAD";
const EXISTS = "rev-parse --verify --quiet origin/main";
const TIP = "rev-parse origin/main";
const ANCESTOR = "merge-base --is-ancestor origin/main HEAD";
/** The trial merge `clean` is read from: the base's tip against this tree, writing nothing. */
const TRIAL = "merge-tree --write-tree 20fdf9c7 HEAD";
/**
 * The two facts #1320 adds, read as **one** answer (#1623): a commit and its own tree come from a single
 * `rev-parse`, because two calls run in parallel let a ref move between them and the record then names a
 * commit it took before the move with a tree it took after.
 */
const SNAPSHOT = "rev-parse HEAD HEAD^{tree}";
const STATUS = "-c core.quotePath=false status --porcelain";

/** A `pi` whose git answers are the map: the joined args, then what git says. */
const piAnswering = (answers: Record<string, { stdout: string; code: number }>) => ({
	exec: async (_command: string, args: string[]) => ({
		...(answers[args.join(" ")] ?? { stdout: "", code: 128 }),
		stderr: "",
		killed: false,
		truncated: false,
	}),
});

describe("treeOf", () => {
	test("names the checkout, its branch, and the commit when git answers", async () => {
		const pi = piAnswering({
			[SNAPSHOT]: { stdout: "1d3a8ce3\n7d1b7c0e\n", code: 0 },
			"rev-parse --abbrev-ref HEAD": { stdout: "main\n", code: 0 },
			"rev-parse --path-format=absolute --git-common-dir": { stdout: `${CWD}/.git\n`, code: 0 },
		});
		expect(await treeOf(pi)(CWD)).toEqual({ sha: "1d3a8ce3", tree: "7d1b7c0e", branch: "main", checkout: true });
	});

	test("a forward-slash git path and a backslashed cwd name one tree", async () => {
		// Git for Windows prints `--git-common-dir` with forward slashes while a cwd arrives native, so
		// `dirname` keeps one separator and `resolve` answers the other: the checkout was never named
		// there at all. No Windows machine runs this, so the case hands in `win32`'s own two functions.
		const pi = piAnswering({
			[SNAPSHOT]: { stdout: "1d3a8ce3\n7d1b7c0e\n", code: 0 },
			"rev-parse --abbrev-ref HEAD": { stdout: "main\n", code: 0 },
			"rev-parse --path-format=absolute --git-common-dir": { stdout: "D:/a/x/.git\n", code: 0 },
		});
		expect(await treeOf(pi, win32)("D:\\a\\x")).toEqual({
			sha: "1d3a8ce3",
			tree: "7d1b7c0e",
			branch: "main",
			checkout: true,
		});
	});

	test("a worktree is the same git directory under another root, so it is no checkout", async () => {
		// The whole derivation: every tree of one repository shares the git directory, and only the
		// checkout sits where that directory's parent is the root itself.
		const worktree = `${CWD}/.pi/worktrees/x`;
		const pi = piAnswering({
			[SNAPSHOT]: { stdout: "6c1e9a02\n9e9e9e9e\n", code: 0 },
			"rev-parse --abbrev-ref HEAD": { stdout: "worktree-x\n", code: 0 },
			"rev-parse --path-format=absolute --git-common-dir": { stdout: `${CWD}/.git\n`, code: 0 },
		});
		expect(await treeOf(pi)(worktree)).toEqual({ sha: "6c1e9a02", tree: "9e9e9e9e", branch: "worktree-x" });
	});

	test("asks the base once, and says whether the tree carries anything of its own", async () => {
		const pi = (code: number) =>
			piAnswering({
				[SNAPSHOT]: { stdout: "6c1e9a02\n9e9e9e9e\n", code: 0 },
				"rev-parse --abbrev-ref HEAD": { stdout: "worktree-x\n", code: 0 },
				"symbolic-ref --quiet --short refs/remotes/origin/HEAD": { stdout: "origin/main\n", code: 0 },
				"merge-base --is-ancestor HEAD main": { stdout: "", code },
			});
		expect(await treeOf(pi(1))(CWD)).toMatchObject({ carries: true, base: "main" });
		// Already in the base: the tree is main, whatever branch it has checked out.
		expect(await treeOf(pi(0))(CWD)).toMatchObject({ carries: false, base: "main" });
		// A read that failed answers nothing, and nothing is refused on a guess.
		expect((await treeOf(pi(128))(CWD)).carries).toBeUndefined();
	});

	test("says which base has moved, when the tree does not already contain its tip", async () => {
		// The review's own warning: a branch cut before a landing signs a tree the merge will not reproduce.
		const behind = (code: number) =>
			piAnswering({
				[HEAD_REF]: { stdout: "origin/main\n", code: 0 },
				[EXISTS]: { stdout: "", code: 0 },
				[TIP]: { stdout: "20fdf9c7\n", code: 0 },
				[ANCESTOR]: { stdout: "", code },
			});
		expect((await treeOf(behind(1))(CWD)).behind).toEqual({ base: "origin/main", sha: "20fdf9c7" });
		// Already in the tree, and a read that failed: both answer nothing rather than inventing a sync.
		expect((await treeOf(behind(0))(CWD)).behind).toBeUndefined();
		expect((await treeOf(behind(128))(CWD)).behind).toBeUndefined();
	});

	test("tries the merge it would land, and says only what git proved", async () => {
		// The fact that makes a sync after the sign pointless (card #1073): the landing merges these two
		// trees with `--no-ff`, so a clean trial is the reconciliation a holder would otherwise fetch.
		const trial = (code: number) =>
			piAnswering({
				[HEAD_REF]: { stdout: "origin/main\n", code: 0 },
				[EXISTS]: { stdout: "", code: 0 },
				[TIP]: { stdout: "20fdf9c7\n", code: 0 },
				[ANCESTOR]: { stdout: "", code: 1 },
				[TRIAL]: { stdout: "", code },
			});
		expect((await treeOf(trial(0))(CWD)).clean).toBe(true);
		expect((await treeOf(trial(1))(CWD)).clean).toBe(false);
		// An older git without `--write-tree`, or a read that failed, is a silence and never a clean merge.
		expect((await treeOf(trial(129))(CWD)).clean).toBeUndefined();
		// A tree that already contains the base has no merge to try, so no answer to record.
		const synced = piAnswering({
			[HEAD_REF]: { stdout: "origin/main\n", code: 0 },
			[EXISTS]: { stdout: "", code: 0 },
			[TIP]: { stdout: "20fdf9c7\n", code: 0 },
			[ANCESTOR]: { stdout: "", code: 0 },
			[TRIAL]: { stdout: "", code: 0 },
		});
		const facts = await treeOf(synced)(CWD);
		expect(facts.behind).toBeUndefined();
		expect(facts.clean).toBeUndefined();
	});

	test("asks per read, so the sign after a sync says nothing", async () => {
		const answers: Record<string, { stdout: string; code: number }> = {
			[HEAD_REF]: { stdout: "origin/main\n", code: 0 },
			[EXISTS]: { stdout: "", code: 0 },
			[TIP]: { stdout: "20fdf9c7\n", code: 0 },
			[ANCESTOR]: { stdout: "", code: 1 },
		};
		const read = treeOf(piAnswering(answers));
		expect((await read(CWD)).behind).toEqual({ base: "origin/main", sha: "20fdf9c7" });
		// The sync: the same reader, asked again, and the warning is gone — the answer is a fact about now.
		answers[ANCESTOR] = { stdout: "", code: 0 };
		expect((await read(CWD)).behind).toBeUndefined();
	});

	test("a detached HEAD is a commit with no branch, and a repository git cannot name is neither", async () => {
		const detached = piAnswering({
			[SNAPSHOT]: { stdout: "1d3a8ce3\n7d1b7c0e\n", code: 0 },
			"rev-parse --abbrev-ref HEAD": { stdout: "HEAD\n", code: 0 },
		});
		expect(await treeOf(detached)(CWD)).toEqual({ sha: "1d3a8ce3", tree: "7d1b7c0e" });
		// Nothing answers: the record keeps the run and claims no tree, rather than guessing one.
		expect(await treeOf(piAnswering({}))(CWD)).toEqual({});
	});
});

/**
 * The work a tree holds uncommitted, and the present it refuses (#1320).
 *
 * A sha names a commit and says nothing about the tree beside it: `38eaf6c7e` and `38eaf6c7e` plus one
 * uncommitted row are one commit and were not one test, which is how #1280's gate went green on a tree
 * that landed red. The two git answers are one fact here — a read that failed and a clean tree both
 * record nothing — so the cases drive both, and the refusals in the words a reader meets them.
 */
describe("the work a tree holds uncommitted", () => {
	test("names the commit's tree, and records nothing for a clean status", async () => {
		const pi = piAnswering({
			[SNAPSHOT]: { stdout: "1d3a8ce3\n7d1b7c0e\n", code: 0 },
			[STATUS]: { stdout: "", code: 0 },
		});
		expect(await treeOf(pi)(CWD)).toEqual({ sha: "1d3a8ce3", tree: "7d1b7c0e" });
	});

	test("names the paths a dirty status reported, and a rename's new name", async () => {
		const pi = piAnswering({
			"rev-parse HEAD": { stdout: "1d3a8ce3\n", code: 0 },
			[STATUS]: { stdout: " M test/extension-docs.test.ts\nR  lib/old.ts -> lib/new.ts\n?? notes/\n", code: 0 },
		});
		expect((await treeOf(pi)(CWD)).dirty).toEqual(["test/extension-docs.test.ts", "lib/new.ts", "notes/"]);
	});

	test("a status git will not answer is a silence, never a clean tree", async () => {
		// The dangerous half of the fix: a failed read and a clean tree both hand back an empty string, so a
		// reader that trims stdout reads a broken git as clean — and every present then passes silently. The
		// default answer here is exit 128, so both facts are absences rather than an empty status.
		const facts = await treeOf(piAnswering({}))(CWD);
		expect(facts.dirty).toBeUndefined();
		expect(facts.tree).toBeUndefined();
	});
});

/** The gate's own answer for the two cases that never reach it: this repository keeps both files. */
const NO_GATES = {};

/** A spot-check's run, as the seam hands it back: green, and with nothing to say. */
const GREEN = { exit: 0, output: "", killed: false };

describe("a present on a tree holding uncommitted work", () => {
	const card = verifyCard("1320", "board: a present records the tree its gate ran on", "bun run check");

	test("refuses before anything runs, naming the path and the two ways out", async () => {
		const attempted: string[] = [];
		const answer = await verifySpotCheck(
			card,
			CWD,
			async (command) => {
				attempted.push(command);
				return GREEN;
			},
			() => 900,
			async () => ({ sha: "38eaf6c7e", tree: "7d1b7c0e", carries: true, dirty: ["test/extension-docs.test.ts"] }),
			NO_GATES,
		);
		const sentence = (answer as { error: string }).error;
		// Neither the gate nor the card's line starts: a tree that cannot be signed costs no run.
		expect(attempted).toEqual([]);
		for (const part of ["38eaf6c7", "1 uncommitted change", "test/extension-docs.test.ts", "tree that lands"]) {
			expect(sentence, part).toContain(part);
		}
		expect(sentence).toContain("commit the work or revert it");
	});

	test("refuses the tree its own run dirtied, which the first read could not see", async () => {
		// The pre-run read is clean and the run leaves a change behind: the sign would attest a tree nobody
		// tested, so the refusal is on the facts the record would carry, not only on the ones it read first.
		let reads = 0;
		const answer = await verifySpotCheck(
			card,
			CWD,
			async () => GREEN,
			() => 900,
			async () => ({
				sha: "38eaf6c7e",
				tree: "7d1b7c0e",
				carries: true,
				...(reads++ === 0 ? {} : { dirty: ["src/billing.ts"] }),
			}),
			NO_GATES,
		);
		expect((answer as { error: string }).error).toContain("src/billing.ts");
	});

	test("summarises past five paths by the directory they share, never a clipped name", async () => {
		const dirty = ["test/a.ts", "test/b.ts", "test/c.ts", "test/d.ts", "test/e.ts", "test/f.ts"];
		const answer = await verifySpotCheck(
			card,
			CWD,
			async () => GREEN,
			() => 900,
			async () => ({ sha: "38eaf6c7e", carries: true, dirty }),
			NO_GATES,
		);
		const sentence = (answer as { error: string }).error;
		expect(sentence).toContain("6 uncommitted changes");
		expect(sentence).toContain("test/… and 5 more");
	});

	test("signs a clean tree, which records no dirty list at all", async () => {
		const attempted: string[] = [];
		const answer = await verifySpotCheck(
			card,
			CWD,
			async (command) => {
				attempted.push(command);
				return GREEN;
			},
			() => 900,
			async () => ({ sha: "38eaf6c7e", tree: "7d1b7c0e", carries: true }),
			NO_GATES,
		);
		expect(attempted).toEqual(["bun run check"]);
		// The clean tree is the absence: the record carries the tree and no list, which `isVerification` reads.
		expect((answer as { verified: { tree?: string; dirty?: string[] } }).verified).toMatchObject({
			tree: "7d1b7c0e",
		});
		expect((answer as { verified: { dirty?: string[] } }).verified.dirty).toBeUndefined();
	});
});
