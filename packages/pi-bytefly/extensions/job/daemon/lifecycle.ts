/**
 * The daemon's job-handle and idle lifecycle: the log descriptors and live children it holds,
 * the exits waiting for their record to land, the idle timer, and the session-release policy.
 *
 * A job's handles live only while this daemon holds them: a log descriptor is closed and dropped
 * when the job settles, and a session closing keeps what its jobs asked to keep (`detached`) and
 * signals the rest. The idle timer is armed only when no connection and no live job remain.
 */

import type { JobRecord } from "../types.ts";
import type { JobExit, JobRecords } from "./records.ts";
import type { Processes } from "./processes.ts";
import type { JobLog } from "./logs.ts";
import type { RowReader } from "./rows.ts";
import type { DaemonLimits, DaemonSeams } from "./config.ts";

export interface LifecycleOptions {
	limits: DaemonLimits;
	seams: DaemonSeams;
	records: JobRecords;
	processes: Processes;
	connectionCount(): number;
	/** Whether a connection still holds this session's lease, so closing one socket does not release it. */
	leased(sessionId: string): boolean;
	rowOf: RowReader;
	announce(job: JobRecord): void;
	onIdle?: () => void;
}

export interface Lifecycle {
	/** Track a started job's log and live handle. */
	begin(id: string, log: JobLog): void;
	/** Drop a job's handle and close its log, when a start fails or its exit is written. */
	drop(id: string): void;
	logOf(id: string): JobLog | undefined;
	runningCount(): number;
	/** The child closed before or after its facts landed: keep the exit, flush it once the facts exist. */
	handleExit(id: string, exit: JobExit): Promise<void>;
	flushExit(id: string): Promise<void>;
	scheduleIdle(): void;
	cancelIdle(): void;
	/** A session has gone: keep what it asked to keep, and signal the rest. */
	release(sessionId: string | null): Promise<void>;
	close(): void;
}

export function createLifecycle(options: LifecycleOptions): Lifecycle {
	const { limits, seams, records, processes } = options;
	/** The log descriptor the daemon keeps per running job, so a trim needs no rename. */
	const logs = new Map<string, JobLog>();
	/** Jobs this daemon holds a live child for; the store's unsettled rows may outlive a crash. */
	const running = new Set<string>();
	/** An exit a job wrote before its `meta.json` landed, flushed by the start that publishes it. */
	const early = new Map<string, JobExit>();
	let idleCancel: (() => void) | undefined;
	let closed = false;

	const cancelIdle = (): void => {
		idleCancel?.();
		idleCancel = undefined;
	};

	/** Arm the idle exit, or clear it: a job and a connection are each a reason to stay. */
	const scheduleIdle = (): void => {
		cancelIdle();
		if (closed || options.connectionCount() > 0 || running.size > 0) return;
		idleCancel = seams.arm(limits.daemonIdleMs, () => {
			idleCancel = undefined;
			options.onIdle?.();
		});
	};

	/**
	 * Write a job's exit once its facts are on disk, then tell the store's readers: a child can close
	 * before the `meta.json` of the start that spawned it has landed, and the exit waits for it.
	 */
	const flushExit = async (id: string): Promise<void> => {
		const exit = early.get(id);
		if (exit === undefined) return;
		if ((await records.read(id)) === undefined) return;
		early.delete(id);
		if (!(await records.settle(id, exit))) return;
		running.delete(id);
		const log = logs.get(id);
		if (log !== undefined) {
			log.close();
			logs.delete(id);
		}
		processes.forget(id);
		const stored = await records.read(id);
		if (stored !== undefined) options.announce(await options.rowOf(stored));
		// A prune that cannot write is a row kept one settle longer, not this reap's failure to report.
		await records.prune(limits.maxJobs).catch(() => []);
		scheduleIdle();
	};

	return {
		begin(id: string, log: JobLog): void {
			running.add(id);
			logs.set(id, log);
		},
		drop(id: string): void {
			running.delete(id);
			const log = logs.get(id);
			if (log !== undefined) {
				log.close();
				logs.delete(id);
			}
		},
		logOf(id: string): JobLog | undefined {
			return logs.get(id);
		},
		runningCount(): number {
			return running.size;
		},
		handleExit(id: string, exit: JobExit): Promise<void> {
			early.set(id, exit);
			return flushExit(id);
		},
		flushExit,
		scheduleIdle,
		cancelIdle,
		async release(sessionId: string | null): Promise<void> {
			if (sessionId === null) {
				scheduleIdle();
				return;
			}
			// A reload opens its replacement connection before the old socket closes: a lease still
			// held for this session is the session still here, so its jobs are not released.
			if (options.leased(sessionId)) {
				scheduleIdle();
				return;
			}
			for (const stored of await records.list()) {
				if (stored.owner !== sessionId) continue;
				if (stored.facts.detached || stored.exit !== null) continue;
				// The close event writes the exit as killed; signalling here only starts that.
				processes.kill(stored.facts.id, "SIGTERM");
			}
			scheduleIdle();
		},
		close(): void {
			closed = true;
			cancelIdle();
			for (const log of logs.values()) log.close();
			logs.clear();
		},
	};
}
