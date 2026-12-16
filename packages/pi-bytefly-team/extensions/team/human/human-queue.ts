/**
 * The shared human queue: messages addressed to `person`, stored one file per message under
 * `<team>/human/`.
 *
 * It is store state rather than a session inbox: every pane's board reads it, no session may own it,
 * and it is not filed under `mail/` so the roster's per-session ledger never counts it. A file is the
 * ordinary bus message shape with `toRole: "person"`, `to: "person"`, and `toLabel: "human queue"`.
 *
 * Arrival ordering is `mail.ts`'s — the file's mtime, with the name settling a tie — and the message
 * TTL sweep and `discard` work over this directory the same way they work over the mail inboxes.
 */

import { rm, stat } from "node:fs/promises";
import { join } from "node:path";
import {
	dropIfEmpty,
	JSON_SUFFIX,
	listJson,
	readJsonAs,
	writeJsonAtomic,
} from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import { type BusMessage, isBusMessage, listArrivals } from "@gavin-hu/pi-bytefly/lib/record/session/mail.ts";
import { HUMAN_DIR_NAME } from "@gavin-hu/pi-bytefly/lib/record/team/root.ts";

/** One message in the human queue, with the arrival the queue orders it by. */
export interface HumanEntry {
	message: BusMessage;
	/** When the file landed, by mtime: the clock every session shares. */
	at: number;
}

/** The human queue directory under a team root. */
export function humanDirOf(teamDir: string): string {
	return join(teamDir, HUMAN_DIR_NAME);
}

/** One message's file in the human queue. */
export function humanFileOf(teamDir: string, id: string): string {
	return join(humanDirOf(teamDir), `${id}${JSON_SUFFIX}`);
}

/** Write one person-addressed message into the shared human queue. */
export async function writeHumanMessage(teamDir: string, message: BusMessage): Promise<void> {
	await writeJsonAtomic(humanFileOf(teamDir, message.id), message);
}

/** Every readable human-queue message, oldest arrival first. */
export async function readHumanQueue(teamDir: string): Promise<HumanEntry[]> {
	const dir = humanDirOf(teamDir);
	const entries: HumanEntry[] = [];
	for (const { name, at } of await listArrivals(dir)) {
		const message = readJsonAs(join(dir, name), isBusMessage);
		if (message !== undefined) entries.push({ message, at });
	}
	return entries;
}

/** End the human-queue messages the ids name, answering which ids left. */
export async function discardHuman(teamDir: string, ids: readonly string[]): Promise<string[]> {
	const wanted = new Set(ids);
	const dir = humanDirOf(teamDir);
	const removed: string[] = [];
	for (const file of await listJson(dir)) {
		const id = file.slice(0, -JSON_SUFFIX.length);
		if (!wanted.has(id)) continue;
		await rm(join(dir, file), { force: true });
		removed.push(id);
	}
	if (removed.length > 0) await dropIfEmpty(dir);
	return removed.sort();
}

/** Remove human-queue messages past the message TTL, answering how many files went. */
export async function pruneHuman(teamDir: string, now: number, ttlMs: number): Promise<number> {
	const dir = humanDirOf(teamDir);
	let removed = 0;
	let remaining = 0;
	for (const file of await listJson(dir)) {
		const path = join(dir, file);
		const message = readJsonAs(path, isBusMessage);
		const written =
			message !== undefined
				? message.at
				: await stat(path).then(
						(info) => info.mtimeMs,
						() => now,
					);
		if (now - written <= ttlMs) {
			remaining += 1;
			continue;
		}
		await rm(path, { force: true });
		removed += 1;
	}
	if (remaining === 0) await dropIfEmpty(dir);
	return removed;
}
