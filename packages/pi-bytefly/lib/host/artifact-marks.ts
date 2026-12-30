/**
 * Held-artifact marks: the names a facet records in a base store, kept in one neutral dotfile so a
 * later session with no provider loaded still spares them.
 *
 * The held collect answers from providers that are loaded, and with none loaded it answers empty —
 * which is right for a solo store and wrong for a store whose artifact a facet records by name. A
 * facet that knows those names writes them here when its record changes; a sweep reads them
 * alongside the live providers, so the store's own bound governs only what nobody holds.
 */

import { open, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { ensurePrivateDir, FILE_MODE, readJsonResult, writeJsonAtomic } from "./files.ts";

/** The dotfile a store carries beside its artifacts; plan retention ignores dotfiles as plans. */
export const ARTIFACT_HELD_MARKS_FILE = ".held-artifacts.json";

/** The document shape this build writes; a newer or malformed one reads as no marks. */
interface MarksDocument {
	v?: unknown;
	held?: unknown;
}

/** Every held name the document records, by kind, tolerating anything this build cannot read. */
function marksByKind(raw: unknown): Record<string, string[]> {
	if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
	const document = raw as MarksDocument;
	if (document.v !== 1 || typeof document.held !== "object" || document.held === null) return {};
	if (Array.isArray(document.held)) return {};
	const out: Record<string, string[]> = {};
	for (const [kind, names] of Object.entries(document.held as Record<string, unknown>)) {
		if (!Array.isArray(names)) continue;
		out[kind] = names.filter((name): name is string => typeof name === "string" && name !== "");
	}
	return out;
}

/** The path one store's held marks live at. */
export function artifactMarksPath(dir: string): string {
	return join(dir, ARTIFACT_HELD_MARKS_FILE);
}

/**
 * The names a facet recorded as still held for `kind` in the store at `dir`.
 *
 * Missing, malformed or unreadable is no marks: the store's own bound is the fallback, as it is
 * with no provider loaded. A facet's provider, when loaded, still answers the live names itself.
 */
export async function readArtifactHeldMarks(dir: string, kind: string): Promise<ReadonlySet<string>> {
	const result = readJsonResult(artifactMarksPath(dir));
	if (result.state !== "ok") return new Set();
	const names = marksByKind(result.value)[kind] ?? [];
	return new Set(names);
}

/** How long a marks writer waits for a peer's lock, and how old a lock may be before reclaim. */
const LOCK_RETRY_MS = 10;
const LOCK_WAIT_MS = 2_000;
const LOCK_STALE_MS = 5_000;

/** Serialize one read-modify-write through a sibling lock file, reclaiming a stale lock. */
async function withMarksLock<T>(path: string, run: () => Promise<T>): Promise<T> {
	const lock = `${path}.lock`;
	const deadline = Date.now() + LOCK_WAIT_MS;
	for (;;) {
		let handle: Awaited<ReturnType<typeof open>>;
		try {
			handle = await open(lock, "wx", FILE_MODE);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
			try {
				const info = await stat(lock);
				if (Date.now() - info.mtimeMs > LOCK_STALE_MS) {
					await rm(lock, { force: true });
					continue;
				}
			} catch {
				// The lock vanished between open and stat; retry the acquire.
			}
			if (Date.now() >= deadline) throw new Error(`artifact marks at ${path} are locked: ${lock}`);
			await new Promise((resolve) => setTimeout(resolve, LOCK_RETRY_MS));
			continue;
		}
		try {
			return await run();
		} finally {
			await handle.close().catch(() => undefined);
			await rm(lock, { force: true }).catch(() => undefined);
		}
	}
}

/**
 * Record the names a facet still holds for `kind`, replacing that kind's list and preserving the
 * others. An empty list clears the kind, so a store whose cards were all archived stops sparing
 * old names; the read-modify-write is serialized by a sibling lock and the publish is atomic, so
 * concurrent kinds cannot lose each other's list.
 */
export async function writeArtifactHeldMarks(dir: string, kind: string, names: Iterable<string>): Promise<void> {
	const path = artifactMarksPath(dir);
	ensurePrivateDir(dir);
	await withMarksLock(path, async () => {
		const result = readJsonResult(path);
		const held = result.state === "ok" ? marksByKind(result.value) : {};
		const next = [...new Set([...names].filter((name) => typeof name === "string" && name !== ""))].sort();
		if (next.length === 0) delete held[kind];
		else held[kind] = next;
		await writeJsonAtomic(path, { v: 1, held });
	});
}
