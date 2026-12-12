/**
 * One run's whole stream on disk: a file per run, bounded like the record.
 *
 * The record the tool details persist is small and stays on the branch, so the log is what a
 * person opens when the record's excerpt is not enough — the child's own stdout and stderr,
 * replayed in one pass. Nothing here throws: a run whose log could not be opened still runs,
 * and its record simply points at nothing.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { ensurePrivateDir, FILE_MODE } from "@gavin-hu/pi-bytefly/lib/host/files.ts";

/** The log is bounded like the record, so disk cannot replace the branch as the unbounded thing. */
export const LOG_CAP = 8 * 1024 * 1024;

/** One run's log: append-only, bounded, and absent when the file could not be opened. */
export interface RunLog {
	/** The file the stream is going to; `undefined` when none could be opened. */
	readonly path?: string;
	/** Whether the cap was reached, so the file is not the whole stream. */
	readonly truncated: boolean;
	/** Append text; a no-op once the cap is reached or the log never opened. */
	write(text: string): void;
	/** Close the descriptor, once. */
	close(): void;
}

/** The directory the run logs live in, under the agent dir beside the rest of this extension's state. */
export function runLogDir(agentDir: string): string {
	return path.join(agentDir, "subagent-runs");
}

/** Distinguishes two runs of one session whose start times land on the same millisecond. */
let counter = 0;

/**
 * Open one run's log, named `name` — the run's start time — and never throw.
 *
 * A directory that cannot be made, or a file that cannot be opened, answers a log that discards
 * what is written: the run is what the caller asked for, and the file is what it hoped for.
 */
export function openRunLog(agentDir: string, name: string): RunLog {
	const dir = runLogDir(agentDir);
	const file = path.join(dir, `${name}-${process.pid}-${counter++}.log`);
	let fd: number;
	try {
		ensurePrivateDir(dir);
		fd = fs.openSync(file, "a", FILE_MODE);
	} catch {
		return { path: undefined, truncated: false, write() {}, close() {} };
	}
	let used = 0;
	let stopped = false;
	let open = true;
	return {
		get path() {
			return file;
		},
		get truncated() {
			return stopped;
		},
		write(text: string) {
			if (!open || stopped) return;
			const bytes = Buffer.byteLength(text, "utf8");
			// A write is taken whole or not at all: the cap bounds the file, not a line inside it.
			if (used + bytes > LOG_CAP) {
				stopped = true;
				return;
			}
			used += bytes;
			try {
				fs.writeSync(fd, text);
			} catch {
				// A full disk stops the log, not the run that is being logged.
				stopped = true;
			}
		},
		close() {
			if (!open) return;
			open = false;
			try {
				fs.closeSync(fd);
			} catch {
				// The descriptor goes with the process either way; closing is best-effort.
			}
		},
	};
}
