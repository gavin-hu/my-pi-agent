/**
 * The processes a daemon holds: spawn in its own group, reap to the `exit` write, escalate at the
 * deadline, and keep the stdin pipe a `send` writes to.
 *
 * Holding the child is the whole difference from a session-owned job. The close event *is* the
 * exit code while this daemon holds it, and a POSIX shell's `EXIT` trap records one for the daemon
 * that adopts the job after a crash; the handle is the proof a signal is ours to send, so nothing
 * guards it with a start-time token here; and the pipe is this process's, so `send` never has to
 * ask which session opened it. The store needs one fact per job from here — how it ended — and the
 * client three verbs: send, kill, forget.
 */

import type { ArmTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import {
	type KillTreeFn,
	type SpawnFn,
	type SpawnedProcess,
	type StdinSink,
	killChildTree,
} from "@gavin-hu/pi-bytefly/lib/host/spawn.ts";
import { STATUS_ENV, withExitTrap } from "../status.ts";
import type { JobExit } from "./records.ts";

/** One start attempt, once its id and log are ready: a command, where, and under what deadline. */
export interface ProcessAttempt {
	/** The id the job is filed under. */
	id: string;
	command: string;
	cwd: string;
	env: NodeJS.ProcessEnv;
	/** The file a POSIX shell records its exit code in; a Windows job keeps no status file. */
	statusPath: string;
	/** The descriptor the child inherits as both stdout and stderr. */
	logFd: number;
	/** Give the child a stdin pipe, so a later `send` can write to it. */
	stdin: boolean;
	/** Epoch ms after which the job is escalated; null when it has no deadline. */
	deadlineAt: number | null;
}

/** A job the daemon has a live handle for. */
export interface StartedProcess {
	id: string;
	/** The pid the spawn assigned, or null when it has not landed yet. */
	pid: number | null;
}

/** What a `send` did, or the sentence saying why it did not. */
export type SendOutcome = { ok: true; sent: number; closed: boolean } | { ok: false; refusal: string };

/** The seams a test doubles: the spawn, the tree kill, the clock, the grace, and the timer. */
export interface ProcessSeams {
	spawn: SpawnFn;
	killTree: KillTreeFn;
	now(): number;
	/** Grace before a SIGTERM escalates to SIGKILL. */
	graceMs(): number;
	/** Arm a one-shot timer; the production one is detached from the event loop. */
	arm: ArmTimer;
	/** Whether the shell has no `EXIT` trap, so a job there keeps no status file. */
	isWindows(): boolean;
}

/** Where a settled process goes: the store's `exit`, written once. */
export interface ProcessSink {
	/** The child closed or failed to spawn; write how it ended, once per job. */
	settled(id: string, exit: JobExit): void | Promise<void>;
}

export interface Processes {
	/** Spawn one job; throws the spawn error sentence, leaving no handle behind. */
	start(attempt: ProcessAttempt): StartedProcess;
	/** Write to a held job's stdin; a refusal sentence when there is no pipe to write to. */
	send(id: string, input: string, options?: { newline?: boolean; eof?: boolean }): SendOutcome;
	/** Signal a held job and arm the SIGKILL escalation; false when there is no live handle. */
	kill(id: string, signal: NodeJS.Signals): boolean;
	/** Whether a live handle for the job is held here. */
	holds(id: string): boolean;
	/** The pid of a held job, for the record that has to name it. */
	pidOf(id: string): number | null;
	/** Drop a handle whose exit is written; idempotent. */
	forget(id: string): void;
	/** Drop every handle and timer, without signalling anything: a daemon that is leaving. */
	close(): void;
}

/** One held child and the two timers that may be armed against it. */
interface Held {
	child: SpawnedProcess;
	pid: number | null;
	stdin: StdinSink | null;
	stdinOpen: boolean;
	/** True once the close or error event has been handed to the sink. */
	settled: boolean;
	cancelDeadline?: () => void;
	cancelEscalation?: () => void;
}

/** How a close event reads as an exit: a signal means killed, a non-zero code means failed. */
export function exitOf(code: number | null, signal: string | null, finishedAt: number): JobExit {
	if (signal !== null) return { status: "killed", code, signal, finishedAt };
	return { status: code === 0 ? "exited" : "failed", code, signal: null, finishedAt };
}

/** Send `signal` to a held child's tree; a process already gone is not an error to act on. */
function signalTree(handle: Held, signal: NodeJS.Signals, killTree: KillTreeFn): void {
	try {
		killChildTree(handle.child, signal, killTree);
	} catch {
		// The child is gone, or its group no longer has this pid; either way there is nobody to
		// tell, and the close event that follows is what the store records.
	}
}

export function createProcesses(seams: ProcessSeams, sink: ProcessSink): Processes {
	const handles = new Map<string, Held>();

	/** Hand a settled child to the sink once, and stop the timers that were aimed at it. */
	const finish = async (id: string, exit: JobExit): Promise<void> => {
		const handle = handles.get(id);
		if (handle === undefined || handle.settled) return;
		handle.settled = true;
		handle.stdinOpen = false;
		handle.cancelDeadline?.();
		handle.cancelDeadline = undefined;
		handle.cancelEscalation?.();
		handle.cancelEscalation = undefined;
		try {
			await sink.settled(id, exit);
		} catch {
			// A failed `exit` write is the daemon's to report. Letting it reject here would turn
			// one unwritable store into an unhandled rejection in the middle of a reap.
		}
	};

	const kill = (id: string, signal: NodeJS.Signals): boolean => {
		const handle = handles.get(id);
		if (handle === undefined || handle.settled) return false;
		handle.cancelEscalation?.();
		handle.cancelEscalation = undefined;
		signalTree(handle, signal, seams.killTree);
		// A SIGKILL is already final; anything else gets the configured grace to close first.
		if (signal === "SIGKILL") return true;
		handle.cancelEscalation = seams.arm(seams.graceMs(), () => {
			handle.cancelEscalation = undefined;
			if (!handle.settled) signalTree(handle, "SIGKILL", seams.killTree);
		});
		return true;
	};

	const start = (attempt: ProcessAttempt): StartedProcess => {
		const isWindows = seams.isWindows();
		const command = withExitTrap(attempt.command, isWindows);
		const env = isWindows ? attempt.env : { ...attempt.env, [STATUS_ENV]: attempt.statusPath };
		let child: SpawnedProcess;
		try {
			child = seams.spawn(command, {
				cwd: attempt.cwd,
				env,
				stdin: attempt.stdin,
				logFd: attempt.logFd,
			});
		} catch (error) {
			throw new Error(error instanceof Error ? error.message : String(error));
		}
		const pipe = attempt.stdin ? (child.stdin ?? null) : null;
		const handle: Held = {
			child,
			pid: typeof child.pid === "number" ? child.pid : null,
			stdin: pipe,
			stdinOpen: pipe !== null,
			settled: false,
		};
		if (pipe !== null) {
			const markClosed = (): void => {
				const current = handles.get(attempt.id);
				if (current !== undefined) current.stdinOpen = false;
			};
			pipe.on("error", markClosed);
			pipe.on("close", markClosed);
		}
		handles.set(attempt.id, handle);
		// A spawn that fails emits `error` and then `close`; `finish` keeps the second one from
		// overwriting what the first wrote.
		child.on("error", () => {
			void finish(attempt.id, { status: "failed", code: null, signal: null, finishedAt: seams.now() });
		});
		child.on("close", (code, signal) => {
			void finish(attempt.id, exitOf(code, signal, seams.now()));
		});
		if (attempt.deadlineAt !== null) {
			const delay = Math.max(0, attempt.deadlineAt - seams.now());
			handle.cancelDeadline = seams.arm(delay, () => {
				if (!handle.settled) kill(attempt.id, "SIGTERM");
			});
		}
		return { id: attempt.id, pid: handle.pid };
	};

	return {
		start,
		send: (id, input, options = {}) => {
			const handle = handles.get(id);
			if (handle === undefined || handle.settled) return { ok: false, refusal: `job ${id} is not running.` };
			if (handle.stdin === null) return { ok: false, refusal: `job ${id} has no stdin pipe.` };
			if (!handle.stdinOpen) return { ok: false, refusal: `job ${id} closed its stdin.` };
			const payload = input !== "" && options.newline !== false ? `${input}\n` : input;
			try {
				if (payload !== "") handle.stdin.write(payload);
				if (options.eof === true) {
					handle.stdin.end();
					handle.stdinOpen = false;
				}
			} catch {
				handle.stdinOpen = false;
				return { ok: false, refusal: `job ${id} closed its stdin.` };
			}
			return { ok: true, sent: input.length, closed: options.eof === true };
		},
		kill,
		holds: (id) => {
			const handle = handles.get(id);
			return handle !== undefined && !handle.settled;
		},
		pidOf: (id) => handles.get(id)?.pid ?? null,
		forget: (id) => {
			const handle = handles.get(id);
			if (handle === undefined) return;
			handle.cancelDeadline?.();
			handle.cancelEscalation?.();
			handles.delete(id);
		},
		close: () => {
			for (const handle of handles.values()) {
				handle.cancelDeadline?.();
				handle.cancelEscalation?.();
			}
			handles.clear();
		},
	};
}
