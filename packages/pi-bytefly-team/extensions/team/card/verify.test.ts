/**
 * The acceptance command's one run: its bound, its tail, and the record a sign keeps.
 *
 * Nothing here spawns a real command. `defaultVerifyRun` is driven with `lib/spawn.ts`'s seams —
 * a fake child that prints and closes, one that never closes, one whose spawn throws — so the
 * three answers a sign can meet (green, red, killed) are proved without a process, and
 * `verifiedCommand` is driven with a recording run so the record itself is the assertion.
 *
 * The *ask* that decides whether a run happens at all — one process, then a diagnosis, and the tree it
 * is about — is `spot-check.test.ts`'s, so each file names the capability a reader would predict.
 */

import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { EventEmitter } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createChildSupervisor } from "@gavin-hu/pi-bytefly/lib/host/child.ts";
import type { SpawnedProcess, SpawnFn } from "@gavin-hu/pi-bytefly/lib/host/spawn.ts";
import {
	defaultVerifyRun,
	foreignTreeSentence,
	MAX_VERIFY_OUTPUT,
	outputLine,
	treeOf,
	VERIFY_TIMEOUT_MS,
	verifiedCommand,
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

describe("treeOf base facts", () => {
	const SHA = "1".repeat(40);
	const TREE = "2".repeat(40);
	const MAIN = "3".repeat(40);
	const ORIGIN = "4".repeat(40);

	type ExecResult = { stdout?: string; stderr?: string; code?: number };
	type ExecHandler = (args: string[]) => ExecResult | undefined;

	function fakePi(handler: ExecHandler, calls: string[][] = []): Pick<ExtensionAPI, "exec"> {
		return {
			exec: async (command: string, args: string[]) => {
				calls.push([command, ...args]);
				const answer = handler(args);
				if (answer === undefined) throw new Error(`unexpected exec call: ${command} ${args.join(" ")}`);
				return { stdout: answer.stdout ?? "", stderr: answer.stderr ?? "", code: answer.code ?? 0, killed: false };
			},
		} as unknown as Pick<ExtensionAPI, "exec">;
	}

	function repoExec(): ExecHandler {
		return (args) => {
			const key = args.join(" ");
			if (key === "rev-parse HEAD HEAD^{tree}") return { stdout: `${SHA} ${TREE}\n` };
			if (key === "-c core.quotePath=false status --porcelain") return { stdout: "" };
			if (key === "rev-parse --abbrev-ref HEAD") return { stdout: "worktree-card-1871\n" };
			if (key === "rev-parse --path-format=absolute --git-common-dir") return { stdout: "/repo/.git\n" };
			if (key === "symbolic-ref --quiet --short refs/remotes/origin/HEAD") return { code: 1 };
			if (key === "rev-parse --verify --quiet refs/heads/main") return { stdout: `${MAIN}\n` };
			if (key === "merge-base --is-ancestor HEAD main") return { code: 1 };
			if (key === "merge-base --is-ancestor main HEAD") return { code: 1 };
			if (key === "rev-parse main") return { stdout: `${MAIN}\n` };
			if (key === `merge-tree --write-tree ${MAIN} HEAD`) return { code: 0 };
			if (key === "rev-parse --verify --quiet origin/main") return { stdout: `${ORIGIN}\n` };
			if (key === "merge-base --is-ancestor origin/main HEAD") return { code: 1 };
			if (key === "rev-parse origin/main") return { stdout: `${ORIGIN}\n` };
			if (key === `merge-tree --write-tree ${ORIGIN} HEAD`) return { code: 0 };
			return undefined;
		};
	}

	test("local mode reads the local main even when origin/main resolves", async () => {
		const calls: string[][] = [];
		const facts = await treeOf(fakePi(repoExec(), calls), "local")("/repo");
		expect(facts.behind).toEqual({ base: "main", sha: MAIN });
		expect(calls.some((args) => args.join(" ").includes("origin/main"))).toBe(false);
	});

	test("remote mode reads origin/main for the behind fact", async () => {
		const calls: string[][] = [];
		const facts = await treeOf(fakePi(repoExec(), calls), "remote")("/repo");
		expect(facts.behind).toEqual({ base: "origin/main", sha: ORIGIN });
		expect(calls.some((args) => args.join(" ") === "rev-parse main")).toBe(false);
	});
});

describe("a spot-check root of another repository", () => {
	function commonDirPi(base: string, here: string, there: string): Pick<ExtensionAPI, "exec"> {
		return {
			exec: async (_command: string, args: string[], options?: { cwd?: string }) => {
				if (args.join(" ") !== "rev-parse --path-format=absolute --git-common-dir") {
					throw new Error(`unexpected git call: ${args.join(" ")}`);
				}
				const common = options?.cwd === base ? `${here}/.git` : `${there}/.git`;
				return { stdout: `${common}\n`, stderr: "", code: 0, killed: false };
			},
		} as unknown as Pick<ExtensionAPI, "exec">;
	}

	test("accepts a worktree that shares the common dir and refuses a different repository", async () => {
		const root = mkdtempSync(join(tmpdir(), "pi-verify-root-"));
		const base = join(root, "base");
		const other = join(root, "other");
		mkdirSync(base, { recursive: true });
		mkdirSync(other, { recursive: true });
		try {
			expect(await foreignTreeSentence(commonDirPi(base, base, base), base, base)).toBeUndefined();
			const refusal = await foreignTreeSentence(commonDirPi(base, base, other), base, other);
			expect(refusal).toContain("not this repository's checkout or worktree");
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});
