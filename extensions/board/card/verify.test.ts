/**
 * The acceptance command's one run: its bound, its tail, and the record a sign keeps.
 *
 * Nothing here spawns a real command. `defaultVerifyRun` is driven with `lib/spawn.ts`'s seams —
 * a fake child that prints and closes, one that never closes, one whose spawn throws — so the
 * three answers a sign can meet (green, red, killed) are proved without a process, and
 * `verifiedCommand` is driven with a recording run so the record itself is the assertion.
 */

import { describe, expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { posixPath } from "../../../lib/base/path.ts";
import { createChildSupervisor } from "../../../lib/host/child.ts";
import { verifyCard } from "../../../test/helpers/fixtures/board-cards.ts";
import type { SpawnedProcess, SpawnFn } from "../../../lib/host/spawn.ts";
import type { Card } from "../../../lib/record/board/card.ts";
import {
	defaultVerifyRun,
	MAX_VERIFY_OUTPUT,
	noTreeSentence,
	outputLine,
	VERIFY_TIMEOUT_MS,
	verifiedCommand,
	verifySpotCheck,
} from "./verify.ts";

/** A child that prints `chunks`, then closes with `code` — or never closes, when `code` is absent. */
function child(
	options: { chunks?: string[]; code?: number | null; signal?: NodeJS.Signals | null } = {},
): SpawnedProcess {
	const emitter = new EventEmitter() as EventEmitter & SpawnedProcess;
	const stdout = new EventEmitter();
	const stderr = new EventEmitter();
	const close = (signal: NodeJS.Signals | null = null) => emitter.emit("close", null, signal);
	Object.assign(emitter, {
		// No pid, so the supervisor signals the child handle itself: the fake has no process tree.
		stdout,
		stderr,
		// A real child ends when it is killed; the fake does too, so a bounded run can settle.
		kill: (signal?: NodeJS.Signals) => {
			queueMicrotask(() => close(signal ?? "SIGTERM"));
			return true;
		},
	});
	// The supervisor attaches its listeners in `start`, so the output lands after that call.
	queueMicrotask(() => {
		for (const chunk of options.chunks ?? []) stdout.emit("data", Buffer.from(chunk));
		if (options.code === undefined && options.signal === undefined) return;
		emitter.emit("close", options.code ?? null, options.signal ?? null);
	});
	return emitter;
}

const CWD = "/repo/billing";

describe("the record a spot-check keeps", () => {
	const now = () => 900;

	test("a clean exit is the evidence, with the tree it ran in and the commit there", async () => {
		const run = async () => ({ exit: 0, output: "all green", killed: false });
		expect(await verifiedCommand("bun run check", CWD, run, now, async () => ({ sha: "1d3a8ce3" }))).toEqual({
			verified: { cmd: "bun run check", exit: 0, at: 900, root: CWD, sha: "1d3a8ce3" },
		});
	});

	test("the tree's facts ride the run: the branch, and which of the repository's trees it was", async () => {
		const run = async () => ({ exit: 0, output: "", killed: false });
		const answer = await verifiedCommand("bun run check", CWD, run, now, async () => ({
			sha: "1d3a8ce3",
			branch: "main",
			checkout: true,
		}));
		expect(answer).toEqual({
			verified: { cmd: "bun run check", exit: 0, at: 900, root: CWD, sha: "1d3a8ce3", branch: "main", checkout: true },
		});
	});

	test("the record names the directory its sha was read from, not a second lookup", async () => {
		// The tree is the run's own: a sign that runs in a worktree and records the checkout's
		// commit is the bug this field answers, so it is the same argument that chose both.
		const asked: string[] = [];
		await verifiedCommand(
			"bun run check",
			"/repo/.pi/worktrees/x",
			async () => ({ exit: 0, output: "", killed: false }),
			now,
			async (cwd) => {
				asked.push(cwd);
				return { sha: "6c1e9a02" };
			},
		);
		expect(asked).toEqual(["/repo/.pi/worktrees/x"]);
	});

	test("a repository that cannot name a commit still records the run", async () => {
		const run = async () => ({ exit: 0, output: "", killed: false });
		const answer = await verifiedCommand("bun run check", CWD, run, now, async () => ({}));
		expect(answer).toEqual({ verified: { cmd: "bun run check", exit: 0, at: 900, root: CWD } });
		// A git call that threw is the same answer as one that said nothing.
		const threw = await verifiedCommand("bun run check", CWD, run, now, async () => {
			throw new Error("not a repository");
		});
		expect(threw).toEqual({ verified: { cmd: "bun run check", exit: 0, at: 900, root: CWD } });
	});

	test("a red command is the outcome itself, never a record", async () => {
		const red = { exit: 1, output: "3 tests failed", killed: false };
		expect(await verifiedCommand("bun run check", CWD, async () => red, now)).toEqual({ failure: red });
	});

	test("a killed run is a failure whatever its exit says", async () => {
		const killed = { exit: 0, output: "", killed: true };
		expect(await verifiedCommand("bun run check", CWD, async () => killed, now)).toEqual({ failure: killed });
	});

	test("a run that threw is an outcome with no exit, so it cannot read as a pass", async () => {
		const answer = await verifiedCommand(
			"bun run check",
			CWD,
			async () => {
				throw new Error("the spawn went away");
			},
			now,
		);
		expect(answer).toEqual({ failure: { exit: -1, output: "the spawn went away", killed: false } });
	});
});

describe("defaultVerifyRun", () => {
	/** The supervisor over a fake spawn, so no process is started. */
	function supervisor(spawn: SpawnFn) {
		return createChildSupervisor({ spawn, killTree: () => {} });
	}

	test("merges the two streams and keeps the tail of what it printed", async () => {
		const spawn: SpawnFn = () => child({ chunks: ["x".repeat(MAX_VERIFY_OUTPUT), "the last line\n"], code: 0 });
		const run = defaultVerifyRun(VERIFY_TIMEOUT_MS, supervisor(spawn));
		const outcome = await run("bun run check", CWD);
		expect(outcome.exit).toBe(0);
		expect(outcome.killed).toBe(false);
		expect(outcome.output).toHaveLength(MAX_VERIFY_OUTPUT);
		expect(outcome.output.endsWith("the last line\n")).toBe(true);
	});

	test("hands the shell the working directory the card's board is in", async () => {
		let seen: { command: string; shell?: boolean; cwd?: string } | undefined;
		const spawn: SpawnFn = (command, options) => {
			seen = { command, shell: options.shell, cwd: options.cwd };
			return child({ code: 0 });
		};
		await defaultVerifyRun(VERIFY_TIMEOUT_MS, supervisor(spawn))("bun test --changed=main", CWD);
		// A contract line is a command, not an argv: only a shell reads `--changed=main` as written.
		expect(seen).toEqual({ command: "bun test --changed=main", shell: true, cwd: CWD });
	});

	test("a command that outlives the bound is killed and says so", async () => {
		const spawn: SpawnFn = () => child({ chunks: ["still running"] });
		const run = defaultVerifyRun(10, supervisor(spawn));
		const outcome = await run("bun run check", CWD);
		expect(outcome.killed).toBe(true);
		expect(outcome.exit).toBe(-1);
		expect(outcome.output).toBe("still running");
	});

	test("a spawn that throws is an outcome, not an exception", async () => {
		const spawn: SpawnFn = () => {
			throw new Error("spawn EACCES");
		};
		expect(await defaultVerifyRun(VERIFY_TIMEOUT_MS, supervisor(spawn))("bun run check", CWD)).toEqual({
			exit: -1,
			output: "spawn EACCES",
			killed: false,
		});
	});
});

describe("outputLine", () => {
	test("collapses a command's output into the one line a refusal carries", () => {
		expect(outputLine({ exit: 1, output: "3 tests failed\n\n  see above", killed: false })).toBe(
			"3 tests failed see above",
		);
		expect(outputLine({ exit: 1, output: "   ", killed: false })).toBeUndefined();
	});

	test("drops the control characters a command's output can carry", () => {
		const line = outputLine({ exit: 1, output: "bell\u0007 and \u001b[31mcolour", killed: false }) ?? "";
		expect(line).not.toMatch(/[\u0000-\u001f\u007f]/);
		expect(line).toContain("bell");
	});
});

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
	const subject = "merge(board): a card's own line (#853)";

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
		expect(answer).toEqual({ verified: { cmd: VERIFY, exit: 0, at: 900, root: CWD, sha: "38eaf6c7e", tree: "b0a1c2", subject } });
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
		// The check first, then the one process that can say whose failure this is.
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

	test("a gate that outlives the bound is a refusal, not a pass", async () => {
		const { run } = byCommand((command) =>
			command === VERIFY ? red : { exit: -1, output: "", killed: true },
		);
		const answer = await verifySpotCheck(spotCard(VERIFY), CWD, run, now, placed, { gate: GATE });
		expect((answer as { error: string }).error).toContain("did not finish within 10 minutes");
	});

	test("a gate whose seam throws is a refusal, not a green", async () => {
		const run = async (command: string) => {
			if (command === VERIFY) return red;
			throw new Error("spawn /bin/sh ENOENT");
		};
		const answer = await verifySpotCheck(spotCard(VERIFY), CWD, run, now, placed, { gate: GATE });
		expect((answer as { error: string }).error).toContain("spawn /bin/sh ENOENT");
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
		for (const part of [CWD, "no commit past main", "`root`", "`done`", "`override`"]) {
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

describe("the base a tree is judged against", () => {
	test("keeps the base on the record a sign stores, and drops only the gate's own questions", async () => {
		const answer = await verifiedCommand(
			"bun test",
			"/repo",
			async () => ({ exit: 0, output: "", killed: false }),
			() => 1,
			async () => ({
				sha: "1d3a8ce3",
				carries: true,
				base: "origin/main",
				behind: { base: "origin/main", sha: "20fdf9c7" },
			}),
		);
		expect(answer).toEqual({
			verified: {
				cmd: "bun test",
				exit: 0,
				at: 1,
				root: "/repo",
				sha: "1d3a8ce3",
				behind: { base: "origin/main", sha: "20fdf9c7" },
			},
		});
	});
});
