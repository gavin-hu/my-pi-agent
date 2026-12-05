/**
 * The run a spot-check makes, over the tool: the command its card's contract names, and what the
 * sign records when it passes or refuses it.
 *
 * The state machine's answer is `lib/shared/workflow/signs.test.ts`, and the seam's is
 * `lib/shared/workflow/verify.test.ts`; what this suite proves is the wiring a model sees — that `review`
 * reads the contract's command, runs it before anything is written, and hands the store a result
 * (or refuses with a sentence that names the command). It is its own suite because
 * `extensions/board/signs.test.ts` is at the 400-line bar and a suite that is named in
 * `test/suite-sizes.test.ts` may not gain a line.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
	agreed,
	bench,
	claimedWithContract,
	flushFixture,
	NOW,
	runner,
	seal,
	type Session,
	signPlan as writePlan,
} from "../../test/helpers/board-signs.ts";
import { boardResultText } from "../../test/helpers/fixtures/board-cards.ts";
import { tempDir, withEnv } from "../../test/helpers/env.ts";
import { makeTempTracker } from "../../test/helpers/git.ts";
import { ENV_ROOT } from "../../lib/kernel/host/env.ts";
import { speaks } from "../../lib/shared/board/sign.ts";
import { actorOf } from "./domain/session.ts";
import { noSizeGatesSentence, SIZE_GATES, SIZE_GATE_FILES } from "./domain/verify.ts";

afterAll(flushFixture);

/** The command a card's contract names in these cases, and its one run. */
const VERIFY = "bun run check";

/**
 * What a bench records about the gate: its temp root keeps no `test/` directory, so the repository's
 * size gates are skipped — named, because the sign owes that fact to whoever reads it later (#481).
 */
const NO_SIZE_GATES = noSizeGatesSentence([...SIZE_GATE_FILES]);

/** The words the review signs: the fixture's title `One`, no paths, so the door's own name. */
const SUBJECT = "merge(board): One (#1)";

/** A temp tree that does keep the gates: the two files, empty, are all the rule looks for. */
function treeWithGates(): string {
	const root = tempDir("pi-repo-gates-");
	mkdirSync(join(root, "test"), { recursive: true });
	for (const file of SIZE_GATE_FILES) {
		// The gate's file sits under `test/gates/` now, so its directory comes with it.
		mkdirSync(dirname(join(root, file)), { recursive: true });
		writeFileSync(join(root, file), "");
	}
	return root;
}

/** A card in `execute` whose contract names `verify`, or one that names no command. */
async function running(who: { lead: Session; peer: Session }, verify?: string): Promise<void> {
	await claimedWithContract(who);
	if (verify !== undefined) {
		await agreed(who.peer.callCard({ action: "contract", id: "1", path: await writePlan(who.peer), verify }));
	}
	// The holder presents the wording and the person signs it: the approval is what opens `execute`.
	await agreed(who.peer.callCard({ action: "present", id: "1" }));
	await seal(who.peer);
}

describe("a spot-check whose contract names a command", () => {
	test("runs it, and the exit and the commit ride the sign", async () => {
		const run = runner();
		const who = bench({ verify: run });
		await running(who, VERIFY);
		const reviewed = await who.peer.callCard({ action: "present", id: "1" });
		expect(reviewed.isError).toBeFalsy();
		// This bench keeps no `test/`, so the repository's own gate is skipped and only the card's
		// line runs; the skip rides the record, which is the next assertion's business.
		expect(run.ran).toEqual([VERIFY]);
		// The record is the run's — the command, its exit, its moment, the tree it ran in, and what
		// the gate answered — and the card is what the store ended up with.
		const root = (await who.lead.board.runtime.store(who.lead.board.ctx.cwd)).root();
		expect(reviewed.details.card?.contract?.request?.verified).toEqual({
			cmd: VERIFY,
			exit: 0,
			at: NOW,
			root,
			sizeGates: { skipped: NO_SIZE_GATES },
			subject: SUBJECT,
		});
		// No signature is written: the call is the ask, and the card keeps the run for whoever signs.
		expect(reviewed.details.card?.review).toBeUndefined();
	});

	test("runs and records the gate a repository keeps, and says it did", async () => {
		// The other half of #481: the repository that owns the gates must be signed exactly as before —
		// the gate first, then the card's line — and the sign now says the gate ran rather than leaving
		// a reader to infer it from a green record.
		const run = runner();
		const who = bench({ verify: run }, { cwd: treeWithGates() });
		await running(who, VERIFY);
		const reviewed = await who.peer.callCard({ action: "present", id: "1" });
		expect(reviewed.isError).toBeFalsy();
		expect(run.ran).toEqual([SIZE_GATES, VERIFY]);
		expect(reviewed.details.card?.contract?.request?.verified?.sizeGates).toEqual({ ran: true });
		// No clause for it: the run line names the command, and only a gate that did not run is news.
		expect(boardResultText(reviewed)).not.toContain("size gates");
	});

	test("a card whose contract names no command is refused the write, and nothing runs", async () => {
		// The fourth line is required, so an empty command is a line the contract owes rather than a way
		// to take it off — and the run seam is never reached, which is what this case holds.
		const run = runner();
		const who = bench({ verify: run });
		await claimedWithContract(who);
		const refused = await who.peer.callCard({
			action: "contract",
			id: "1",
			path: await writePlan(who.peer),
			verify: "",
		});
		expect(boardResultText(refused)).toContain("verify is required.");
		expect(run.ran).toEqual([]);
	});

	test("a red command refuses the sign, naming the exit and what it printed", async () => {
		const who = bench({ verify: runner({ exit: 1, output: "3 tests failed\n  see above" }) });
		await running(who, VERIFY);
		const refused = await who.peer.callCard({ action: "present", id: "1" });
		expect(refused.isError).toBe(true);
		expect(boardResultText(refused)).toContain(`\`${VERIFY}\` exited 1`);
		expect(boardResultText(refused)).toContain("3 tests failed see above");
		// Nothing was signed: a red check is the gate working, not a failed call on a card.
		expect(refused.details.card?.review).toBeUndefined();
	});

	test("a run that outlives its bound is refused, naming the bound", async () => {
		const who = bench({ verify: runner({ killed: true, exit: -1 }) });
		await running(who, VERIFY);
		const refused = await who.peer.callCard({ action: "present", id: "1" });
		expect(refused.isError).toBe(true);
		expect(boardResultText(refused)).toContain("did not finish within 10 minutes");
	});

	test("a root that is not there is refused, and nothing runs in it", async () => {
		// The wrong directory the card was filed for: a branch name where the worktree's own directory
		// belongs. That spawn went nowhere, and its `-1` was read as the command's exit — so the refusal
		// is the tree's, and it lands before any process exists.
		const run = runner();
		const who = bench({ verify: run });
		await running(who, VERIFY);
		const refused = await who.peer.callCard({
			action: "present",
			id: "1",
			root: ".pi/worktrees/worktree-1110-plans-bare-screen",
		});
		expect(refused.isError).toBe(true);
		const text = boardResultText(refused);
		expect(text).toContain("worktree-1110-plans-bare-screen");
		expect(text).toContain("is not there");
		expect(text).toContain("`root`");
		// Nothing was spawned and no exit code is claimed: a root naming no directory is not a red check.
		expect(run.ran).toEqual([]);
		expect(text).not.toContain("exited -1");
	});

	test("the run is what done reads: a card-shaped edit leaves the sign speaking", async () => {
		const who = bench({ verify: runner() });
		await running(who, VERIFY);
		expect((await who.peer.callCard({ action: "present", id: "1" })).isError).toBeFalsy();
		await seal(who.peer, "1", "review");
		// A kind is not part of the promise a run covered, so the sign keeps speaking through it.
		const store = await who.peer.board.runtime.store(who.peer.board.ctx.cwd);
		const me = actorOf(await who.peer.board.runtime.who(who.peer.board.ctx, who.peer.board.ctx.cwd));
		expect((await store.mutate("1", { kind: "edit", type: "bug" }, me, NOW + 1)).ok).toBe(true);
		const after = await store.read("1");
		expect(after === undefined ? undefined : speaks(after, "review")).toMatchObject({ at: NOW });
	});

	test("a landing note after the run does not refuse the close it reports", async () => {
		// #644: the lead asks for the merge on the record, and the note must not become the write that
		// outgrows the run — a note is a message about the card, not a change to it.
		const who = bench({ verify: runner() });
		await running(who, VERIFY);
		expect((await who.peer.callCard({ action: "present", id: "1" })).isError).toBeFalsy();
		await seal(who.peer, "1", "review");
		const store = await who.peer.board.runtime.store(who.peer.board.ctx.cwd);
		const me = actorOf(await who.peer.board.runtime.who(who.peer.board.ctx, who.peer.board.ctx.cwd));
		expect((await store.mutate("1", { kind: "note", text: "Landed: merge 11e73df7" }, me, NOW + 1)).ok).toBe(true);
		const closed = await who.peer.callCard({ action: "advance", id: "1" });
		expect(boardResultText(closed)).not.toContain("was written after its spot-check");
	});

	test("a run that outlives its start is stamped at the moment it was recorded", async () => {
		// The clock a spot-check's command spends: the call starts at `NOW` and the run pushes it on,
		// which is what a ten-minute bound looks like from the door's side.
		const clock = { at: NOW };
		const ran = runner();
		const slow = async (command: string, cwd: string) => {
			// The gate is not the clock this case spends: this bench keeps none, so the only run is the
			// card's own line, and that one pushes the clock on.
			const outcome = await ran(command, cwd);
			clock.at += 5_000;
			return outcome;
		};
		const who = bench({ verify: slow }, { clock: () => clock.at });
		await running(who, VERIFY);
		const reviewed = await who.peer.callCard({ action: "present", id: "1" });
		expect(reviewed.isError).toBeFalsy();
		expect(ran.ran).toEqual([VERIFY]);
		// The moment the run finished is the moment the presentation is stamped: a reading taken at the
		// top of the call would put the ask five seconds behind the evidence it carries, and `signStale`
		// would then let a person sign a run the card had already outgrown.
		expect(reviewed.details.card?.contract?.request?.at).toBe(NOW + 5_000);
	});

	test("at the root, the sign records the tree it ran in and says so", async () => {
		// The ordinary reviewer: no worktree, so the board's tree is the checkout, and the line a
		// reader sees names it rather than leaving the sha to stand for a place.
		const run = runner();
		const who = bench({ verify: run });
		await running(who, VERIFY);
		const reviewed = await who.peer.callCard({ action: "present", id: "1" });
		const root = (await who.lead.board.runtime.store(who.lead.board.ctx.cwd)).root();
		expect(run.cwds).toEqual([root]);
		expect(reviewed.details.card?.contract?.request?.verified?.root).toBe(root);
		// The bench has no git, so there is no commit: the tree is still the one it ran in.
		expect(reviewed.details.card?.contract?.request?.verified?.sha).toBeUndefined();
		expect(boardResultText(reviewed)).toContain(`ran \`${VERIFY}\` in ${root} (exit 0)`);
		// The sign says which gate did not run, because nothing else on the card can say it (#481).
		expect(boardResultText(reviewed)).toContain(`size gates: skipped (${NO_SIZE_GATES})`);
	});

	test("inside a worktree, the run, the commit, and the record are the worktree's", async () => {
		// The bug the card was filed for: the reviewer's session cwd stays the checkout, so both
		// the run and the sha used to be `main`'s while the work sat on a branch. The card is set up
		// before the move on purpose — a session enters a worktree mid-task, and the board's store was
		// opened over the checkout by then.
		const { who, run, worktree } = worktreeBench();
		await running(who, VERIFY);
		const reviewed = await withEnv({ [ENV_ROOT]: worktree }, () => who.peer.callCard({ action: "present", id: "1" }));
		// Compared as resolved paths: the temp root is a symlink on macOS, so the spelling the
		// environment carries and the one git prints are not the same string.
		expect(run.cwds.map((cwd) => realpathSync.native(cwd))).toEqual([realpathSync.native(worktree)]);
		expect(reviewed.details.card?.contract?.request?.verified).toEqual({
			cmd: VERIFY,
			exit: 0,
			at: NOW,
			root: worktree,
			sha: WORKTREE_SHA,
			branch: "worktree-gate",
			sizeGates: { skipped: NO_SIZE_GATES },
			subject: SUBJECT,
		});
		// The worktree shares the checkout's git directory, and is not where that directory's parent is:
		// the record says which tree it was by naming a branch, and claims no checkout at all.
		expect(reviewed.details.card?.contract?.request?.verified?.checkout).toBeUndefined();
		// And the checkout's commit is nowhere in the record.
		expect(reviewed.details.card?.contract?.request?.verified?.sha).not.toBe(CHECKOUT_SHA);
	});

	test("in the checkout, the record says so, because a path does not", async () => {
		// The other half, and the one 48 of this board's own 54 runs landed on: the same review, taken
		// where the work lands instead of where it was made, now says which tree that was.
		const { who, run, main } = worktreeBench();
		await running(who, VERIFY);
		const reviewed = await who.peer.callCard({ action: "present", id: "1" });
		expect(run.cwds.map((cwd) => realpathSync.native(cwd))).toEqual([realpathSync.native(main)]);
		expect(reviewed.details.card?.contract?.request?.verified).toEqual({
			cmd: VERIFY,
			exit: 0,
			at: NOW,
			root: main,
			sha: CHECKOUT_SHA,
			branch: "main",
			checkout: true,
			sizeGates: { skipped: NO_SIZE_GATES },
			subject: SUBJECT,
		});
	});
});

/**
 * The same bench, standing for one repository with a branch checked out in a worktree.
 *
 * The git answers are the seam this suite already fakes: `--show-toplevel` is the directory the
 * call was made from, the common directory is the checkout's, and `HEAD` differs between the two
 * trees — which is the fact the bug got wrong when the run used the session's cwd.
 */
function worktreeBench(): {
	who: { lead: Session; peer: Session };
	run: ReturnType<typeof runner>;
	main: string;
	worktree: string;
} {
	const temps = makeTempTracker();
	const run = runner();
	const main = temps.track(tempDir("pi-repo-"));
	const worktree = temps.track(tempDir("pi-wt-"));
	const common = join(main, ".git");
	/** The branch each tree has checked out; a checkout's own name is the project's to choose. */
	const branchOf = (cwd: string): string => (cwd === worktree ? "worktree-gate" : "main");
	const exec: NonNullable<Parameters<typeof bench>[1]>["exec"] = async (_command, args, options) => {
		const cwd = options?.cwd ?? main;
		if (args.includes("--git-common-dir")) return { stdout: `${common}\n`, stderr: "", code: 0 };
		// Before the `HEAD` answer below, which would otherwise answer the branch question with a sha.
		if (args.includes("--abbrev-ref")) return { stdout: `${branchOf(cwd)}\n`, stderr: "", code: 0 };
		// The repository's first commit, not the tree's head: a worktree shares its history, so the
		// identity the store is filed under is the repository's and both roots resolve one store.
		if (args.includes("--max-parents=0")) return { stdout: `${ROOT_SHA}\n`, stderr: "", code: 0 };
		if (args.includes("HEAD"))
			return { stdout: `${cwd === worktree ? WORKTREE_SHA : CHECKOUT_SHA}\n`, stderr: "", code: 0 };
		if (args.includes("--show-toplevel")) return { stdout: `${cwd}\n`, stderr: "", code: 0 };
		return { stdout: "", stderr: "", code: 1 };
	};
	return { who: bench({ verify: run }, { exec, cwd: main }), run, main, worktree };
}

/** The two commits the fake git answers with, so a case can tell one tree from the other. */
const CHECKOUT_SHA = "b59cf427";
const WORKTREE_SHA = "6c1e9a02";
/** The repository's first commit, which every tree of it shares. */
const ROOT_SHA = "3f1a0c55";
