/**
 * A session record on this repository's bus, written where `readRoster` reads it, and a message
 * landed in a recipient's inbox. The e2e side owns these writers rather than importing `test/`.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { utimes } from "node:fs/promises";
import { join } from "node:path";
import { createBusStore } from "@gavin-hu/pi-bytefly-team/extensions/team/mail/store/bus.ts";
import type { BusMessage } from "@gavin-hu/pi-bytefly-team/extensions/team/mail/types.ts";
import {
	MAIL_DIR_NAME,
	MEMBERS_DIR_NAME,
	storedName,
} from "@gavin-hu/pi-bytefly-team/extensions/team/session/layout.ts";
import { LEAD } from "./board-fixture.ts";
import { notifyFixtureChange, notifyFixtureChangeSoon } from "./notify.ts";

/** The fields a suite varies; everything else in the file is the bus's own shape. */
export interface BusRecord {
	id: string;
	label: string;
	lastSeen: number;
	pid?: number;
	watching?: { armed: boolean; wake: boolean };
	host?: string;
	details?: Record<string, unknown>;
}

const DEFAULTS = { mode: "tui", pid: 0, cwd: "", repoRoot: "", startedAt: 50, lastSeen: 100 };

/** Write one session record under `busDir`, and answer the file it wrote. */
export function writeBusRecord(busDir: string, record: BusRecord): string {
	const dir = join(busDir, MEMBERS_DIR_NAME);
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${record.id}.json`);
	const full = { ...DEFAULTS, cwd: busDir, repoRoot: busDir, ...record };
	writeFileSync(file, JSON.stringify(full), "utf-8");
	notifyFixtureChangeSoon();
	return file;
}

/** The record a join leaves: the session, and the watch a team door asks for — armed, and waking. */
export function writeJoinedRecord(busDir: string, record: Omit<BusRecord, "pid" | "watching">): string {
	return writeBusRecord(busDir, { ...record, watching: { armed: true, wake: true } });
}

/** One message file's contents, written under `to`'s inbox. */
export const busMessage = (id: string, to: string, at = 100): BusMessage => ({
	id,
	from: "s1",
	fromLabel: "one",
	to,
	toLabel: "two",
	kind: "message",
	text: "hello",
	at,
});

/** One message a session filed: stamped, from that session, and overridable field by field. */
export const filedBy = (
	from: { id?: string; label: string },
	at: number,
	fields: Partial<BusMessage> & { id: string; to: string; toLabel: string },
): BusMessage => ({
	...busMessage(fields.id, fields.to, fields.at ?? at),
	from: from.id ?? from.label,
	fromLabel: from.label,
	...fields,
});

/** One message landed in its recipient's inbox, arriving at `at`. */
export async function landMessage(busDir: string, message: BusMessage, at: number): Promise<void> {
	const store = createBusStore({ dir: busDir });
	await store.writeMessage(message.to, message);
	await utimes(join(busDir, MAIL_DIR_NAME, storedName(message.to), `${message.id}.json`), at / 1000, at / 1000);
	await notifyFixtureChange();
}

/** One message as a desk suite files it: from the lead, at the stamp the suite's clock names. */
export function filedAt(now: number, fields: Parameters<typeof filedBy>[2]): BusMessage {
	return filedBy(LEAD, now, fields);
}
