/**
 * The session client's row cache: the store's rows as the daemon last pushed them, and the set of
 * addressed outcomes this session has not been told about yet.
 *
 * It owns only the rows and the owed set — what a push does to the cache is here, while announcing,
 * waiting and painting stay with the client that composes it.
 */

import { compareJobs } from "./format.ts";
import type { JobRecord } from "./types.ts";

export interface RowCache {
	/** Cached rows, in insertion order. */
	values(): Iterable<JobRecord>;
	get(id: string): JobRecord | undefined;
	/** Every cached row, in the list's attention order. */
	list(sessionId: string): JobRecord[];
	/** Cache one row from a reply. */
	set(row: JobRecord): void;
	/** Apply a replay: addressed rows are cached and marked owed; returns the accepted rows. */
	replay(jobs: readonly JobRecord[], sessionId: string): JobRecord[];
	/** Apply a broadcast row and return it. */
	row(job: JobRecord): JobRecord;
	/** Apply an outcome: only an addressed one is cached, owed, and returned. */
	outcome(job: JobRecord, sessionId: string): JobRecord | undefined;
	/** Replace the cache with a full listing, keeping an owed row the listing has not named yet. */
	replaceListed(listed: readonly JobRecord[]): void;
	/** Drop an owed marker without rewriting the row (a claim's reply is the delivery). */
	forgetUnreported(id: string): void;
	/** Clear the owed set, keeping rows for the listing that follows. */
	reset(): void;
	/** Clear rows and owed markers together (jobs disabled). */
	clearAll(): void;
	/**
	 * Drop the rows a `clear` removed, by the same rule the daemon applied to the store.
	 * Returns the removed ids so the client can settle their waiters.
	 */
	clear(id: string | undefined, all: boolean, sessionId: string): string[];
	/** Addressed outcomes not yet reported, in owed order. */
	pending(): JobRecord[];
	/** Mark rows reported locally; the daemon write is the client's follow-up. */
	markReported(ids: readonly string[]): void;
}

export function createRowCache(): RowCache {
	const rows = new Map<string, JobRecord>();
	/** Jobs the daemon says this session has not been told about. */
	const unreported = new Set<string>();

	const valueOf = (job: JobRecord): JobRecord => {
		rows.set(job.id, job);
		return job;
	};

	const cache: RowCache = {
		values: () => rows.values(),
		get: (id) => rows.get(id),
		list: (sessionId) => [...rows.values()].sort((a, b) => compareJobs(a, b, sessionId)),
		set: (row) => {
			rows.set(row.id, row);
		},
		replay: (jobs, sessionId) => {
			const accepted: JobRecord[] = [];
			for (const job of jobs) {
				// A replay is addressed. A row for another session here is a daemon this build does
				// not trust, and it is not this session's outcome to deliver.
				if (job.sessionId !== sessionId) continue;
				rows.set(job.id, job);
				unreported.add(job.id);
				accepted.push(job);
			}
			return accepted;
		},
		row: valueOf,
		outcome: (job, sessionId) => {
			// The outcome is the delivery, and its address is the whole of who may receive it.
			if (job.sessionId !== sessionId) return undefined;
			rows.set(job.id, job);
			unreported.add(job.id);
			return job;
		},
		replaceListed: (listed) => {
			const named = new Set<string>();
			for (const job of listed) {
				rows.set(job.id, job);
				named.add(job.id);
			}
			for (const id of [...rows.keys()]) {
				if (!named.has(id) && !unreported.has(id)) rows.delete(id);
			}
		},
		forgetUnreported: (id) => {
			unreported.delete(id);
		},
		reset: () => {
			unreported.clear();
		},
		clearAll: () => {
			rows.clear();
			unreported.clear();
		},
		clear: (id, all, sessionId) => {
			if (id !== undefined) {
				rows.delete(id);
				return [id];
			}
			const removed: string[] = [];
			for (const [key, row] of [...rows]) {
				if (row.status === "running") continue;
				if (all || row.sessionId === sessionId) {
					rows.delete(key);
					removed.push(key);
				}
			}
			return removed;
		},
		pending: () =>
			[...unreported].flatMap((id) => {
				const row = rows.get(id);
				return row === undefined ? [] : [row];
			}),
		markReported: (ids) => {
			for (const id of ids) {
				unreported.delete(id);
				const row = rows.get(id);
				if (row !== undefined) rows.set(id, { ...row, seen: true });
			}
		},
	};

	return cache;
}
