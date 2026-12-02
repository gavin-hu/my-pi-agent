/**
 * How long a run's log is kept, and the one silent pass that enforces it.
 *
 * A run's record lives on the branch; its log is a file under `<agent-dir>/subagent-runs`, and
 * nothing else ever removes one — so the directory would grow with every delegation the machine
 * ever made. This pass is deferred from registration and answers nothing: a session start pays a
 * bound and hears nothing, whether the directory was swept or could not be read at all.
 */

import { readdir, stat, unlink } from "node:fs/promises";
import { join } from "node:path";
import { runLogDir } from "./log.ts";

/** How long a run's log is kept before a pass may remove it. */
export const LOG_RETENTION_DAYS = 7;

/** Removals one automatic pass may make, so a session start pays a bound. */
export const SWEEP_BATCH = 200;

/**
 * One bounded pass over the run logs, older than the retention window, for a trigger nobody asked
 * about: a session that is starting. Nothing is reported and nothing throws — a sweep is not
 * allowed to become the failure a start shows — so every read, stat, and removal is swallowed.
 */
export async function sweepQuietly(agentDir: string, now = Date.now()): Promise<void> {
	const dir = runLogDir(agentDir);
	const cutoff = now - LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000;
	let names: string[];
	try {
		names = (await readdir(dir, { withFileTypes: true })).filter((entry) => entry.isFile()).map((entry) => entry.name);
	} catch {
		// No directory yet is the ordinary first start, not a failure to report.
		return;
	}
	let removed = 0;
	for (const name of names) {
		if (removed >= SWEEP_BATCH) return;
		const file = join(dir, name);
		try {
			const info = await stat(file);
			if (info.mtimeMs >= cutoff) continue;
			await unlink(file);
		} catch {
			// A file that went away under the pass, or one that cannot be read, is left alone.
			continue;
		}
		removed++;
	}
}
