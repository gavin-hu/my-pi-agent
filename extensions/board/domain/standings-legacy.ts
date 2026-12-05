/**
 * The one-shot migration off `standings/`: the retired names, and the directory's own retirement.
 *
 * Until #1099 a name was a file per label under `<board>/standings/`, holding its holder and — when a
 * person barred it — the reason and the person to ask. A name lives on the session's record now, so
 * the store is debris: a holder's file can be dropped (the session re-takes a name at its next join),
 * while a **retirement** is a person's decision that nothing can re-derive. That is the whole reason
 * this module exists, and it is why the migration is not optional: a release that deleted the files
 * without moving the tombstones would lose the only record of them.
 *
 * It is deliberately a parser of its own rather than an import of the module it replaces: the old
 * `session-slots.ts` is gone, and reviving it to read files that will be read once would put a second
 * store back in the tree. What it keeps is the shape it must read, and nothing writes it again.
 *
 * The directory is renamed rather than deleted when every retirement landed: a leftover is a marker
 * that says "already migrated", and a file nobody can read any more is worth more than a silence.
 *
 * Value-only I/O, no state, and the clock and the paths are the caller's.
 */

import { readdir, readFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { hasErrorCode } from "../../../lib/kernel/core/errors.ts";
import { retireName, type TeamFile } from "./team-retired.ts";

/** The directory the old store lived in. */
export const LEGACY_DIR = "standings";

/** What it is renamed to, which is how a second run knows the work is done. */
export const LEGACY_DONE_DIR = "standings.v1";

/** One retirement as the old files carried it. */
export interface LegacyRetirement {
	/** The label the person barred. */
	label: string;
	/** Why, in their words. */
	why: string;
	/** Who to ask to lift it. */
	ask: string;
}

/** What the old directory held. */
export interface LegacyStore {
	/** The retirements to move, in file order. */
	retired: LegacyRetirement[];
	/** How many holder files were dropped: the names a session takes again rather than restores. */
	names: number;
	/** How many files this build could not read at all, which are dropped with the rest. */
	unreadable: number;
}

/**
 * What the old store still holds, or `undefined` when there is none — the ordinary answer on every
 * repository that has already been migrated, and the one question this costs them.
 */
export async function readLegacy(dir: string): Promise<LegacyStore | undefined> {
	let files: string[];
	try {
		files = await readdir(join(dir, LEGACY_DIR));
	} catch (error) {
		if (hasErrorCode(error, "ENOENT")) return undefined;
		throw error;
	}
	const store: LegacyStore = { retired: [], names: 0, unreadable: 0 };
	for (const file of files.filter((name) => name.endsWith(".json")).sort()) {
		const parsed = await readStandingsJson(join(dir, LEGACY_DIR, file));
		const slot = asLegacySlot(parsed);
		if (slot === undefined) store.unreadable += 1;
		else if (slot.kind === "retired") store.retired.push(slot);
		else store.names += 1;
	}
	return store;
}

/** What one migration did, or why it left the store where it was. */
export type LegacyMigration =
	| { kind: "none" }
	| { kind: "failed"; error: string; left: number }
	| { kind: "migrated"; retired: readonly string[]; names: number; unreadable: number };

/**
 * Move the retirements into `team.json` and retire the old directory.
 *
 * One retirement at a time, through the one writer that owns that record, so a run that dies halfway
 * leaves the files where they are and the next one picks up from the names already moved. The
 * directory is only renamed once every one of them landed: a leftover means "read me again", and a
 * half-migrated repository that said it was done would lose what it had not moved.
 */
export async function migrateStandings(file: TeamFile): Promise<LegacyMigration> {
	const store = await readLegacy(file.dir);
	if (store === undefined) return { kind: "none" };
	const moved: string[] = [];
	for (const entry of store.retired) {
		const written = await retireName({ ...file, label: entry.label, why: entry.why, ask: entry.ask, worn: [] });
		// Already retired is the second run of a migration that got this far before: not a failure, and
		// the name is exactly where the person put it.
		if (!written.ok && !written.error.includes("already retired")) {
			return { kind: "failed", error: written.error, left: store.retired.length - moved.length };
		}
		moved.push(entry.label);
	}
	try {
		await rename(join(file.dir, LEGACY_DIR), join(file.dir, LEGACY_DONE_DIR));
	} catch (error) {
		return { kind: "failed", error: String(error), left: 0 };
	}
	return { kind: "migrated", retired: moved, names: store.names, unreadable: store.unreadable };
}

/** JSON, or nothing when the file is not JSON at all. */
async function readStandingsJson(path: string): Promise<unknown> {
	const text = await readFile(path, "utf-8").catch(() => undefined);
	if (text === undefined) return undefined;
	try {
		return JSON.parse(text) as unknown;
	} catch {
		return undefined;
	}
}

/** One old file, as this migration reads it: a person's retirement, or a holder's name to drop. */
type LegacySlot = (LegacyRetirement & { kind: "retired" }) | { kind: "teammate" };

/**
 * One old file as the shape this migration reads, or nothing.
 *
 * A retirement needs all three of its facts to be worth carrying: a tombstone with no reason would put
 * a name out of reach and tell a reader nothing, which is worse than the name being free.
 */
function asLegacySlot(value: unknown): LegacySlot | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const record = value as Record<string, unknown>;
	if (record.v !== 1 || typeof record.label !== "string" || record.label === "") return undefined;
	if (record.kind === "teammate") return { kind: "teammate" };
	if (record.kind !== "retired") return undefined;
	const retired = record.retired;
	if (typeof retired !== "object" || retired === null) return undefined;
	const entry = retired as Record<string, unknown>;
	if (typeof entry.why !== "string" || typeof entry.ask !== "string") return undefined;
	return { kind: "retired", label: record.label, why: entry.why, ask: entry.ask };
}
