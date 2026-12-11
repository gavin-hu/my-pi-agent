/**
 * Taking a store into a root it shares, one entry at a time.
 *
 * `migrateStoreDir` is a 1→1 move: one concept's old directory becomes its new one, and a second
 * concept beside it keeps its own. This is the other shape — two concepts' state arriving in one
 * root — and it is a different question, because the destination is no longer a directory this
 * build owns alone: it may already hold a peer's state from an earlier release, and it may hold
 * this machine's own from one.
 *
 * So the unit of movement is one *entry* of the old root, never the root itself:
 *
 * - an entry whose destination already holds something stays where it is, and is reported as kept
 *   rather than overwritten — a store that moved last release must not move again;
 * - an entry whose source is absent is not an entry at all, so nothing is made for it;
 * - an entry that fails to move takes only its own half-written destination with it, and stops the
 *   pass: the entries after it may be the ones that must not land without it (a card counter may not
 *   cross before the pile it counts), so the caller orders them and this body refuses to go on;
 * - the old root is removed only when it is empty, which is why the removal is `rmdir` and not a
 *   recursive delete: a stray file in it is somebody's, and a refusal is the right answer there.
 *
 * A move is `rename` first, and a copy that only then removes the source when the filesystem
 * boundary says `EXDEV` — nothing is deleted before its contents have landed. The destination of a
 * half-written copy is removed by this body alone, and only for the entry it was copying: the
 * pre-check says the destination was absent, and the caller holds the store's write lock, so no
 * other writer can have made it in between.
 *
 * Deferred by every caller (`await import()` on the read that adopts) rather than imported
 * statically: a store already in the shared root pays nothing for this file, and an entry's
 * registration graph may not grow for an upgrade path.
 */

import { access, cp, mkdir, rename, rm, rmdir } from "node:fs/promises";
import { dirname, join } from "node:path";

/** What one pass did, in the four answers a caller may report. */
export type AdoptStatus =
	/** At least one entry crossed, and none failed. */
	| "moved"
	/** Nothing crossed because every entry's destination already held something: a later release. */
	| "already-moved"
	/** The old root is not there at all: a fresh install, or one this build already adopted. */
	| "nothing-to-move"
	/** An entry could not be carried; it, and everything after it, stayed in the old root. */
	| "failed";

/**
 * One entry to carry: a name in the old root, and the name it takes in the shared one.
 *
 * A bare string is the ordinary case — a card pile is `cards/` on both sides — and the pair is the
 * directory that was renamed with the move (`sessions/` became `members/`). The distinction is the
 * caller's to make because only the caller knows what an older build called a directory.
 */
export type AdoptEntry = string | { from: string; to: string };

/** The two names an entry carries, whichever shape the caller wrote. */
function namesOf(entry: AdoptEntry): { from: string; to: string } {
	return typeof entry === "string" ? { from: entry, to: entry } : entry;
}

/** The pass, entry by entry — which is also what a failure prints. */
export interface AdoptOutcome {
	status: AdoptStatus;
	/** The entries this pass carried into the shared root. */
	moved: readonly string[];
	/** The entries left where they were, because their destination already held state. */
	kept: readonly string[];
	/** The entries that could not be carried, in the order the pass reached them. */
	failed: readonly string[];
}

/** Whether a path is there at all, which is the only question this module asks of one. */
async function present(path: string): Promise<boolean> {
	try {
		await access(path);
		return true;
	} catch {
		return false;
	}
}

/**
 * Carry `entries` from `from` into `to`, in the order given, and say what happened to each.
 *
 * The order is the caller's dependency: an entry listed after another is carried only when the one
 * before it landed, so a caller that names `cards` before the counter beside it cannot leave a
 * counter ahead of the pile it counts. An entry whose destination is named differently is carried
 * to that name, because a directory renamed with the move is the same state under a new word.
 */
export async function adoptStoreDir(from: string, to: string, entries: readonly AdoptEntry[]): Promise<AdoptOutcome> {
	const moved: string[] = [];
	const kept: string[] = [];
	const failed: string[] = [];
	// A root that is not there is a fresh install, and asking about its entries would invent state.
	if (!(await present(from))) return { status: "nothing-to-move", moved, kept, failed };
	for (const written of entries) {
		const { from: name, to: renamed } = namesOf(written);
		const source = join(from, name);
		const target = join(to, renamed);
		if (!(await present(source))) continue;
		// The one case an upgrade must never lose: the destination is the newer state, so the old
		// entry stays exactly as it is and is reported rather than removed.
		if (await present(target)) {
			kept.push(renamed);
			continue;
		}
		try {
			await mkdir(dirname(target), { recursive: true });
			try {
				await rename(source, target);
			} catch {
				// A rename across a filesystem boundary fails with `EXDEV`, so the fallback copies and
				// only then removes the source: nothing is deleted before its contents have landed.
				await cp(source, target, { recursive: true, errorOnExist: true, force: false });
				await rm(source, { recursive: true, force: true });
			}
			moved.push(renamed);
		} catch {
			// This attempt's own half-written destination, and nothing else: the pre-check said the
			// target was absent and the caller holds the lock, so the only writer that could have made
			// it is this one. The source is untouched and still readable.
			await rm(target, { recursive: true, force: true }).catch(() => undefined);
			// Stop here rather than carry on: `failed` is not a tally of the entries that happened to
			// work, it is the first entry the caller's order says must not be passed.
			failed.push(renamed);
			break;
		}
	}
	if (failed.length > 0) return { status: "failed", moved, kept, failed };
	// Empty, or not removed at all: `rmdir` refuses a root that still holds something, which is the
	// whole point of not recursing here.
	await rmdir(from).catch(() => undefined);
	const status: AdoptStatus = moved.length > 0 ? "moved" : kept.length > 0 ? "already-moved" : "nothing-to-move";
	return { status, moved, kept, failed };
}
