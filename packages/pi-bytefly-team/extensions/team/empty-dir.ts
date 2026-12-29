/**
 * Remove a bus directory once it holds no files.
 *
 * A recipient's inbox stays while mail is in it, so a session's id survives a resume; once the last
 * message is gone the empty directory goes too, so the bus does not keep one for every session that
 * ever joined it. Non-recursive removal also loses the race to a message that lands meanwhile.
 */

import { readdir, rmdir } from "node:fs/promises";

/** Drop a recipient's directory once it holds no files. */
export async function dropIfEmpty(dir: string): Promise<void> {
	const entries = await readdir(dir).catch(() => null);
	if (!entries || entries.length > 0) return;
	await rmdir(dir).catch(() => {});
}
