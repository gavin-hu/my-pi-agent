/**
 * One message file in one inbox, landed at a stated mtime — the fixture both mail suites need.
 *
 * A suite that reads the bus's mail writes real files: the properties that matter (arrival order, a
 * file that will not parse, a message no record holds) are properties of a directory, not of a
 * value. Shared by `session/mail.test.ts` and `session/ledger.test.ts`, which read the same files
 * for different questions.
 */

import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scratchDir } from "./env.ts";
import type { makeTempTracker } from "./git.ts";
import type { BusMessage } from "@gavin-hu/pi-bytefly/lib/record/session/mail.ts";
import { MAIL_DIR_NAME } from "@gavin-hu/pi-bytefly/lib/record/session/layout.ts";
import type { MailRecord } from "@gavin-hu/pi-bytefly/lib/record/session/ledger.ts";

/** A record the ledger can count against: the id, the name, and what it was told. */
export const mailRecord = (id: string, told: string[] = []): MailRecord => ({ id, label: id, told });

/** One message file in one inbox, landing at a stated mtime so a queue's order is stated too. */
export function landMessage(
	busDir: string,
	inbox: string,
	message: Partial<BusMessage> & { id: string },
	mtime: number,
): void {
	const dir = join(busDir, MAIL_DIR_NAME, inbox);
	mkdirSync(dir, { recursive: true });
	const full: BusMessage = {
		from: "s-1",
		fromLabel: "team-lead",
		to: "s-2",
		toLabel: "billing-core",
		kind: "handoff",
		text: "take this card",
		at: mtime,
		...message,
	} as BusMessage;
	const path = join(dir, `${full.id}.json`);
	writeFileSync(path, `${JSON.stringify(full, null, 2)}\n`, "utf-8");
	utimesSync(path, mtime / 1000, mtime / 1000);
}

/** A fresh bus directory for one case. */
export function mailBusDir(temps: ReturnType<typeof makeTempTracker>): string {
	return scratchDir(temps, "pi-session-mail-");
}
