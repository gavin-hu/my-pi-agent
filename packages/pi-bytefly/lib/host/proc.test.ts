/**
 * The platform's process seams: spawn and kill-plan construction. No process is started here:
 * every decision is taken from its argument and every command runs through an injected seam.
 */

/**
 * The process capability: the shell-escape rule, the spawn and kill seams, the
 * bounded-concurrency pool, and the one-shot timer.
 *
 * No process is started here: every platform decision is taken from its argument
 * and every command runs through an injected seam. The one production default
 * covered is the timer's cancellation, which needs no clock.
 */

import { describe, expect, test } from "bun:test";

import {
	applyKillPlan,
	defaultSpawn,
	detachedSpawnOptions,
	isPidAlive,
	killChildTree,
	killPlan,
	spawnOptions,
	startTokenOf,
} from "./spawn.ts";

const POSIX = "linux";
const WINDOWS = "win32";

// --- The shell-escape rule --------------------------------------------------

describe("spawnOptions", () => {
	test("is a shell in its own process group off Windows", () => {
		const options = spawnOptions({ cwd: "/work" }, POSIX);
		expect(options.shell).toBe(true);
		expect(options.detached).toBe(true);
		expect(options.windowsHide).toBe(true);
		expect(options.cwd).toBe("/work");
	});

	test("is not detached on Windows, which has no process group", () => {
		const windows = spawnOptions({ cwd: "/work" }, WINDOWS);
		expect(windows.detached).toBe(false);
		expect(windows.windowsHide).toBe(true);
	});

	test("detached launchers hide their console window too", () => {
		expect(detachedSpawnOptions()).toEqual({ detached: true, windowsHide: true, stdio: "ignore" });
	});

	test("closes stdin by default so a read exits instead of blocking", () => {
		expect(spawnOptions({ cwd: "/work" }, POSIX).stdio).toEqual(["ignore", "pipe", "pipe"]);
	});

	test("opens a stdin pipe only when asked", () => {
		expect(spawnOptions({ cwd: "/work", stdin: true }, POSIX).stdio).toEqual(["pipe", "pipe", "pipe"]);
	});

	test("keeps no output pipe for a child that writes its own log", () => {
		expect(spawnOptions({ cwd: "/work", detachOutput: true }, POSIX).stdio).toEqual(["ignore", "ignore", "ignore"]);
		expect(spawnOptions({ cwd: "/work", detachOutput: true, stdin: true }, POSIX).stdio).toEqual([
			"pipe",
			"ignore",
			"ignore",
		]);
	});

	test("hands a child the log descriptor in place of both output pipes", () => {
		expect(spawnOptions({ cwd: "/work", logFd: 17 }, POSIX).stdio).toEqual(["ignore", 17, 17]);
		expect(spawnOptions({ cwd: "/work", logFd: 17, stdin: true }, POSIX).stdio).toEqual(["pipe", 17, 17]);
	});

	test("a log descriptor wins over detachOutput, which says only that no pipe is kept", () => {
		expect(spawnOptions({ cwd: "/work", logFd: 3, detachOutput: true }, POSIX).stdio).toEqual(["ignore", 3, 3]);
	});

	test("passes the environment through untouched", () => {
		const env = { PI_JOB_LOG: "/logs/j1.log" };
		expect(spawnOptions({ cwd: "/work", env }, POSIX).env).toBe(env);
	});

	test("runs a binary asked with its own argv without a shell", () => {
		expect(spawnOptions({ cwd: "/work", shell: false }, POSIX).shell).toBe(false);
	});
});

describe("startTokenOf", () => {
	test("reads the live process's start time on this host", () => {
		const token = startTokenOf(process.pid);
		expect(typeof token).toBe("string");
		expect(token?.length).toBeGreaterThan(0);
	});
});

describe("real spawn and tree kill", () => {
	test("spawns a shell child and kills its tree", async () => {
		const child = defaultSpawn(`"${process.execPath}" -e "setInterval(() => {}, 1000)"`, {
			cwd: process.cwd(),
		});
		expect(child.pid).toBeDefined();
		const closed = new Promise<void>((resolve, reject) => {
			child.on("close", () => resolve());
			child.on("error", (error) => reject(error));
		});
		killChildTree(child, "SIGKILL");
		await closed;
	});
});

describe("killPlan", () => {
	test("signals the process group, then the pid", () => {
		expect(killPlan(4242, false, POSIX)).toEqual({ targets: [-4242, 4242] });
	});

	test("carries the signal rather than a force flag on POSIX", () => {
		expect(killPlan(4242, true, POSIX)).toEqual({ targets: [-4242, 4242] });
	});

	test("runs taskkill on Windows, forcing it when asked", () => {
		expect(killPlan(4242, false, WINDOWS)).toEqual({
			command: { file: "taskkill", args: ["/pid", "4242", "/T"] },
			targets: [],
		});
		expect(killPlan(4242, true, WINDOWS).command?.args).toEqual(["/pid", "4242", "/T", "/F"]);
	});
});

describe("applyKillPlan", () => {
	/** Host seams that record signals and programs, answering `behaviour`. */
	function host(behaviour: (pid: number, signal: string) => Error | undefined) {
		const kills: Array<{ pid: number; signal: string }> = [];
		const runs: Array<{ file: string; args: string[] }> = [];
		return {
			kills,
			runs,
			seams: {
				kill: (pid: number, signal: NodeJS.Signals) => {
					kills.push({ pid, signal });
					const error = behaviour(pid, signal);
					if (error) throw error;
					return true;
				},
				run: (file: string, args: string[]) => {
					runs.push({ file, args });
					return undefined;
				},
			},
		};
	}

	/** An errno-shaped failure, the way `process.kill` reports one. */
	function errno(code: string): Error {
		return Object.assign(new Error(code), { code });
	}

	test("stops after the group attempt succeeds", () => {
		const { kills, seams } = host(() => undefined);
		applyKillPlan(killPlan(4242, false, POSIX), "SIGTERM", seams);
		expect(kills).toEqual([{ pid: -4242, signal: "SIGTERM" }]);
	});

	test("falls back to the pid when the group is not there", () => {
		const { kills, seams } = host((pid) => (pid === -4242 ? errno("ESRCH") : undefined));
		applyKillPlan(killPlan(4242, false, POSIX), "SIGTERM", seams);
		expect(kills).toEqual([
			{ pid: -4242, signal: "SIGTERM" },
			{ pid: 4242, signal: "SIGTERM" },
		]);
	});

	test("swallows an ESRCH on the fallback, because the pid is already gone", () => {
		const { seams } = host(() => errno("ESRCH"));
		expect(() => applyKillPlan(killPlan(4242, false, POSIX), "SIGKILL", seams)).not.toThrow();
	});

	test("reports a group failure that is not a missing pid", () => {
		const { kills, seams } = host(() => errno("EPERM"));
		expect(() => applyKillPlan(killPlan(4242, false, POSIX), "SIGTERM", seams)).toThrow("EPERM");
		expect(kills).toHaveLength(1);
	});

	test("reports a fallback failure that is not a missing pid", () => {
		const { kills, seams } = host((pid) => (pid === -4242 ? errno("ESRCH") : errno("EPERM")));
		expect(() => applyKillPlan(killPlan(4242, false, POSIX), "SIGTERM", seams)).toThrow("EPERM");
		expect(kills).toHaveLength(2);
	});

	test("runs the command instead of signalling on Windows", () => {
		const { kills, runs, seams } = host(() => undefined);
		applyKillPlan(killPlan(4242, true, WINDOWS), "SIGTERM", seams);
		expect(kills).toEqual([]);
		expect(runs).toEqual([{ file: "taskkill", args: ["/pid", "4242", "/T", "/F"] }]);
	});
});

describe("killChildTree", () => {
	/** A tree-kill seam that records what it was asked to signal. */
	function recorder() {
		const sent: Array<{ pid: number; signal: string; force: boolean | undefined }> = [];
		return {
			sent,
			killTree: (pid: number, signal: NodeJS.Signals, force?: boolean) => {
				sent.push({ pid, signal, force });
			},
		};
	}

	test("signals the pid's tree, not the pid alone", () => {
		const { sent, killTree } = recorder();
		killChildTree({ pid: 4242, kill: () => true }, "SIGTERM", killTree);
		expect(sent).toEqual([{ pid: 4242, signal: "SIGTERM", force: false }]);
	});

	test("forces the hard kill, which is the /F Windows needs", () => {
		const { sent, killTree } = recorder();
		killChildTree({ pid: 4242, kill: () => true }, "SIGKILL", killTree);
		expect(sent).toEqual([{ pid: 4242, signal: "SIGKILL", force: true }]);
	});

	test("falls back to the child itself when no pid was assigned", () => {
		const { sent, killTree } = recorder();
		const signals: string[] = [];
		killChildTree(
			{
				kill: (signal = "SIGTERM") => {
					signals.push(signal);
					return true;
				},
			},
			"SIGTERM",
			killTree,
		);
		expect(signals).toEqual(["SIGTERM"]);
		expect(sent).toEqual([]);
	});
});

describe("isPidAlive", () => {
	/** A probe that always throws `code`. */
	function failing(code: string): () => boolean {
		const error = Object.assign(new Error(code), { code });
		return () => {
			throw error;
		};
	}

	test("accepts a probe that does not throw", () => {
		expect(isPidAlive(4242, () => true)).toBe(true);
	});

	test("treats EPERM as alive, since the pid exists but is not ours", () => {
		expect(isPidAlive(1, failing("EPERM"))).toBe(true);
	});

	test("treats ESRCH as gone", () => {
		expect(isPidAlive(4242, failing("ESRCH"))).toBe(false);
	});

	test("refuses an id no process can have, without probing", () => {
		let probed = false;
		const probe = (): boolean => {
			probed = true;
			return true;
		};
		expect(isPidAlive(0, probe)).toBe(false);
		expect(isPidAlive(-1, probe)).toBe(false);
		expect(isPidAlive(Number.NaN, probe)).toBe(false);
		expect(isPidAlive(Number.POSITIVE_INFINITY, probe)).toBe(false);
		expect(probed).toBe(false);
	});
});

// --- Bounded concurrency ----------------------------------------------------
