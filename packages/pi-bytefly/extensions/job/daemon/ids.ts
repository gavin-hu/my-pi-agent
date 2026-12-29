/**
 * Job ids: the number in `j<n>`, and the directory create that claims it.
 *
 * A job's directory *is* its id, so `mkdir(jobs/j7)` is the reservation and `EEXIST` is
 * "somebody got there first". That replaces the counter file and the `O_EXCL` lock a
 * per-session registry needed: the filesystem holds the answer already, the next id is the
 * highest one present plus one, and a lost race costs a bump rather than a lock to clean up.
 *
 * There is one daemon per store, so the race this survives is a daemon that died mid-start
 * leaving its directory behind, and a second one picking up where it left off.
 */

import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import { DIR_MODE, ensurePrivateDir } from "@gavin-hu/pi-bytefly/lib/host/files.ts";

const JOB_ID = /^j(\d+)$/;

/** The numeric suffix of a job id, or undefined for a directory name that is not one. */
export function jobIdNumber(id: string): number | undefined {
	const match = JOB_ID.exec(id);
	return match === null ? undefined : Number(match[1]);
}

/** One job's directory inside a store. */
export function jobDir(dir: string, id: string): string {
	return join(dir, id);
}

/**
 * The first number above every `j<n>` in `names`.
 *
 * `max + 1` rather than a count, so a pruned middle never hands a live job's id to a new
 * one: `j1` and `j3` present means `j4`, not `j2`.
 */
function nextNumber(names: readonly string[]): number {
	let next = 1;
	for (const name of names) {
		const number = jobIdNumber(name);
		if (number !== undefined && number >= next) next = number + 1;
	}
	return next;
}

/**
 * Reserve the next free id by creating its directory, and answer it.
 *
 * The store directory is created first, owner-only, because the reservation is the create
 * inside it. A candidate that is already there is skipped rather than retried: another
 * writer taking `j7` is the one case this loop exists for, and it is not an error.
 */
export async function reserveJobId(dir: string): Promise<string> {
	ensurePrivateDir(dir);
	let next = nextNumber(await readdir(dir).catch(() => []));
	for (;;) {
		const id = `j${next}`;
		try {
			await mkdir(jobDir(dir, id), { mode: DIR_MODE });
			return id;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
			next++;
		}
	}
}
