/**
 * One stored job as a client reads it: the facts the store wrote, how it ended, and the last line
 * of its log.
 *
 * The wire row is the shape every surface already reads, so the mapping lives here once rather than
 * in each op that answers with a job. Two fields are the store's own answer to a question the old
 * record asked differently: `seen` is this job's owner among the report markers, and `statusPath` is
 * always absent, because the exit marker in the job's directory is the status file a record used
 * to name.
 */

import { join } from "node:path";
import type { JobRecord } from "../types.ts";
import { LOG_NAME, openJobLog, type JobLog } from "./logs.ts";
import { reportMarker, type JobRecords, type StoredJob } from "./records.ts";

export interface RowReaderOptions {
	records: JobRecords;
	/** The log this daemon holds open for a running job, so its row costs no open. */
	held(id: string): JobLog | undefined;
	/** The cap a fresh read of a settled job's log trims to. */
	maxLogBytes(): number;
}

/** A stored job as the wire row a client reads. */
export type RowReader = (stored: StoredJob) => JobRecord;

/** The last sanitized line of one log, or nothing when it cannot be read. */
function tailLineOf(log: JobLog): string {
	try {
		return log.tail(1).lines.at(-1) ?? "";
	} catch {
		return "";
	}
}

export function createRowReader(options: RowReaderOptions): RowReader {
	const { records } = options;

	/** The live descriptor while the job runs here, a fresh read once it has ended. */
	const lastLineOf = (id: string): string => {
		const held = options.held(id);
		if (held !== undefined) return tailLineOf(held);
		let fresh: JobLog;
		try {
			fresh = openJobLog(records.pathOf(id), options.maxLogBytes);
		} catch {
			return "";
		}
		try {
			return tailLineOf(fresh);
		} finally {
			fresh.close();
		}
	};

	return (stored) => {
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
			// The trim window is stated in a `logs` header rather than kept as a ledger of lost
			// bytes, so a row never reports a count.
			droppedBytes: 0,
			detached: facts.detached,
			wake: facts.wake,
			stdin: facts.stdin,
			sessionId: facts.sessionId,
			seen: stored.reports.includes(reportMarker(facts.sessionId)),
			lastLine: lastLineOf(facts.id),
			statusPath: null,
			startToken: facts.startToken,
		};
	};
}
