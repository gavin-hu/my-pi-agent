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

/**
 * How long a temp file may live before this sweep takes it.
 *
 * Two orders of magnitude past any write this package makes, so a sweep can never race a writer that
 * is merely slow: a document is written in milliseconds, and the only temp files that reach a minute
 * are the ones whose process is gone.
 */
const TEMP_TTL_MS = 60_000;

/** Whether a name is one of the temp files a writer leaves: `<name>.<pid>.<hex>.tmp` or `<name>.tmp-<pid>-<hex>`. */
function isTempName(name: string): boolean {
	return name.endsWith(".tmp") || name.includes(".tmp-");
}

/**
 * Remove the temp files a crashed writer left in one directory.
 *
 * Only names a writer makes for a temp are touched: the directory's own records (`*.json`) and its
 * markers (`unheld`, `.pi-landing-token`) are never debris, whatever their age.
 */
export async function dropStaleTemps(dir: string): Promise<void> {
	const cut = Date.now() - TEMP_TTL_MS;
	for (const name of await readdir(dir).catch(() => [] as string[])) {
		if (!isTempName(name)) continue;
		const path = join(dir, name);
		const info = await stat(path).catch(() => undefined);
		if (info !== undefined && info.isFile() && info.mtimeMs < cut) await rm(path, { force: true });
	}
}
