/**
 * The ask a spot-check makes: one run, then a diagnosis, and the tree it is about.
 *
 * The subject here is the *decision* — `verifySpotCheck` and the `spotCheck` gate above it: whether a
 * card's command runs at all, which process says whose failure a red one is, and what a recorded run on
 * the same tree is allowed to replace. The mechanics of a single run (its bound, its tail, the record it
 * keeps) are `verify.test.ts`'s, so each file names one capability a reader can predict.
 *
 * Nothing here spawns a command: a run is a seam, and each case hands in one that answers by command
 * name and records what it was asked, so "exactly one process" is an assertion rather than a claim.
 */

import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { posixPath } from "@gavin-hu/pi-bytefly/lib/base/path.ts";
import { verifyCard } from "../../../../../test/helpers/fixtures/board-cards.ts";
import type { Card } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { noTreeSentence, verifySpotCheck } from "./verify.ts";

const CWD = "/repo/billing";

describe("a run in a tree that is not there", () => {
	test("names the path and says nothing ran, and leaves a directory alone", () => {
		const dir = mkdtempSync(join(tmpdir(), "pi-verify-tree-"));
		const absent = noTreeSentence(join(dir, "gone"), "bun run check") ?? "";
		// The sentence prints the path the way the board prints every path: `/` on every platform.
		expect(absent).toContain(posixPath(join(dir, "gone")));
		expect(absent).toContain("is not there");
		// The sentence a spawn's `-1` used to stand for: the command was never the one that answered.
		expect(absent).toContain("was not run");
		// A file where the tree should be is the other shape of the same answer: no run can start.
		writeFileSync(join(dir, "file"), "");
		expect(noTreeSentence(join(dir, "file"), "bun run check")).toContain("is not a directory");
		expect(noTreeSentence(dir, "bun run check")).toBeUndefined();
		rmSync(dir, { recursive: true, force: true });
	});
});

describe("one run, then a diagnosis", () => {
	const now = () => 900;
	const VERIFY = "bun run check";
	const GATE = "bun test test/gates/";

	/**
	 * The card a spot-check reads: `contract.verify` is the only field it uses, so the rest of the
	 * record is stubbed and the cast names that guarantee rather than implying a whole card.
	 */
	const spotCard = (verify: string | undefined): Card => verifyCard("853", "board: a card's own line", verify);
	const subject = "merge(team): a card's own line (#853)";

	/** A run that answers by command, recording each call in order. */
	function byCommand(answers: (command: string) => { exit: number; output: string; killed: boolean }) {
		const calls: string[] = [];
		const run = async (command: string) => {
			calls.push(command);
			return answers(command);
		};
		return { calls, run };
	}

	const green = { exit: 0, output: "", killed: false };
	const red = { exit: 1, output: "", killed: false };
	/** A tree git placed, committed and clean: the shape every run needs before it starts. */
	const placed = async () => ({ sha: "38eaf6c7e", tree: "b0a1c2", carries: true });

	test("a green check starts exactly one process: the card's own line", async () => {
		const { calls, run } = byCommand(() => green);
		const answer = await verifySpotCheck(spotCard(VERIFY), CWD, run, now, placed, { gate: GATE });
		// The repository's gate is a diagnosis, not a prerequisite: nothing runs before the card's check.
		expect(calls).toEqual([VERIFY]);
		expect(answer).toEqual({
			verified: { cmd: VERIFY, exit: 0, at: 900, root: CWD, sha: "38eaf6c7e", tree: "b0a1c2", subject },
		});
	});

	test("a red check with no gate declared refuses with the card's own sentence, and runs nothing else", async () => {
		const { calls, run } = byCommand(() => ({ exit: 1, output: "2 failing\n  at x.test.ts:12", killed: false }));
		const answer = await verifySpotCheck(spotCard(VERIFY), CWD, run, now, placed, {});
		expect(calls).toEqual([VERIFY]);
		const refused = (answer as { error: string }).error;
		expect(refused).toContain(`\`${VERIFY}\` exited 1`);
		expect(refused).toContain("at x.test.ts:12");
		// No command to name as the repository's, so no verdict about the tree either.
		expect(refused).not.toContain("the repository's gates are red");
	});

	test("a red check on a red repository blames the tree, naming the gate and its tail", async () => {
		const { calls, run } = byCommand((command) =>
			command === VERIFY ? red : { exit: 1, output: "suites over the bar\n  big.test.ts: 449", killed: false },
		);
		const answer = await verifySpotCheck(spotCard(VERIFY), CWD, run, now, placed, { gate: GATE });
		expect(calls).toEqual([VERIFY, GATE]);
		const refused = (answer as { error: string }).error;
		expect(refused).toContain("the repository's gates are red");
		expect(refused).toContain(GATE);
		expect(refused).toContain("exited 1");
		expect(refused).toContain("big.test.ts: 449");
		// The sentence names the gate, never the card's command: the failure is the tree's.
		expect(refused).not.toContain(VERIFY);
	});

	test("a red check on a green repository keeps the card's sentence", async () => {
		const { calls, run } = byCommand((command) => (command === VERIFY ? red : green));
		const answer = await verifySpotCheck(spotCard(VERIFY), CWD, run, now, placed, { gate: GATE });
		expect(calls).toEqual([VERIFY, GATE]);
		const refused = (answer as { error: string }).error;
		expect(refused).toContain(`\`${VERIFY}\` exited 1`);
		expect(refused).not.toContain("the repository's gates are red");
	});

	test("a gate that outlives its bound or throws is a refusal, not a pass", async () => {
		const answers = [
			{ exit: -1, output: "", killed: true },
			{ exit: -1, output: "spawn /bin/sh ENOENT", killed: false },
		];
		for (const answer of answers) {
			const run = async (command: string) => (command === VERIFY ? red : answer);
			const refused = await verifySpotCheck(spotCard(VERIFY), CWD, run, now, placed, { gate: GATE });
			expect((refused as { error: string }).error).toContain(answer.killed ? "did not finish" : "ENOENT");
		}
	});

	test("a run this board already recorded on the same tree starts no process and cites the card", async () => {
		const { calls, run } = byCommand(() => green);
		const recorded = [{ card: "7", run: { cmd: VERIFY, exit: 0, at: 1234, sha: "38eaf6c7e", tree: "b0a1c2" } }];
		const answer = await verifySpotCheck(spotCard(VERIFY), CWD, run, now, placed, { recorded });
		expect(calls).toEqual([]);
		expect(answer).toEqual({
			verified: {
				cmd: VERIFY,
				exit: 0,
				at: 1234,
				sha: "38eaf6c7e",
				tree: "b0a1c2",
				reused: { card: "7" },
				subject,
			},
		});
	});

	test("a recorded run on a tree that moved is no evidence, so the check runs", async () => {
		const { calls, run } = byCommand(() => green);
		const recorded = [{ card: "7", run: { cmd: VERIFY, exit: 0, at: 1234, sha: "9f9f9f9", tree: "d4d4d4" } }];
		await verifySpotCheck(spotCard(VERIFY), CWD, run, now, placed, { recorded });
		expect(calls).toEqual([VERIFY]);
	});

	test("runs nothing for a card whose contract names no command", async () => {
		const { calls, run } = byCommand(() => green);
		expect(await verifySpotCheck(undefined, CWD, run, now)).toBeUndefined();
		expect(await verifySpotCheck(spotCard(undefined), CWD, run, now)).toBeUndefined();
		expect(calls).toEqual([]);
	});
});

describe("a tree with no work of its own", () => {
	const now = () => 900;
	const VERIFY = "bun run check";
	const green = { exit: 0, output: "", killed: false };
	const card = verifyCard("941", "board: a tree with no work of its own", VERIFY);
	const tree = (carries: boolean) => async () => ({ sha: "1d3a8ce3", branch: "main", carries, base: "main" });

	test("refuses before anything runs, and names each door out of it", async () => {
		const attempted: string[] = [];
		const refused = await verifySpotCheck(
			card,
			CWD,
			async (command) => {
				attempted.push(command);
				return green;
			},
			now,
			tree(false),
			{},
		);
		// Neither the gate nor the card's line starts: a sign that will be refused costs no process.
		expect(attempted).toEqual([]);
		const sentence = (refused as { error: string }).error;
		for (const part of [CWD, "no commit past main", "`root`", "`done`", "`instruction`"]) {
			expect(sentence, part).toContain(part);
		}
	});

	test("signs a tree that carries work, and one whose reader cannot place it", async () => {
		for (const answer of [tree(true), async () => ({ carries: undefined as boolean | undefined })]) {
			const attempted: string[] = [];
			const signed = await verifySpotCheck(
				card,
				CWD,
				async (command) => {
					attempted.push(command);
					return green;
				},
				now,
				answer,
				{},
			);
			// Both shapes run what they always ran; only a tree git placed on the base is refused.
			expect(attempted).toEqual([VERIFY]);
			expect("verified" in (signed ?? {})).toBe(true);
		}
	});
});
