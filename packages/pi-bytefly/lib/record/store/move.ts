/**
 * One directory move shared by the store migrators.
 *
 * A rename across a filesystem boundary fails with `EXDEV`, so the fallback copies and only then
 * removes the old directory — nothing is deleted before its contents have landed. A copy that dies
 * half-way leaves a partial new home, which is removed here so the next attempt still sees the old
 * store rather than a truncated one at the new path.
 */

import { cp, mkdir, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";

/** Move `from` to `to`, cleaning a half-written destination on failure; true when it landed. */
export async function moveDir(from: string, to: string): Promise<boolean> {
	try {
		await mkdir(dirname(to), { recursive: true });
		try {
			await rename(from, to);
		} catch {
			await cp(from, to, { recursive: true, errorOnExist: true, force: false });
			await rm(from, { recursive: true, force: true });
		}
		return true;
	} catch {
		await rm(to, { recursive: true, force: true }).catch(() => undefined);
		return false;
	}
}
