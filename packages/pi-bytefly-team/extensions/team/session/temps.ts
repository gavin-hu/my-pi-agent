/**
 * The debris a crashed writer leaves: temp files beside the document they never replaced.
 *
 * `lib/json.ts` writes asynchronously — a temp file, then a rename — so a process that stops between
 * the two leaves a file no reader looks at (`*.json` is the only name a reader lists) and no owner
 * clears. This pass is that owner: one directory, the temps older than {@link TEMP_TTL_MS}, and
 * nothing else touched.
 *
 * Moved out of `session-files.ts` when the extensions' block needed the room (#1098): the layout, the
 * document shapes and this sweep are three jobs, and the sweep is the one with no reader at all.
 */

import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { JSON_SUFFIX } from "@gavin-hu/pi-bytefly/lib/host/files.ts";

/**
 * How long a temp file may live before this sweep takes it.
 *
 * Two orders of magnitude past any write this package makes, so a sweep can never race a writer that
 * is merely slow: a document is written in milliseconds, and the only temp files that reach a minute
 * are the ones whose process is gone.
 */
const TEMP_TTL_MS = 60_000;

/**
 * Remove the temp files a crashed writer left in one directory.
 *
 * Readers only ever look at `*.json`, so this debris is invisible and would live forever without a
 * pass of its own.
 */
export async function dropStaleTemps(dir: string): Promise<void> {
	const cut = Date.now() - TEMP_TTL_MS;
	for (const name of await readdir(dir).catch(() => [] as string[])) {
		if (name.endsWith(JSON_SUFFIX)) continue;
		const path = join(dir, name);
		const info = await stat(path).catch(() => undefined);
		if (info !== undefined && info.mtimeMs < cut) await rm(path, { force: true });
	}
}
