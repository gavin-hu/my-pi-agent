/**
 * The door's four decisions, and the one bound only a real process can prove.
 *
 * The deadline, the carried signal, the group it signals and the code a caller reads back are
 * seams, so a case drives them without waiting on a clock: `alarm`, `on`, `kill` and `spawn` are
 * the world a run is given, and `world()` records what the door did with it. The last case is the
 * defect itself — a `bun test` with a grandchild under it — because a signal that reaches only the
 * direct child is what left five expired wrappers holding the box (#1726).
 */

import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";
import { describe, expect, test } from "bun:test";
import { isPidAlive, type NodeSpawnOptions, type SpawnedProcess } from "@gavin-hu/pi-bytefly/lib/host/spawn.ts";
import { settle, waitFor } from "../test/helpers/process.ts";
import {
	DEFAULT_SECONDS,
	defaultSeams,
	GRACE_MS,
	main,
	parseArgs,
	runBound,
	type RunSeams,
	SUITE_PREFIX,
	testCommand,
	TIMED_OUT,
} from "./suite.ts";

/** A child the case ends itself, so the bound is driven rather than waited on. */
class FakeChild extends EventEmitter implements SpawnedProcess {
	pid: number;
	stdout: Readable | null = null;
	stderr: Readable | null = null;
	readonly received: NodeJS.Signals[] = [];

	constructor(
		readonly command: string,
		readonly args: readonly string[],
		readonly options: NodeSpawnOptions,
		pid = 4242,
	) {
		super();
		this.pid = pid;
	}

	kill(signal?: NodeJS.Signals): boolean {
		this.received.push(signal ?? "SIGTERM");
		return true;
	}

	/** End the way a real child does: one close, and the code it reports. */
	end(code: number | null): void {
		this.emit("close", code, null);
	}

	/** Fail the way a spawn that found no executable does. */
	fail(message: string): void {
		this.emit("error", new Error(message));
	}
}

/** What the door did with one run: the children it started, what it signalled, and what it said. */
function world(): {
	seams: () => RunSeams;
	children: FakeChild[];
	killed: Array<{ pid: number; signal: NodeJS.Signals; force: boolean }>;
	lines: string[];
	alarms: Array<{ ms: number; fire: () => void; cleared: boolean }>;
	caught: Map<string, () => void>;
} {
	const children: FakeChild[] = [];
	const killed: Array<{ pid: number; signal: NodeJS.Signals; force: boolean }> = [];
	const lines: string[] = [];
	const alarms: Array<{ ms: number; fire: () => void; cleared: boolean }> = [];
	const caught = new Map<string, () => void>();
	return {
		children,
		killed,
		lines,
		alarms,
		caught,
		seams: () => ({
			spawn: (command, args, options) => {
				const child = new FakeChild(command, args, options);
				children.push(child);
				return child;
			},
			kill: (pid, signal, force = false) => killed.push({ pid, signal, force }),
			alarm: (ms, fire) => {
				const entry = { ms, fire, cleared: false };
				alarms.push(entry);
				return () => {
					entry.cleared = true;
				};
			},
			on: (signal, handler) => {
				caught.set(signal, handler);
				return () => {
					caught.delete(signal);
				};
			},
			log: (line) => lines.push(line),
		}),
	};
}

/** What one case runs unless it is asking about the arguments. */
const ONE_SUITE = { file: "bun", args: ["test", "test/wait-budget.test.ts"] };

describe("the arguments", () => {
	test("refuses a run with no path, and names the gate instead", () => {
		const parsed = parseArgs(["--filter", "a case"]);
		expect(parsed.ok).toBe(false);
		if (parsed.ok) return;
		expect(parsed.message).toContain("`bun run check`");
		expect(parsed.message).toContain("selects its own suites");
	});

	test("bounds at ten minutes unless the caller says otherwise", () => {
		const parsed = parseArgs(["test/wait-budget.test.ts"]);
		expect(parsed).toEqual({
			ok: true,
			request: { args: ["test/wait-budget.test.ts"], seconds: DEFAULT_SECONDS },
		});
		expect(DEFAULT_SECONDS).toBe(600);
	});

	test("takes the bound as a flag or as an equals, and keeps the rest in order", () => {
		expect(parseArgs(["--seconds", "90", "scripts/", "--serial"])).toEqual({
			ok: true,
			request: { args: ["scripts/", "--serial"], seconds: 90 },
		});
		expect(parseArgs(["scripts/", "--seconds=45"])).toEqual({
			ok: true,
			request: { args: ["scripts/"], seconds: 45 },
		});
	});

	test("refuses a bound that is not a whole number of seconds", () => {
		for (const argv of [
			["scripts/", "--seconds", "soon"],
			["scripts/", "--seconds=0"],
			["scripts/", "--seconds"],
		]) {
			const parsed = parseArgs(argv);
			expect(parsed.ok, argv.join(" ")).toBe(false);
			if (parsed.ok) continue;
			expect(parsed.message).toContain("--seconds needs a whole number of seconds");
		}
	});

	test("a path is what makes it a run, so a flag alone is not one", () => {
		expect(parseArgs(["--filter", "x", "a.test.ts"]).ok).toBe(true);
		expect(parseArgs([]).ok).toBe(false);
	});
});

describe("the command", () => {
	test("is bun test at the gate's own case budget", () => {
		const parsed = parseArgs(["test/wait-budget.test.ts"]);
		if (!parsed.ok) throw new Error(parsed.message);
		expect(testCommand(parsed.request)).toEqual({
			file: "bun",
			args: ["test", "--timeout", "60000", "test/wait-budget.test.ts"],
		});
	});

	test("keeps a budget the caller named rather than handing over a second one", () => {
		expect(testCommand({ args: ["--timeout", "5000", "a.test.ts"], seconds: 60 }).args).toEqual([
			"test",
			"--timeout",
			"5000",
			"a.test.ts",
		]);
		expect(testCommand({ args: ["--timeout=5000", "a.test.ts"], seconds: 60 }).args).toEqual([
			"test",
			"--timeout=5000",
			"a.test.ts",
		]);
	});
});

describe("the bound", () => {
	test("starts the child in a group of its own, with the terminal's own output", async () => {
		const { seams, children, lines } = world();
		const pending = runBound({ command: ONE_SUITE, seconds: 30 }, seams());
		await settle();
		const child = children[0];
		if (child === undefined) throw new Error("nothing was spawned");
		// The group is what the bound reaches, so it is the fact this case is about.
		expect(child.options.detached).toBe(process.platform !== "win32");
		expect(child.options.shell).toBe(false);
		// Inherited rather than piped: a pipe turns `bun test`'s own reporter off.
		expect([child.options.stdio[1], child.options.stdio[2]]).toEqual([1, 1]);
		expect(lines[0]).toBe(
			`${SUITE_PREFIX} bun test test/wait-budget.test.ts in its own process group (pid 4242), bound at 30s`,
		);
		expect(lines[0]).toContain("bound at 30s");
		child.end(0);
		expect(await pending).toEqual({ code: 0, reason: "ended" });
	});

	test("signals the group at the deadline, then kills what outlives the grace", async () => {
		const { seams, children, killed, lines, alarms } = world();
		const pending = runBound({ command: ONE_SUITE, seconds: 30, graceMs: 500 }, seams());
		await settle();
		// The deadline is the first alarm; nothing has been signalled yet.
		expect(alarms[0]?.ms).toBe(30_000);
		expect(killed).toEqual([]);
		alarms[0]?.fire();
		expect(killed).toEqual([{ pid: 4242, signal: "SIGTERM", force: false }]);
		expect(lines[1]).toContain("reached its 30s bound");
		// A group that ignores SIGTERM is killed once its grace has passed.
		expect(alarms[1]?.ms).toBe(500);
		alarms[1]?.fire();
		expect(killed[1]).toEqual({ pid: 4242, signal: "SIGKILL", force: true });
		expect(lines[2]).toContain("outlived its");
		children[0]?.end(null);
		expect(await pending).toEqual({ code: TIMED_OUT, reason: "deadline" });
		expect(TIMED_OUT).toBe(124);
	});

	test("carries a caught signal into the group, and answers with the code a shell would", async () => {
		const { seams, children, killed, lines, caught } = world();
		const pending = runBound({ command: ONE_SUITE, seconds: 30 }, seams());
		await settle();
		expect([...caught.keys()].sort()).toEqual(["SIGHUP", "SIGINT", "SIGTERM"]);
		caught.get("SIGTERM")?.();
		expect(killed).toEqual([{ pid: 4242, signal: "SIGTERM", force: false }]);
		expect(lines[1]).toContain("caught SIGTERM");
		children[0]?.end(null);
		expect(await pending).toEqual({ code: 143, reason: "signal", signal: "SIGTERM" });
		// A finished run leaves no handler behind on the caller.
		expect(caught.size).toBe(0);
	});

	test("a child that ends on its own is neither signalled nor rewritten", async () => {
		const { seams, children, killed, alarms, caught } = world();
		const pending = runBound({ command: ONE_SUITE, seconds: 30 }, seams());
		await settle();
		children[0]?.end(7);
		expect(await pending).toEqual({ code: 7, reason: "ended" });
		expect(killed).toEqual([]);
		// Both timers and every handler are let go once the run has settled.
		expect(alarms.every((entry) => entry.cleared)).toBe(true);
		expect(caught.size).toBe(0);
	});

	test("a command that will not start answers 1 and says which", async () => {
		const { seams, children, lines } = world();
		const pending = runBound({ command: { file: "bun", args: ["test", "gone.test.ts"] }, seconds: 30 }, seams());
		await settle();
		children[0]?.fail("spawn bun ENOENT");
		expect(await pending).toEqual({ code: 1, reason: "ended" });
		expect(lines[1]).toContain("could not start bun: spawn bun ENOENT");
	});

	test("a refusal is 2, so a caller reads nothing-ran apart from a suite that failed", async () => {
		const { seams, lines } = world();
		expect(await main([], seams())).toBe(2);
		expect(lines[0]).toContain("name the suite to run");
	});
});

describe("a real run", () => {
	test.skipIf(process.platform === "win32")("ends the grandchild a wrapper would have left behind", async () => {
		// The defect as a process tree: a shell with a `sleep` under it, which is what a `bun test`
		// under an expired `timeout` looked like for twenty minutes.
		const dir = mkdtempSync(join(tmpdir(), "pi-suite-bound-"));
		const record = join(dir, "grandchild");
		const lines: string[] = [];
		let grandchild = 0;
		try {
			const end = await runBound(
				{
					command: { file: "sh", args: ["-c", `sleep 30 & echo $! > ${record}; wait`] },
					seconds: 1,
					graceMs: 500,
				},
				{ ...defaultSeams, log: (line) => lines.push(line) },
			);
			expect(end).toEqual({ code: TIMED_OUT, reason: "deadline" });
			grandchild = Number(readFileSync(record, "utf-8").trim());
			expect(grandchild).toBeGreaterThan(0);
			expect(lines[0]).toContain("in its own process group");
			expect(lines[1]).toContain("reached its 1s bound");
			// The whole point: the signal reached the group, so the grandchild is gone too.
			await waitFor(() => !isPidAlive(grandchild), ENDED_MS);
			expect(isPidAlive(grandchild)).toBe(false);
		} finally {
			if (grandchild > 0) {
				try {
					process.kill(grandchild, "SIGKILL");
				} catch {
					// Already gone, which is the case passing.
				}
			}
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("the grace is five seconds, so a group gets a chance to end cleanly", () => {
		expect(GRACE_MS).toBe(5_000);
	});
});

/** How long a killed grandchild may take to be gone: a signal, not a shutdown. */
const ENDED_MS = 5_000;
