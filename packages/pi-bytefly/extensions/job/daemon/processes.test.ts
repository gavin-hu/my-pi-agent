import { afterEach, describe, expect, test } from "bun:test";
import { closeSync, openSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { FILE_MODE } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import { defaultTimer, type ArmTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import { defaultKillTree, defaultSpawn } from "@gavin-hu/pi-bytefly/lib/host/spawn.ts";
import { makeClock } from "../../../../../test/helpers/clock.ts";
import { tempDir } from "../../../../../test/helpers/env.ts";
import { makeTempTracker } from "../../../../../test/helpers/git.ts";
import { type JobChild, makeJobSpawn, settle, waitFor } from "../../../../../test/helpers/process.ts";
import { STATUS_ENV, withExitTrap } from "../status.ts";
import { createProcesses, exitOf, type ProcessAttempt, type ProcessSeams } from "./processes.ts";
import type { JobExit } from "./records.ts";

const temps = makeTempTracker();
afterEach(() => temps.flush());

/** An `ArmTimer` a test fires by hand, so a deadline or a grace costs no real time. */
function manualTimers() {
	const arms: Array<{ ms: number; run: () => void; cancelled: boolean }> = [];
	const arm: ArmTimer = (ms, run) => {
		const record = { ms, run, cancelled: false };
		arms.push(record);
		return () => {
			record.cancelled = true;
		};
	};
	return {
		arm,
		/** Every delay armed so far, in order. */
		delays: () => arms.map((record) => record.ms),
		/** Fire the newest arm that has not been cancelled. */
		fire: () =>
			arms
				.filter((record) => !record.cancelled)
				.at(-1)
				?.run(),
	};
}

/** A daemon's process layer over a scripted spawn, with every seam recording what it was asked. */
function harness(script?: (child: JobChild) => void, isWindows = false) {
	const { spawn, children } = makeJobSpawn(script);
	const exits: Array<{ id: string; exit: JobExit }> = [];
	const signals: Array<{ pid: number; signal: NodeJS.Signals; force: boolean }> = [];
	const clock = makeClock(1000);
	const timers = manualTimers();
	const processes = createProcesses(
		{
			spawn,
			killTree: (pid, signal, force) => {
				signals.push({ pid, signal, force: force === true });
			},
			now: clock.now,
			graceMs: () => 500,
			arm: timers.arm,
			isWindows: () => isWindows,
		},
		{
			settled: (id, exit) => {
				exits.push({ id, exit });
			},
		},
	);
	return { processes, children, exits, signals, clock, timers };
}

function attempt(overrides: Partial<ProcessAttempt> = {}): ProcessAttempt {
	return {
		id: "j1",
		command: "sleep 9",
		cwd: "/repo",
		env: {},
		statusPath: "/repo/jobs/j1/status",
		logFd: 21,
		stdin: false,
		deadlineAt: null,
		...overrides,
	};
}

describe("daemon processes", () => {
	test("a start spawns in the job's cwd with the log descriptor as its output", () => {
		const h = harness();
		const started = h.processes.start(attempt({ command: "bun test", logFd: 7, stdin: true }));
		const child = h.children[0];
		expect(started.id).toBe("j1");
		expect(started.pid).toBe(child?.pid ?? NaN);
		expect(child?.command).toBe(withExitTrap("bun test", false));
		expect(child?.command).toContain("trap '");
		expect(child?.options?.env?.[STATUS_ENV]).toBe("/repo/jobs/j1/status");
		expect(child?.cwd).toBe("/repo");
		expect(child?.options?.logFd).toBe(7);
		expect(child?.options?.stdin).toBe(true);
	});

	test("a Windows spawn keeps the command and sets no status path", () => {
		const h = harness(undefined, true);
		h.processes.start(attempt({ command: "bun test" }));
		expect(h.children[0]?.command).toBe("bun test");
		expect(h.children[0]?.options?.env?.[STATUS_ENV]).toBeUndefined();
	});

	test("a spawn that throws is a sentence and leaves no handle", () => {
		const h = harness();
		const failing = createProcesses(
			{
				spawn: () => {
					throw new Error("spawn sleep ENOENT");
				},
				killTree: () => {},
				now: h.clock.now,
				graceMs: () => 500,
				arm: h.timers.arm,
				isWindows: () => false,
			},
			{ settled: () => {} },
		);
		expect(() => failing.start(attempt())).toThrow("spawn sleep ENOENT");
		expect(failing.holds("j1")).toBe(false);
	});

	test("a close is the exit, written once whatever the second event says", async () => {
		const h = harness();
		h.processes.start(attempt());
		h.children[0]?.close(0);
		await settle();
		h.children[0]?.close(1);
		await settle();
		expect(h.exits).toEqual([{ id: "j1", exit: exitOf(0, null, 1000) }]);
		expect(h.processes.holds("j1")).toBe(false);
	});

	test("a non-zero code is failed, and a signal is killed", async () => {
		const h = harness();
		h.processes.start(attempt({ id: "j1" }));
		h.processes.start(attempt({ id: "j2" }));
		h.children[0]?.close(3);
		h.children[1]?.close(null, "SIGKILL");
		await settle();
		expect(h.exits.map((entry) => entry.exit)).toEqual([
			{ status: "failed", code: 3, signal: null, finishedAt: 1000 },
			{ status: "killed", code: null, signal: "SIGKILL", finishedAt: 1000 },
		]);
	});

	test("a spawn error settles failed before any close event", async () => {
		const h = harness();
		h.processes.start(attempt());
		h.children[0]?.fail();
		h.children[0]?.close(1);
		await settle();
		expect(h.exits).toEqual([{ id: "j1", exit: { status: "failed", code: null, signal: null, finishedAt: 1000 } }]);
	});

	test("a deadline signals the tree now and escalates at the grace", () => {
		const h = harness();
		h.processes.start(attempt({ deadlineAt: 1000 }));
		const pid = h.children[0]?.pid ?? NaN;
		expect(h.timers.delays()).toEqual([0]);
		h.timers.fire();
		expect(h.signals).toEqual([{ pid, signal: "SIGTERM", force: false }]);
		expect(h.timers.delays()).toEqual([0, 500]);
		h.timers.fire();
		expect(h.signals).toEqual([
			{ pid, signal: "SIGTERM", force: false },
			{ pid, signal: "SIGKILL", force: true },
		]);
	});

	test("a kill escalates after the grace, and a SIGKILL is already final", () => {
		const h = harness();
		h.processes.start(attempt());
		expect(h.processes.kill("j1", "SIGTERM")).toBe(true);
		expect(h.timers.delays()).toEqual([500]);
		expect(h.processes.kill("j1", "SIGKILL")).toBe(true);
		// The pending escalation was cancelled by the final signal rather than left armed.
		expect(h.timers.delays()).toEqual([500]);
		h.processes.kill("j1", "SIGTERM");
		expect(h.timers.delays()).toEqual([500, 500]);
		expect(h.signals.map((sent) => sent.signal)).toEqual(["SIGTERM", "SIGKILL", "SIGTERM"]);
	});

	test("a settled job answers no kill, and its deadline no longer fires", async () => {
		const h = harness();
		h.processes.start(attempt({ deadlineAt: 4000 }));
		h.children[0]?.close(0);
		await settle();
		expect(h.processes.kill("j1", "SIGTERM")).toBe(false);
		expect(h.signals).toEqual([]);
		expect(h.timers.delays()).toEqual([3000]);
	});

	test("send writes a line, honours newline:false, and eof closes the pipe", () => {
		const h = harness();
		h.processes.start(attempt({ stdin: true }));
		expect(h.processes.send("j1", "hello")).toEqual({ ok: true, sent: 5, closed: false });
		expect(h.processes.send("j1", "raw", { newline: false })).toEqual({ ok: true, sent: 3, closed: false });
		expect(h.children[0]?.stdinSink?.text).toBe("hello\nraw");
		expect(h.processes.send("j1", "", { eof: true })).toEqual({ ok: true, sent: 0, closed: true });
		expect(h.children[0]?.stdinSink?.ended).toBe(true);
		expect(h.processes.send("j1", "again")).toEqual({ ok: false, refusal: "job j1 closed its stdin." });
	});

	test("a job started without stdin refuses a send instead of writing nowhere", () => {
		const h = harness();
		h.processes.start(attempt());
		expect(h.processes.send("j1", "hello")).toEqual({ ok: false, refusal: "job j1 has no stdin pipe." });
		expect(h.processes.send("j9", "hello")).toEqual({ ok: false, refusal: "job j9 is not running." });
	});

	test("a pipe the child closed is a refusal rather than a throw", () => {
		const h = harness();
		h.processes.start(attempt({ stdin: true }));
		h.children[0]?.stdin?.end();
		expect(h.processes.send("j1", "hello")).toEqual({ ok: false, refusal: "job j1 closed its stdin." });
	});

	test("forget drops the handle, and close drops every handle without signalling", () => {
		const h = harness();
		h.processes.start(attempt({ id: "j1" }));
		h.processes.start(attempt({ id: "j2" }));
		expect(h.processes.pidOf("j1")).toBe(h.children[0]?.pid ?? NaN);
		h.processes.forget("j1");
		expect(h.processes.holds("j1")).toBe(false);
		expect(h.processes.pidOf("j1")).toBeNull();
		h.processes.close();
		expect(h.processes.holds("j2")).toBe(false);
		expect(h.signals).toEqual([]);
		expect(h.children[1]?.killed).toBe(false);
	});

	test.skipIf(process.platform === "win32")(
		"a real shell writes to the inherited descriptor and closes as exited",
		async () => {
			const dir = temps.track(tempDir("pi-jobs-process-"));
			const logPath = join(dir, "log");
			const fd = openSync(logPath, "a", FILE_MODE);
			const clock = makeClock(1000);
			const exits: JobExit[] = [];
			const seams: ProcessSeams = {
				spawn: defaultSpawn,
				killTree: defaultKillTree,
				now: clock.now,
				graceMs: () => 200,
				arm: defaultTimer,
				isWindows: () => false,
			};
			const processes = createProcesses(seams, {
				settled: (_id, exit) => {
					exits.push(exit);
				},
			});
			try {
				const started = processes.start(
					attempt({
						command: "printf 'hello from sh\\n'",
						cwd: dir,
						env: process.env,
						statusPath: join(dir, "status"),
						logFd: fd,
					}),
				);
				expect(typeof started.pid).toBe("number");
				await waitFor(() => exits.length === 1);
				expect(exits[0]).toEqual({ status: "exited", code: 0, signal: null, finishedAt: 1000 });
				expect(readFileSync(logPath, "utf-8")).toBe("hello from sh\n");
				expect(processes.holds("j1")).toBe(false);
			} finally {
				processes.close();
				closeSync(fd);
			}
		},
	);
});
