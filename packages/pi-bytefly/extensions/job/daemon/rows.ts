/**
 * One stored job as a client reads it: the facts the store wrote, how it ended, and the last line
 * of its log.
 *
 * The wire row is the shape every surface reads, so the mapping lives here once rather than in
 * each op that answers with a job. `seen` is this job's owner among the report markers, and
 * `held` is the daemon's answer: settled, unacked, and no live lease for the address.
 */

import { access } from "node:fs/promises";
import { join } from "node:path";
import type { JobRecord } from "../types.ts";
import { LOG_NAME, openJobLog, type JobLog } from "./logs.ts";
import type { JobRecords, StoredJob } from "./records.ts";

export interface RowReaderOptions {
	records: JobRecords;
	/** The log this daemon holds open for a running job, so its row costs no open. */
	openLog(id: string): JobLog | undefined;
	/** The cap a fresh read of a settled job's log trims to. */
	maxLogBytes(): number;
	/** Whether a connection here holds this session's lease, so an unacked outcome is not held. */
	leased(sessionId: string): boolean;
}

/** A stored job as the wire row a client reads. */
export type RowReader = (stored: StoredJob) => Promise<JobRecord>;

/** The last sanitized line of one log, or nothing when it cannot be read. */
async function tailLineOf(log: JobLog): Promise<string> {
	try {
		return (await log.tail(1)).lines.at(-1) ?? "";
	} catch {
		return "";
	}
}

/** Whether a path is there, without blocking the daemon's event loop. */
async function pathExists(path: string): Promise<boolean> {
	try {
		await access(path);
		return true;
	} catch {
		return false;
	}
}

export function createRowReader(options: RowReaderOptions): RowReader {
	const { records } = options;

	/** The live descriptor while the job runs here, a fresh read once it has ended. */
	const lastLineOf = async (id: string): Promise<string> => {
		const held = options.openLog(id);
		if (held !== undefined) return tailLineOf(held);
		if (!(await pathExists(join(records.pathOf(id), LOG_NAME)))) return "";
		let fresh: JobLog;
		try {
			fresh = openJobLog(records.pathOf(id), options.maxLogBytes);
		} catch {
			return "";
		}
		try {
			return await tailLineOf(fresh);
		} finally {
			fresh.close();
		}
	};

	return async (stored) => {
		const { facts, exit } = stored;
		return {
			id: facts.id,
			label: facts.label,
			command: facts.command,
			cwd: facts.cwd,
			pid: facts.pid,
			status: exit?.status ?? "running",
			exitCode: exit?.code ?? null,
			signal: exit?.signal ?? null,
			startedAt: facts.startedAt,
			finishedAt: exit?.finishedAt ?? null,
			logPath: join(records.pathOf(facts.id), LOG_NAME),
			detached: facts.detached,
			wake: facts.wake,
			stdin: facts.stdin,
			sessionId: stored.owner,
			seen: stored.acked,
			// Held is the daemon's fact, not a reader's guess: the outcome is unacked and no
			// connection here holds the address's lease, so nobody is about to be told.
			held: stored.exit !== null && !stored.acked && !options.leased(stored.owner),
			lastLine: await lastLineOf(facts.id),
		};
	};
}
