/**
 * Shared fake child-process doubles.
 *
 * The job and subagent suites spawn processes with different `SpawnFn`
 * signatures and consume stdout with different encodings, so there are two
 * child doubles here; `waitFor` is shared, and `./wait-site.ts` names the test
 * behind a wait that ran out.
 */

import { EventEmitter } from "node:events";
import type { ChildProcess, SpawnOptions } from "node:child_process";
import { cpus, loadavg } from "node:os";
import type { Readable } from "node:stream";
import { waitCeilingMs } from "./budget.ts";
import { waitTimeoutMessage } from "./wait-site.ts";
import type {
	KillTreeFn,
	LivenessFn,
	SpawnFn,
	SpawnedProcess,
	SpawnOptions as HostSpawnOptions,
	StartTokenFn,
} from "@gavin-hu/pi-bytefly/lib/host/spawn.ts";
import type { SpawnFn as SubagentSpawnFn } from "@gavin-hu/pi-bytefly/extensions/subagent/types.ts";

/** A recording stand-in for a job's stdin pipe. */
export class FakeStdin extends EventEmitter {
	writes: string[] = [];
	ended = false;
	destroyed = false;
	/** Throw on the next write, as a child that closed its end does. */
	failWith?: Error;

	write(chunk: string): boolean {
		if (this.failWith) {
			const error = this.failWith;
			this.failWith = undefined;
			throw error;
		}
		this.writes.push(String(chunk));
		return true;
	}

	end(): void {
		this.ended = true;
		this.emit("close");
	}

	destroy(): void {
		this.destroyed = true;
	}

	/** Everything written so far, joined. */
	get text(): string {
		return this.writes.join("");
	}
}

/** A scriptable stand-in for a background job process. */
export class JobChild extends EventEmitter implements SpawnedProcess {
	static nextPid = 5000;
	pid = JobChild.nextPid++;
	stdout = new EventEmitter() as unknown as Readable;
	stderr = new EventEmitter() as unknown as Readable;
	/** The stdin double, present only when the job was spawned with `stdin: true`. */
	stdinSink: FakeStdin | null = null;
	killed = false;
	signals: string[] = [];
	command = "";
	cwd = "";
	options: HostSpawnOptions | undefined;
	unrefed = false;

	get stdin(): FakeStdin | null {
		return this.stdinSink;
	}

	unref(): void {
		this.unrefed = true;
	}

	kill(signal: NodeJS.Signals = "SIGTERM"): boolean {
		this.killed = true;
		this.signals.push(signal);
		return true;
	}

	/** Emit stdout data. */
	write(text: string): void {
		this.stdout.emit("data", Buffer.from(text));
	}

	/** Emit raw stdout bytes, to model a read boundary inside a character. */
	writeBytes(bytes: Uint8Array): void {
		this.stdout.emit("data", Buffer.from(bytes));
	}

	/** Emit stderr data. */
	emitStderr(text: string): void {
		this.stderr.emit("data", Buffer.from(text));
	}

	/** Emit a close event. */
	close(code: number | null = 0, signal: string | null = null): void {
		this.emit("close", code, signal);
	}

	/** Emit a spawn-time error; a caller that models Node's close sends it next. */
	fail(message: string | Error = "spawn failed"): void {
		this.emit("error", typeof message === "string" ? new Error(message) : message);
	}
}

export interface FakeJobSpawn {
	spawn: SpawnFn;
	children: JobChild[];
}

/** Build a job `SpawnFn` that records children and runs `script` in a microtask. */
export function makeJobSpawn(script?: (child: JobChild) => void): FakeJobSpawn {
	const children: JobChild[] = [];
	const spawn: SpawnFn = (command, options) => {
		const child = new JobChild();
		child.command = command;
		child.cwd = options.cwd;
		child.options = options;
		if (options.stdin) child.stdinSink = new FakeStdin();
		children.push(child);
		queueMicrotask(() => script?.(child));
		return child;
	};
	return { spawn, children };
}

export type { KillTreeFn, LivenessFn, SpawnFn, StartTokenFn };

/** A scriptable stand-in for a spawned `pi` subagent process. */
export class SubagentChild extends EventEmitter {
	stdout = new EventEmitter();
	stderr = new EventEmitter();
	/** Set only by a case that drives the tree kill; with no pid the runner signals the child. */
	pid?: number;
	killed = false;
	killSignals: NodeJS.Signals[] = [];
	command = "";
	args: string[] = [];
	options: SpawnOptions | undefined;

	kill(signal: NodeJS.Signals = "SIGTERM"): boolean {
		this.killed = true;
		this.killSignals.push(signal);
		return true;
	}

	/** Emit one complete stdout line. */
	line(value: unknown): void {
		const text = typeof value === "string" ? value : JSON.stringify(value);
		this.stdout.emit("data", `${text}\n`);
	}

	write(text: string): void {
		this.stdout.emit("data", text);
	}

	emitStderr(text: string): void {
		this.stderr.emit("data", text);
	}

	close(code: number | null = 0, signal: string | null = null): void {
		this.emit("close", code, signal);
	}

	/** Emit a spawn-time error and then a close, as Node does. */
	fail(error: Error = new Error("spawn failed")): void {
		this.emit("error", error);
		this.emit("close", 1);
	}
}

export interface FakeSubagentSpawn {
	spawn: SubagentSpawnFn;
	children: SubagentChild[];
}

/**
 * Build a subagent `SpawnFn` that records children and, once the caller has
 * attached its listeners, runs `script` in a microtask.
 */
export function makeSubagentSpawn(
	script?: (child: SubagentChild, args: string[], options: SpawnOptions) => void,
): FakeSubagentSpawn {
	const children: SubagentChild[] = [];
	const spawn: SubagentSpawnFn = (command, args, options) => {
		const child = new SubagentChild();
		child.command = command;
		child.args = args;
		child.options = options;
		children.push(child);
		queueMicrotask(() => script?.(child, args, options));
		return child as unknown as ChildProcess;
	};
	return { spawn, children };
}

/**
 * Let pending work run. With `ms` omitted this yields the macrotask queue once
 * so already-scheduled continuations settle; with `ms` it waits real time for
 * a short injected timer (for example a job's kill grace). Tests use this
 * instead of `setTimeout` so the banned-pattern check stays meaningful.
 */
export async function settle(ms = 0): Promise<void> {
	await new Promise<void>((resolve) => setTimeout(resolve, ms));
}

/**
 * How a caller states the wait it wants: the clock it is measured on, and the most it may spend.
 */
export interface WaitOptions {
	/** The clock the deadline is measured on; `Date.now` unless a case drives one. */
	clock?: () => number;
	/**
	 * The caller's own bound, when it holds a deadline it shares with another wait.
	 *
	 * Without it the wait is retried to `waitCeilingMs(budgetMs)` — four times its quiet cost. With
	 * it, that number is the deadline: a caller that took what an earlier wait left has already said
	 * how much of the case is its own, and a factor applied over it is how a pair of waits spends a
	 * 60 s case twice.
	 */
	ceilingMs?: number;
}

/**
 * Wait until `predicate` holds, or throw once `budgetMs` has been retried to its ceiling.
 *
 * The budget is elapsed time, not a count of macrotask turns, because what these
 * predicates wait on is the host, not injected time: a run writes a temp prompt
 * file through the process-wide file queue before it spawns, and a loaded machine
 * can take longer over that write than any fixed number of ~1 ms turns. A turn
 * count turns such a wait into a coin flip on runner load; the work always
 * finishes. The wall clock is right here for that reason, and this helper is the
 * one place that reads it.
 *
 * The budget is the wait's *quiet* cost, not the moment it fails: a wait that outlives it keeps
 * polling to `waitCeilingMs(budgetMs)`, so a busy machine costs a slow case rather than a red
 * gate. A passing wait is unchanged — it returns when its predicate holds — so nothing pays for
 * this except a failure, and a genuine one now reds at the ceiling instead: which is why the
 * report names both numbers and the host's load at the throw.
 *
 * `options.ceilingMs` is the bound for a caller that has one of its own — a deadline it shares with
 * another wait, say — and it is honoured as given rather than multiplied (`helpers/budget.ts`).
 *
 * Prefer `settle` plus an assertion when the completion point is known.
 *
 * The predicate may be async, so a case that has to read the thing it waits on — a page drawn in
 * a browser, a file another process writes — polls it through this clock instead of sleeping for a
 * guessed interval. `String(predicate)` in the report is the source, so the wait still names itself.
 */
export async function waitFor(
	predicate: () => boolean | Promise<boolean>,
	budgetMs = 2000,
	options: WaitOptions = {},
): Promise<void> {
	const clock = options.clock ?? Date.now;
	// Taken here, not at the deadline: past the first `await` the async stack is
	// truncated to this helper, and a report that names no caller is the failure
	// this one exists to prevent.
	const stack = new Error("waitFor timeout").stack ?? "";
	const started = clock();
	const ceilingMs = waitCeilingMs(Math.max(1, budgetMs), options.ceilingMs);
	const deadline = started + ceilingMs;
	while (!(await predicate())) {
		const now = clock();
		if (now >= deadline) {
			const report = await waitTimeoutMessage({
				budgetMs,
				ceilingMs,
				elapsedMs: now - started,
				load: hostLoad(),
				predicate: String(predicate),
				stack,
			});
			throw new Error(report);
		}
		await settle();
	}
}

/**
 * What the machine was doing when a wait ran out, for a report that has to separate load from bug.
 *
 * Read at the throw rather than at the start, because it is evidence about the moment the wait
 * gave up. Windows reports no load average, so it reads 0 there and `helpers/wait-site.ts` drops
 * the clause rather than printing a false zero.
 */
function hostLoad(): { load1: number; cores: number } {
	return { load1: loadavg()[0] ?? 0, cores: cpus().length };
}

/**
 * The windows the tree's cases declare: a `settle` whose length is a decision, named once here.
 *
 * A window asserts that something has *not* arrived, which no predicate can wait for, so it stays a
 * clock — but a bare number is the copy-paste form the wait gate refuses. Each name says what the
 * window is for, and `wait-budget.test.ts` holds the count of sites that use them (#1436).
 */
/** A review that must stay open: the case reads `pending` rather than a settle. */
export const WINDOW_MS = 20;
/** The same window where the review waits on a decision that is slower to arrive. */
export const PENDING_MS = 50;
/** A torn-down stream given time to finish closing before the case reads an absence. */
export const TEARDOWN_MS = 50;
/** A stream given time to stay silent: the absence a frame makes when nothing is posted. */
export const SILENT_MS = 60;
/** A driven tick's quiet: it settled nothing more, or added no second notice. */
export const QUIET_MS = 30;
/** A tab that just attached, given time to show it did not arm the idle grace. */
export const ATTACH_MS = 150;
/** The gap between driven ticks, so each tick's async read lands before the next is fired. */
export const TICK_MS = 5;
/** The window after a failed stamp, so the retry one tick later is news again. */
export const STAMP_MS = 10;
/** A gap between two writes, so the second moves the stamp the first left: a clock, not a wait. */
export const MTIME_MS = 2;
/** An unrelated worktree event, given time to prove it did not reroot the page. */
export const REROOT_MS = 25;
/** A probe's own work delay: the concurrency limit is the subject, not a write. */
export const WORK_MS = 1;
/** A cleared deadline, given time to show it cannot fire. */
export const DEADLINE_MS = 20;
/** An armed escalation past a closed child, given time to show it does not fire. */
export const ESCALATION_MS = 60;
