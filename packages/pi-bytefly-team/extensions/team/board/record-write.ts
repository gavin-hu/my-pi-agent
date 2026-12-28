/**
 * One replicated record's write protocol: take the board lock, run against the record, publish it,
 * and prove the bytes that landed are the bytes this call wrote.
 *
 * A board file may be delivered over by a sync client between a rename and the next read, so the
 * lock alone cannot order every writer. Both records that hold a person's decision — the seat's
 * lease and the retired names — state that protection once here rather than once per file.
 */

import { randomBytes } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import { messageOf } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { ensurePrivateDir, FILE_MODE } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import { type BoardLock, type LockOptions, lockBoard } from "./lock.ts";
import { renameInto } from "./write.ts";

/** What every replicated record write needs. */
export interface RecordFile {
	/** The board's directory, where the record lies. */
	dir: string;
	/** The board lock's directory: this machine's, never the store a sync client replicates. */
	lockDir: string;
	/**
	 * A suite's seam: runs after the record is renamed into place and before it is read back.
	 *
	 * That instant is the one a local lock cannot order — the window a sync client delivers the
	 * other machine's copy in — so a case stands here and writes the rival it means to lose to.
	 * The product supplies nothing.
	 */
	afterWrite?: (path: string) => Promise<void>;
}

/** What running one record's critical section answered. */
export type LockResult<T> =
	| { kind: "locked"; value: T }
	| { kind: "busy" }
	| { kind: "failed"; why: string };

/** What publishing one record answered. */
export type PublishResult = { kind: "written" } | { kind: "conflict" } | { kind: "failed"; why: string };

/**
 * Run one critical section under the board's lock.
 *
 * The lock's directory is created first because a replicated board's lock directory is this
 * machine's own and may not exist yet. A lock nobody released in time is `busy`, not a failure:
 * the caller's next call reads the record again.
 */
export async function underBoardLock<T>(
	file: Pick<RecordFile, "dir" | "lockDir">,
	run: (lock: BoardLock) => Promise<T>,
	lockOptions?: LockOptions,
): Promise<LockResult<T>> {
	ensurePrivateDir(file.dir);
	let lock: BoardLock | undefined;
	try {
		lock = await lockBoard(file.lockDir, lockOptions);
	} catch (error) {
		return { kind: "failed", why: messageOf(error) };
	}
	if (lock === undefined) return { kind: "busy" };
	try {
		return { kind: "locked", value: await run(lock) };
	} finally {
		await lock.release();
	}
}

/**
 * Publish one record under its final name, then prove the bytes that landed are this call's.
 *
 * The temp file is built beside the target so the rename stays on one filesystem. A rival that
 * renamed over the name after this one leaves different bytes, which is `conflict` rather than a
 * claim that this write won.
 */
export async function publishRecord(
	target: string,
	text: string,
	options: { afterWrite?: (path: string) => Promise<void> } = {},
): Promise<PublishResult> {
	const temp = `${target}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`;
	try {
		await writeFile(temp, text, { mode: FILE_MODE });
		await renameInto(temp, target);
		if (options.afterWrite !== undefined) await options.afterWrite(target);
	} catch (error) {
		await rm(temp, { force: true });
		return { kind: "failed", why: messageOf(error) };
	}
	const landed = await readFile(target, "utf-8").catch(() => undefined);
	return landed === text ? { kind: "written" } : { kind: "conflict" };
}
