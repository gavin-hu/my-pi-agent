/**
 * Adoption: the rows a daemon that is gone left saying `running`.
 *
 * A row settles when `exit` is there, so a daemon that dies before reaping its child leaves one
 * that no close event can ever finish. The next daemon to bind cannot recover the handle, but it
 * can answer the two questions the handle stood for: does the pid still run, and is it still the
 * job's own? A pid that is gone, or one whose start token now names another program, is a job that
 * ended unwatched — settled here with the code its shell recorded, or `unknown` when nothing did.
 *
 * A pid that is alive and still the job's is left alone: its child may outlive the daemon, and the
 * daemon that binds next is the one to settle it when it finally exits. Adoption never signals,
 * because a pid it cannot prove is the job's is not its to touch.
 *
 * That last case is why adoption repeats: a replacement daemon binds while the killed one's child
 * still runs, so `createSettler` re-asks liveness every second and settles the row when it turns.
 */

import type { ArmTimer } from "@gavin-hu/pi-bytefly/lib/host/timer.ts";
import type { LivenessFn, StartTokenFn } from "@gavin-hu/pi-bytefly/lib/host/spawn.ts";
import { statusPathFor } from "../paths.ts";
import { readExitStatus } from "../status.ts";
import { createRecords, type JobExit, type JobFacts, type JobRecords, type StoredJob } from "./records.ts";

/** The evidence an adoption reads: liveness, ownership, the shell's code, and the clock. */
export interface AdoptOptions {
	dir: string;
	alive: LivenessFn;
	owns(facts: JobFacts): boolean;
	/** The code the job's shell recorded; defaults to the status file in its directory. */
	readCode?(id: string): number | undefined;
	now: number;
}

/** {@link AdoptOptions} with the status-file read filled in. */
export interface AdoptRule {
	alive(pid: number): boolean;
	owns(facts: JobFacts): boolean;
	readCode(id: string): number | undefined;
	now: number;
}

/** Whether a record's pid is still the job's: no token, no answer, or the same token means yes. */
export function ownsPid(facts: JobFacts, startToken: StartTokenFn): boolean {
	if (facts.pid === null || facts.startToken === null) return true;
	const current = startToken(facts.pid);
	return current === undefined || current === facts.startToken;
}

/** The adoption options a daemon builds from its store, liveness, token, and clock. */
export function adoptOptions(dir: string, alive: LivenessFn, startToken: StartTokenFn, now: number): AdoptOptions {
	return { dir, alive, owns: (facts) => ownsPid(facts, startToken), now };
}

export function adoptRule(options: AdoptOptions): AdoptRule {
	return {
		alive: options.alive,
		owns: options.owns,
		readCode: options.readCode ?? ((id) => readExitStatus(statusPathFor(options.dir, id))),
		now: options.now,
	};
}

/** Whether a running row's process is gone or the pid now belongs to another program. */
function adoptable(stored: StoredJob, rule: AdoptRule): boolean {
	if (stored.exit !== null) return false;
	const { facts } = stored;
	if (facts.pid === null || !rule.alive(facts.pid)) return true;
	return !rule.owns(facts);
}

/** The exit an unwatched job settles in: its shell's code when it left one, else `unknown`. */
function adoptedExit(stored: StoredJob, rule: AdoptRule): JobExit {
	const code = rule.readCode(stored.facts.id);
	if (code === undefined) return { status: "unknown", code: null, signal: null, finishedAt: rule.now };
	return { status: code === 0 ? "exited" : "failed", code, signal: null, finishedAt: rule.now };
}

/**
 * Settle one running row when its process is gone or its pid was reused; answer how it reads now.
 *
 * The store writes `exit` once, so a row another writer settled while this one decided stays as
 * that writer left it: the read after the settle is the answer either way.
 */
export async function adoptRow(records: JobRecords, stored: StoredJob, rule: AdoptRule): Promise<StoredJob> {
	if (!adoptable(stored, rule)) return stored;
	await records.settle(stored.facts.id, adoptedExit(stored, rule));
	return (await records.read(stored.facts.id)) ?? stored;
}

/**
 * Settle one running row under `options`, and tell `settled` when this call wrote its exit.
 */
export async function adoptStored(
	options: AdoptOptions,
	records: JobRecords,
	stored: StoredJob,
	settled?: (job: StoredJob) => void | Promise<void>,
): Promise<StoredJob> {
	const adopted = await adoptRow(records, stored, adoptRule(options));
	if (adopted.exit !== null) await settled?.(adopted);
	return adopted;
}

/** A per-row adoption bound to a store, its daemon's seams, and the reader to tell. */
export function adoptHandler(
	options: () => AdoptOptions,
	records: JobRecords,
	settled: (job: StoredJob) => void | Promise<void>,
): (stored: StoredJob) => Promise<StoredJob> {
	return (stored) => adoptStored(options(), records, stored, settled);
}

/**
 * Settle every running row a crashed daemon left behind, and answer the ids it settled.
 *
 * This runs before a new daemon binds, on the store's own directory: the socket is the mutex, so
 * there is no other writer to race, and a row that cannot be settled is left for the next attempt.
 */
export async function adoptRunning(options: AdoptOptions): Promise<string[]> {
	const records = createRecords(options.dir);
	const rule = adoptRule(options);
	const settled: string[] = [];
	for (const stored of await records.list()) {
		if (stored.exit !== null) continue;
		const row = await adoptRow(records, stored, rule);
		if (row.exit !== null) settled.push(stored.facts.id);
	}
	return settled;
}

/** How long between settle ticks: a replacement daemon binds before the child it inherits is gone. */
export const SETTLE_TICK_MS = 1000;

/** The seams a settle tick reads: the store, the handles this daemon holds, the clock, and the timer. */
export interface SettleSeams {
	/** The adoption options, rebuilt each tick so liveness and the clock are read then. */
	options(): AdoptOptions;
	records: JobRecords;
	/** Whether a live child is held here, whose own close event settles its row. */
	holds(id: string): boolean;
	/** An exit this tick wrote, once the store has it. */
	settled(job: StoredJob): void | Promise<void>;
	/** Arm one tick; the returned function cancels it. */
	arm: ArmTimer;
	/** Settled jobs the store keeps before the oldest go. */
	maxJobs: number;
	/** Wall clock, for a deadline an adopted row still owes; defaults to `options().now`. */
	now?(): number;
	/** Signal an adopted, still-owned job's tree, so its start timeout survives a daemon restart. */
	kill?(pid: number, signal: NodeJS.Signals): void;
	/** Grace between the deadline's SIGTERM and SIGKILL. */
	graceMs?: number;
}

/** The repeating adoption a daemon runs while a row it does not hold still reads `running`. */
export interface Settler {
	/** Arm the tick when the store holds an unsettled row; an armed tick is left running. */
	watch(): Promise<void>;
	/** Stop ticking: the daemon is closing. Idempotent. */
	stop(): void;
}

/**
 * Settle the rows this daemon has no child for, once a second, for as long as one still reads
 * `running`.
 *
 * Binding after a crash is not the end of it: the replacement adopts the store before the killed
 * daemon's child is gone, so `adoptRunning` leaves a live pid alone, and no close event exists
 * here to end it. The tick is what makes that row settle — each pass re-reads liveness and the
 * shell's status file, writes the exit, tells the readers, and prunes — and it stops on the first
 * pass that finds nothing running, or when the daemon closes.
 */
export function createSettler(seams: SettleSeams): Settler {
	let cancel: (() => void) | undefined;
	let ticking = false;
	let stopped = false;
	/** Per-job deadline signalling: when SIGTERM went out, and whether SIGKILL followed. */
	const signalled = new Map<string, { at: number; killed: boolean }>();

	/** One pass; answers whether a row here still has no exit. */
	const pass = async (): Promise<boolean> => {
		const options = seams.options();
		const rule = adoptRule(options);
		const now = seams.now ?? (() => options.now);
		let running = false;
		let wrote = false;
		for (const stored of await seams.records.list()) {
			if (stored.exit !== null) continue;
			if (seams.holds(stored.facts.id)) {
				running = true;
				continue;
			}
			if (!adoptable(stored, rule)) {
				// The child outlived a daemon that held its timeout; keep the deadline by signalling
				// the tree this settlement has already proven is the job's.
				running = true;
				const { id, pid, deadlineAt } = stored.facts;
				if (pid !== null && deadlineAt !== null && seams.kill !== undefined && now() >= deadlineAt) {
					const marks = signalled.get(id);
					const at = now();
					if (marks === undefined) {
						try {
							seams.kill(pid, "SIGTERM");
						} catch {
							// A pid already gone is the settle tick's next read.
						}
						signalled.set(id, { at, killed: false });
					} else if (!marks.killed && at - marks.at >= (seams.graceMs ?? 5_000)) {
						try {
							seams.kill(pid, "SIGKILL");
						} catch {
							// Same: the next read settles what is gone.
						}
						marks.killed = true;
					}
				}
				continue;
			}
			const row = await adoptRow(seams.records, stored, rule);
			if (row.exit === null) running = true;
			else {
				signalled.delete(stored.facts.id);
				wrote = true;
				await seams.settled(row);
			}
		}
		if (wrote) await seams.records.prune(seams.maxJobs).catch(() => []);
		return running;
	};

	const tick = async (): Promise<void> => {
		cancel = undefined;
		if (stopped) return;
		ticking = true;
		let running = false;
		try {
			running = await pass();
		} finally {
			ticking = false;
		}
		if (running && !stopped) cancel = seams.arm(SETTLE_TICK_MS, run);
	};

	const run = (): void => {
		void tick().catch(() => undefined);
	};

	return {
		watch: async () => {
			if (stopped || cancel !== undefined || ticking) return;
			const rows = await seams.records.list();
			if (stopped || cancel !== undefined || ticking) return;
			if (rows.some((row) => row.exit === null)) cancel = seams.arm(SETTLE_TICK_MS, run);
		},
		stop: () => {
			stopped = true;
			cancel?.();
			cancel = undefined;
			signalled.clear();
		},
	};
}
