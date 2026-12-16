/**
 * One card's file: the bytes it holds, the temp it is built in, and the three ways one is published.
 *
 * Five shapes, one subject — a card file is published, never patched. A *create* hard-links a temp
 * onto the name, so two adds cannot share an id and the loser retries. An *update* renames over the
 * old file, with the removal-on-EPERM fallback Windows needs. A *drop* first writes the tombstone
 * into `ended/` and then removes the card, so a crash between the two leaves a card with a note
 * explaining it rather than a card gone unexplained. An *archive* renames the file into the other
 * pile, unchanged, because the pile it lies in is the whole of what an archive means.
 *
 * What this module does not know is *whether* a write may happen: the store takes the lock, asks
 * `applyOp`, and only then calls one of these. Nothing here reads a card back to decide anything —
 * `revisionOnDisk` and the byte comparison the guard makes are the store's, because they are about
 * a write's outcome rather than its shape.
 *
 * The heights and modes are `json.ts`'s; the names are `path.ts`'s.
 *
 * One removal is not a write of a card, and it is here because it is the same subject: a file is
 * published and removed one instant at a time. A read followed by an unlink is two instants: something
 * reads a file, decides it may go, and the unlink takes whatever is at the name by then. That is how a
 * lock's takeover frees a rival's fresh lock, and `{@link removeIfProven}` is the window that makes
 * the removal one instant. What counts as proof is not the same question for every caller — a lock's
 * token says whose file it is, an mtime says whether its writer is gone — so the caller answers it;
 * this module owns the window and the restore, which are the same whoever is asking.
 */

import { randomBytes } from "node:crypto";
import { link, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { hasErrorCode } from "@gavin-hu/pi-bytefly/lib/base/errors.ts";
import { ensurePrivateDir, FILE_MODE } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import type { Card, EndedCard } from "@gavin-hu/pi-bytefly/lib/record/board/card.ts";
import { fileNameFor } from "@gavin-hu/pi-bytefly/lib/record/board/path.ts";
import { readdirSafe } from "@gavin-hu/pi-bytefly/lib/record/board/pile.ts";

/** An in-flight temp file older than this was left by a process that died. */
const TEMP_STALE_MS = 60 * 60 * 1_000;

/** One record as the bytes a file holds: tab-indented JSON with a closing newline. */
export function serialize(record: Card | EndedCard): string {
	// A card's lane is derived from its facts, so it is not written: the file states who holds the
	// card, what it waits on and the merge that closed it, and `readCard` derives the lane from them.
	// A tombstone keeps its lane, because it is a record of where the card ended and nothing derives it.
	const written = "why" in record ? record : withoutLane(record);
	return `${JSON.stringify(written, null, "\t")}\n`;
}

/** The card as a file holds it: every fact the record carries but the lane it derives. */
function withoutLane(card: Card): Omit<Card, "lane"> {
	const { lane: _lane, ...rest } = card;
	return rest;
}

/** A temp path in one pile: never matched by the reader's own pattern. */
function tempPath(dir: string): string {
	return join(dir, `.tmp-${process.pid}-${Math.random().toString(16).slice(2, 10)}`);
}

/** Write one card: a temp file in the same directory, then a rename over the old one. */
export async function writeCardFile(dir: string, id: string, card: Card): Promise<void> {
	const temp = tempPath(dir);
	await writeFile(temp, serialize(card), { mode: FILE_MODE });
	try {
		await renameInto(temp, join(dir, fileNameFor(id)));
	} catch (error) {
		await rm(temp, { force: true });
		throw error;
	}
}

/**
 * Publish a new card, and answer whether the name was free.
 *
 * The exclusive create is what makes the id allocator safe without a lock: a link fails when the
 * name is taken, so the caller learns the id was claimed and asks for the next one. `false` is a
 * lost race, not a failure.
 */
export async function publishCard(dir: string, id: string, card: Card): Promise<boolean> {
	const temp = tempPath(dir);
	await writeFile(temp, serialize(card), { mode: FILE_MODE });
	try {
		await link(temp, join(dir, fileNameFor(id)));
		return true;
	} catch (error) {
		if (!hasErrorCode(error, "EEXIST")) throw error;
		return false;
	} finally {
		await rm(temp, { force: true });
	}
}

/**
 * Write the record of a card that has ended.
 *
 * Exclusive like a create, so the id ends once: a retry that finds the record already there is
 * the same end, not a second one. The actor is narrowed to the one fact the tombstone keeps, so
 * the floor holds no rule's shape.
 */
export async function writeEnded(
	endedDir: string,
	card: Card,
	actor: { readonly label: string },
	now: number,
): Promise<void> {
	ensurePrivateDir(endedDir);
	// The tombstone's own module loads with the drop that writes one: a board that never drops a card
	// pays nothing for it, and the record's version is not a second literal here to drift.
	const { ENDED_VERSION } = await import("@gavin-hu/pi-bytefly/lib/record/board/card.ts");
	const ended: EndedCard = {
		v: ENDED_VERSION,
		id: card.id,
		title: card.title,
		lane: card.lane,
		by: actor.label,
		...(card.owner === undefined ? {} : { owner: card.owner }),
		at: now,
		why: "dropped",
	};
	const temp = tempPath(endedDir);
	await writeFile(temp, serialize(ended), { mode: FILE_MODE });
	try {
		await link(temp, join(endedDir, fileNameFor(card.id)));
	} catch (error) {
		if (!hasErrorCode(error, "EEXIST")) throw error;
	} finally {
		await rm(temp, { force: true });
	}
}

/**
 * Move one card's file into the archive.
 *
 * A rename, not a write: the record does not change, and the pile it lies in is the whole of
 * what an archive means.
 */
export async function moveCard(from: string, to: string, id: string): Promise<void> {
	ensurePrivateDir(to);
	await renameInto(join(from, fileNameFor(id)), join(to, fileNameFor(id)));
}

/**
 * Rename one file over or onto another, with the fallback this platform needs.
 *
 * Windows refuses a rename onto an open file, so removing the target first is the only way
 * through there; every caller has already read what it is replacing, which is what bounds what
 * the removal can lose.
 */
export async function renameInto(source: string, target: string): Promise<void> {
	try {
		await rename(source, target);
	} catch (error) {
		if (!hasErrorCode(error, "EPERM") && !hasErrorCode(error, "EACCES") && !hasErrorCode(error, "EEXIST")) throw error;
		await rm(target, { force: true });
		await rename(source, target);
	}
}

/** Remove a temp file a process that died mid-write left behind. */
export async function sweepTemps(dir: string): Promise<void> {
	const entries = await readdirSafe(dir);
	const cutoff = Date.now() - TEMP_STALE_MS;
	for (const entry of entries) {
		if (!entry.startsWith(".tmp-")) continue;
		const path = join(dir, entry);
		const info = await stat(path).catch(() => undefined);
		if (info && info.mtimeMs < cutoff) await unlink(path).catch(() => undefined);
	}
}

/**
 * Remove the file at `path` if the copy this call took aside proves it may go.
 *
 * `prove` reads the moved file and answers for it; `true` removes it, `false` puts it back. A name
 * that was taken again meanwhile keeps its newer file — that file is why this call's own was stale
 * — and the moved copy is removed either way, so a refusal leaves nothing beside the one it kept.
 *
 * `false` is not a failure: something was there that this call did not earn, or nothing was.
 */
export async function removeIfProven(path: string, prove: (moved: string) => Promise<boolean>): Promise<boolean> {
	const moved = `${path}.gone-${process.pid}-${randomBytes(4).toString("hex")}`;
	try {
		await rename(path, moved);
	} catch {
		// It left while this call was looking, which is somebody else having removed it.
		return false;
	}
	if (await prove(moved)) {
		await rm(moved, { force: true });
		return true;
	}
	await putBack(moved, path);
	return false;
}

/**
 * Put a file this call moved aside back in place, or leave the newer file that took the name.
 *
 * A failed link is the answer, not a problem: whatever holds the name now is newer than what this
 * call moved, so that one stays and this call's own copy is removed.
 */
async function putBack(moved: string, path: string): Promise<void> {
	try {
		await link(moved, path);
	} catch {
		// The name is taken again: whatever holds it now is newer than what this call moved.
	}
	await rm(moved, { force: true });
}
