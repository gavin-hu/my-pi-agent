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
 */

import type { LivenessFn, StartTokenFn } from "../../../lib/host/spawn.ts";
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
	settled?: (job: StoredJob) => void,
): Promise<StoredJob> {
	const adopted = await adoptRow(records, stored, adoptRule(options));
	if (adopted.exit !== null) settled?.(adopted);
	return adopted;
}

/** A per-row adoption bound to a store, its daemon's seams, and the reader to tell. */
export function adoptHandler(
	options: () => AdoptOptions,
	records: JobRecords,
	settled: (job: StoredJob) => void,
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
