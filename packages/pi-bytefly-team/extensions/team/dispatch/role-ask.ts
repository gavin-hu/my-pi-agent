/**
 * Re-file a parked role ask into one chosen session's inbox, under its original message identity.
 *
 * A vacant `role:<word>` inbox is not a session: nobody wakes for it, and a reply needs the ask in
 * the replier's own inbox. Dispatch picks an eligible idle session and moves the same file there, so
 * the id, key, sender and `replyTo` path stay the ones the asker minted.
 */

import { rm } from "node:fs/promises";
import { dirname } from "node:path";
import { readJsonAs, writeJsonAtomic } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import { dropIfEmpty } from "../empty-dir.ts";
import { busPaths } from "../session/layout.ts";
import { isBusMessage } from "../session/mail.ts";
import { type RoleAddress, roleInboxId } from "../role/role-address.ts";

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
	/** The previous target inbox a retargeted ask may be read from, when the parked file is already gone. */
	fromTarget?: string;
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
	const parked = paths.messageOf(roleInboxId(input.role), input.messageId);
	const parkedMessage = readJsonAs(parked, isBusMessage);
	const previous =
		parkedMessage === undefined && input.fromTarget !== undefined
			? paths.messageOf(input.fromTarget, input.messageId)
			: undefined;
	const previousMessage = previous === undefined ? undefined : readJsonAs(previous, isBusMessage);
	const found =
		parkedMessage !== undefined
			? { from: parked, message: parkedMessage }
			: previous !== undefined && previousMessage !== undefined
				? { from: previous, message: previousMessage }
				: undefined;
	if (found === undefined) return false;
	const to = paths.messageOf(input.target, found.message.id);
	if (to === found.from) return true;
	await writeJsonAtomic(to, {
		...found.message,
		to: input.target,
		toLabel: input.targetLabel,
	});
	await rm(found.from, { force: true });
	await dropIfEmpty(dirname(found.from));
	return true;
}
