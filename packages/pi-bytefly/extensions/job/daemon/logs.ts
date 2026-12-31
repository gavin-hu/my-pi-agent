/**
 * A job's log: one append descriptor the daemon keeps, a bounded tail, and a trim by copy then
 * truncate.
 *
 * The child inherits the descriptor, so output keeps landing on the same inode after the daemon
 * is gone and the daemon never reads a pipe. Trimming is therefore not a rotation: the retained
 * tail is copied into `log.1` and the live segment is truncated by name, so appends continue at
 * the front with no rename and no reopen. Bytes appended between the copy and the truncate are
 * lost — the price of not queueing every chunk — and the `logs` header states the window once
 * instead of a running ledger of the same loss.
 */

import { closeSync, existsSync, openSync } from "node:fs";
import { access, open, stat, truncate, type FileHandle } from "node:fs/promises";
import { join } from "node:path";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { sanitizeUntrustedText } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { FILE_MODE } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import { tailLines } from "../format.ts";
import type { JobRecord } from "../types.ts";
import type { JobRecords, StoredJob } from "./records.ts";

/** The live segment's name inside a job's directory. */
export const LOG_NAME = "log";

/** The segment a trim copies the retained tail into. */
export const ROTATED_NAME = "log.1";

/** Bytes of one segment a tail read covers. */
const TAIL_WINDOW_BYTES = 64 * 1024;

/** Bytes moved per copy step while trimming, so a large window is not one buffer. */
const COPY_CHUNK_BYTES = 64 * 1024;

/**
 * The byte window a trim keeps: half the cap, so a trimmed log has room to grow before it trims
 * again. A cap of 0 (unbounded) has no window, and neither has a cap of 1.
 */
export function trimWindow(maxLogBytes: number): number {
	return maxLogBytes <= 1 ? 0 : Math.floor(maxLogBytes / 2);
}

/** A bounded read of one log segment. */
export interface LogTail {
	/** Sanitized lines, newest last. */
	lines: string[];
	/** True when earlier lines exist beyond the window this read covered. */
	more: boolean;
}

/** One job's log as the daemon holds it. */
export interface JobLog {
	/** Absolute path of the live segment. */
	readonly path: string;
	/** Absolute path of the segment a trim writes the retained tail to. */
	readonly rotated: string;
	/** The append descriptor the child inherits as its output. */
	readonly fd: number;
	/** The copy→truncate window in bytes, which a `logs` header states once. */
	window(): number;
	/** Whether a trim has left a retained segment, so the header states a real loss. */
	trimmed(): boolean;
	/** Trim when the live segment passed the cap: the window used, or 0 when nothing was trimmed. */
	trim(): Promise<number>;
	/** The sanitized tail, filled from `log.1` first when the live segment is short. */
	tail(lines: number): Promise<LogTail>;
	/** Close the descriptor; idempotent. */
	close(): void;
}

/** Move `length` bytes from `start` in one descriptor to the front of another. */
async function copyRange(source: FileHandle, target: FileHandle, start: number, length: number): Promise<void> {
	const buffer = Buffer.alloc(Math.min(COPY_CHUNK_BYTES, Math.max(1, length)));
	let position = start;
	let remaining = length;
	while (remaining > 0) {
		const { bytesRead: read } = await source.read(buffer, 0, Math.min(buffer.length, remaining), position);
		if (read <= 0) return;
		let written = 0;
		while (written < read) {
			const { bytesWritten } = await target.write(buffer, written, read - written);
			if (bytesWritten <= 0) return;
			written += bytesWritten;
		}
		position += read;
		remaining -= read;
	}
}

/** The last `lines` of one segment, sanitized; a missing or unreadable segment reads empty. */
async function readSegment(path: string, lines: number): Promise<LogTail> {
	if (lines <= 0) return { lines: [], more: false };
	let text = "";
	let size = 0;
	let handle: FileHandle | undefined;
	try {
		handle = await open(path, "r");
		size = (await handle.stat()).size;
		const from = Math.max(0, size - TAIL_WINDOW_BYTES);
		const buffer = Buffer.alloc(size - from);
		const { bytesRead } = await handle.read(buffer, 0, buffer.length, from);
		text = buffer.subarray(0, bytesRead).toString("utf8");
		if (from > 0) {
			// The window can start inside a line, and half a UTF-8 character reads as a
			// replacement mark: dropping that partial line is the honest tail.
			const firstBreak = text.indexOf("\n");
			if (firstBreak >= 0) text = text.slice(firstBreak + 1);
		}
	} catch {
		return { lines: [], more: false };
	} finally {
		await handle?.close();
	}
	const sanitized = sanitizeUntrustedText(text);
	let end = sanitized.length;
	while (end > 0 && sanitized[end - 1] === "") end--;
	const all = sanitized.slice(0, end);
	return { lines: tailLines(all, lines), more: size > TAIL_WINDOW_BYTES || all.length > lines };
}

/**
 * Open one job's log for the daemon, keeping the append descriptor.
 *
 * The open is the only step that can fail, and it throws: a spawn needs a descriptor to hand the
 * child, so a job whose log cannot be opened is a start to refuse rather than one to run blind.
 */
export function openJobLog(dir: string, maxLogBytes: () => number): JobLog {
	const path = join(dir, LOG_NAME);
	const rotated = join(dir, ROTATED_NAME);
	const fd = openSync(path, "a", FILE_MODE);
	let closed = false;

	const trim = async (): Promise<number> => {
		const cap = maxLogBytes();
		const window = trimWindow(cap);
		if (window <= 0) return 0;
		let size: number;
		try {
			size = (await stat(path)).size;
		} catch {
			return 0;
		}
		if (size <= cap) return 0;
		const start = size - window;
		try {
			const source = await open(path, "r");
			try {
				const target = await open(rotated, "w", FILE_MODE);
				try {
					await copyRange(source, target, start, size - start);
				} finally {
					await target.close();
				}
			} finally {
				await source.close();
			}
			// Truncated by name rather than through the append descriptor: on Windows an `O_APPEND`
			// handle carries `FILE_APPEND_DATA` and not the write access `SetEndOfFile` needs, so a
			// truncate by descriptor is refused there and the catch below reports nothing was trimmed.
			// The child's own handle appends at the end of file on both platforms, so the emptied
			// segment is where its next write lands.
			await truncate(path, 0);
		} catch {
			return 0;
		}
		return window;
	};

	return {
		path,
		rotated,
		fd,
		window: () => trimWindow(maxLogBytes()),
		trimmed: () => existsSync(rotated),
		trim,
		tail: async (lines) => {
			const live = await readSegment(path, lines);
			if (live.lines.length >= lines || !existsSync(rotated)) return live;
			const previous = await readSegment(rotated, lines - live.lines.length);
			return { lines: [...previous.lines, ...live.lines], more: live.more || previous.more };
		},
		close: () => {
			if (closed) return;
			closed = true;
			closeSync(fd);
		},
	};
}

/** What one `logs` request answered: the row, the tail, whether earlier output exists, and the window. */
export interface LogsResult {
	job: JobRecord;
	lines: string[];
	more: boolean;
	/** Bytes a trim keeps, stated once by a caller's header. */
	window: number;
}

/** What the daemon can answer a `logs` request with. */
export interface LogsDeps {
	records: JobRecords;
	/** The live descriptor the daemon holds for a running job, if any. */
	openLog(id: string): JobLog | undefined;
	/** One stored job as the wire row a client reads. */
	rowOf(stored: StoredJob): Promise<JobRecord>;
	/** Lines one reply carries when the request names none. */
	maxLogLines: number;
	/** Bytes a fresh read of a settled log trims to. */
	maxLogBytes: number;
}

/**
 * One job's log tail: from the descriptor the daemon holds while it runs, and from the file once it
 * has ended. The trim runs before the read in both cases, so a reply never carries a line past the cap.
 */
export async function logsOf(
	deps: LogsDeps,
	request: { id: string; lines?: number },
): Promise<{ ok: true; result: LogsResult } | { ok: false; refusal: string }> {
	const stored = await deps.records.read(request.id);
	if (stored === undefined) return { ok: false, refusal: `no job ${request.id} in this store.` };
	const count = request.lines ?? deps.maxLogLines;
	const held = deps.openLog(request.id);
	if (held !== undefined) {
		await held.trim();
		const tail = await held.tail(count);
		const result: LogsResult = {
			job: await deps.rowOf(stored),
			lines: tail.lines,
			more: tail.more,
			window: held.trimmed() ? held.window() : 0,
		};
		return { ok: true, result };
	}
	// A settled job's log may be gone; reading must not create an empty file in its directory.
	const logPath = join(deps.records.pathOf(request.id), LOG_NAME);
	const present = await access(logPath).then(
		() => true,
		() => false,
	);
	if (!present) {
		return { ok: true, result: { job: await deps.rowOf(stored), lines: [], more: false, window: 0 } };
	}
	let fresh: JobLog;
	try {
		fresh = openJobLog(deps.records.pathOf(request.id), () => deps.maxLogBytes);
	} catch (error) {
		return { ok: false, refusal: `could not read ${request.id}'s log: ${messageOf(error)}` };
	}
	try {
		await fresh.trim();
		const tail = await fresh.tail(count);
		const result: LogsResult = {
			job: await deps.rowOf(stored),
			lines: tail.lines,
			more: tail.more,
			window: fresh.trimmed() ? fresh.window() : 0,
		};
		return { ok: true, result };
	} finally {
		fresh.close();
	}
}
