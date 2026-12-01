/**
 * The one thing `team` says that no card transition does: the ask, and where its answer goes.
 *
 * The transport is `lib/session/client.ts`'s `Deliver`, so a suite fakes one seam for both verbs
 * and the tool's ordering is testable without a bus.
 */

import { randomBytes } from "node:crypto";
import { clipText } from "../../lib/format.ts";
import { MAX_MESSAGE_TEXT } from "../../lib/session/mail.ts";

/**
 * What the lead asks when it names no question.
 *
 * One sentence, because `question` is optional and an ask with no text would be a message
 * a peer cannot act on: the round says what a session holds, so what it cannot say is how
 * the work is going.
 */
export const DEFAULT_QUESTION = "how is it going?";

/**
 * What an `ask` says: the question, and the one way back.
 *
 * The reply target is written out because an `ask` is the one kind with no protocol of its own,
 * and the answer it expects is the reason the id on the wire matters: a `replyTo` that names no
 * ask is refused (#1047), so the sentence names the ask and where the answer goes. Clipped to the
 * bus's limit like every other body here.
 */
export function askText(question: string, ask: string, reply: ReplyRoute): string {
	return clipText(
		[
			`Ask ${ask}: ${question}`,
			`Reply with \`session send to "${reply.to}" replyTo "${ask}"\` — the ask waits on that answer, and the bus prints it as \`re: ${ask}\`.`,
		].join("\n"),
		MAX_MESSAGE_TEXT,
	);
}

/**
 * A short id for one ask, quotable in the reply.
 *
 * Minted here rather than taken from the bus's `messageId`: that one is written into the record when
 * the message is sent, and this id has to be inside the text being sent. Three random bytes is
 * enough for a session's questions, and the prefix keeps it from reading as a session id.
 */
export function askId(): string {
	return `a${randomBytes(3).toString("hex")}`;
}

/**
 * Where a peer's answer goes: the asker's own address, which the bus resolves as an id first and a
 * label only where it holds none.
 *
 * The id is the point — it survives the asker renaming itself or its record being pruned — and the
 * ask's own id reaches the reply through the envelope's `key` since card #1047, so the sentence
 * here names only where the answer goes.
 */
export interface ReplyRoute {
	/** The string a peer passes to `session send`. */
	to: string;
}
