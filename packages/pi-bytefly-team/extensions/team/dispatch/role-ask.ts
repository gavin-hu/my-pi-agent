/**
 * Re-file a parked role ask into one chosen session's inbox, under its original message identity.
 *
 * A vacant `role:<word>` inbox is not a session: nobody wakes for it, and a reply needs the ask in
 * the replier's own inbox. Dispatch picks an eligible idle session and moves the same file there, so
 * the id, key, sender and `replyTo` path stay the ones the asker minted.
 */

import { rm } from "node:fs/promises";
import { dirname } from "node:path";
import { dropIfEmpty, readJsonAs, writeJsonAtomic } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import { busPaths } from "@gavin-hu/pi-bytefly/lib/record/session/layout.ts";
import { isBusMessage } from "@gavin-hu/pi-bytefly/lib/record/session/mail.ts";
import { type RoleAddress, roleInboxId } from "@gavin-hu/pi-bytefly/lib/record/team/role-address.ts";

/** What one re-file needs: the team root, the parked role, the message and its new owner. */
export interface RefileAskInput {
	/** The team/root directory the bus is filed under. */
	dir: string;
	/** The role word whose parked inbox holds the ask. */
	role: RoleAddress;
	/** The message id, which is its file name in the parked inbox. */
	messageId: string;
	/** The chosen session id whose inbox receives the copy. */
	target: string;
	/** The chosen session's label, written beside its id. */
	targetLabel: string;
}

/**
 * Move one parked ask to a session inbox, answering whether the parked file was there.
 *
 * A missing parked file is not an error: another pass or the TTL may have ended it, and the caller
 * treats `false` as an escalation rather than writing a second copy. The original id, key and sender
 * survive; only the recipient fields name the chosen session.
 */
export async function refileParkedAsk(input: RefileAskInput): Promise<boolean> {
	const paths = busPaths(input.dir);
	const from = paths.messageOf(roleInboxId(input.role), input.messageId);
	const message = readJsonAs(from, isBusMessage);
	if (message === undefined) return false;
	await writeJsonAtomic(paths.messageOf(input.target, message.id), {
		...message,
		to: input.target,
		toLabel: input.targetLabel,
	});
	await rm(from, { force: true });
	await dropIfEmpty(dirname(from));
	return true;
}
