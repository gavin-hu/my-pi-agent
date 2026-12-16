/**
 * The inbox's own half of the mail vocabulary: message ids, the text cap, and the ask helpers.
 *
 * `lib/record/session/mail.ts` keeps the seam every bus reader needs — the message shape, its guard,
 * and the order a queue is read in. What only the team extension's doors and tools ask for lives
 * here: minting an id, folding a keyed resend, naming the asks a read keeps answerable, and wording
 * an ask's text (#1825).
 */

import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { clipText } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { readJsonAs } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import {
	type BusMessage,
	isBusMessage,
	listArrivals,
	type MessageKind,
} from "@gavin-hu/pi-bytefly/lib/record/session/mail.ts";

/** The kinds this build reads, in one list, so a guard and a label table cannot disagree. */
export const MESSAGE_KINDS: readonly MessageKind[] = ["message", "event", "ask", "handoff"];

/**
 * The longest text a message, a handoff, or an offer may carry.
 *
 * The envelope's own bound: `protocol.ts` refuses a send over it, the tool schemas publish it as
 * `maxLength`, and a workflow notice clips to it rather than being refused.
 */
export const MAX_MESSAGE_TEXT = 4_000;

/**
 * A new message's id: the clock it was made at, and four bytes, so two sends in one millisecond differ.
 *
 * The id is the file's name in every inbox that received it (`idOfFile` reads it back), and the word
 * `replyTo`, `key` and a drop answer take — the message's identity in the one place the envelope is
 * defined, so the bus and its readers cannot spell an id two ways.
 */
export function messageId(at: number): string {
	return `${at}-${randomBytes(4).toString("hex")}`;
}

/** Whether two messages are the same send: everything but the delivery's own id, recipient and time. */
function sameSend(a: unknown, b: BusMessage): boolean {
	if (!isBusMessage(a) || a.key === undefined) return false;
	return (
		a.key === b.key &&
		a.from === b.from &&
		a.toRole === b.toRole &&
		a.kind === b.kind &&
		a.text === b.text &&
		(a.paths ?? []).join("\u0000") === (b.paths ?? []).join("\u0000")
	);
}

/**
 * Whether one inbox already holds this message: the same body, from the same sender, under the
 * same key.
 *
 * A send gets a fresh id every time, so a duplicate is found by what the message says rather than
 * by its name. That is what keeps a keyed resend folding into the copy still waiting while a
 * resend after that copy was consumed is a new message its recipient is told about — the same id
 * would be a file the recipient's cursor already names, and so mail nobody hears of.
 *
 * The delivery is not part of the comparison: `at` differs on every send, the recipient is the
 * inbox this asks, and `fromLabel` may have been renamed since — none of them changes the message.
 */
export async function holdsMessage(dir: string, message: BusMessage): Promise<boolean> {
	if (message.key === undefined) return false;
	for (const { name } of await listArrivals(dir)) {
		if (sameSend(readJsonAs(join(dir, name), isBusMessage), message)) return true;
	}
	return false;
}

/**
 * The asks a reply names while the inbox still holds them: its own id, or the key its asker gave it.
 *
 * One half of the reply's rule, and named for the store it reads — the other half is {@link shownAsk},
 * over the asks a `read` handed over. A projection over messages a caller already holds, never a read
 * of its own: `runtime.send` has the replier's inbox open when it asks, and the two words are compared
 * here so the rule that accepts a reply and the rule that prints an ask cannot name it differently
 * (card #1047).
 */
export function inboxAsk(messages: readonly BusMessage[], replyTo: string): BusMessage | undefined {
	return messages.find((message) => message.kind === "ask" && (message.id === replyTo || message.key === replyTo));
}

/**
 * How many asks one session's reads may keep answerable, past the mail that is still waiting.
 *
 * One page's worth: `team read`'s `limit` tops out at the bus's page, so a read never drops the
 * asks it just handed over. A reader that keeps reading still loses the oldest, and a reply to one of
 * those is refused rather than misattributed.
 */
export const MAX_SHOWN_ASKS = 50;

/**
 * One ask a read handed over: the file's id and the id its asker minted, either of which a reply names.
 *
 * The two words and nothing else — the body and the sender belong to the inbox, and a record of what a
 * session was shown only has to answer whether a reply named one of them.
 */
export interface ShownAsk {
	/** The message's id: the name of the file it landed under. */
	id: string;
	/** The id the asker minted for its question, which the body prints; absent for an ask sent without one. */
	key?: string;
}

/**
 * What a session may still answer, after one more read: this page's asks, and the older ones it keeps.
 *
 * Deduped by message id, because a read shows the same mail again — a note may outlive the read that
 * told it — and an ask recorded twice would spend the bound on nothing. The oldest falls off past
 * {@link MAX_SHOWN_ASKS}, so the record stays a page rather than a second inbox.
 */
export function rememberAsks(shown: readonly ShownAsk[], messages: readonly BusMessage[]): ShownAsk[] {
	const merged = new Map(shown.map((ask) => [ask.id, ask]));
	for (const message of messages) {
		if (message.kind !== "ask") continue;
		merged.set(message.id, { id: message.id, ...(message.key === undefined ? {} : { key: message.key }) });
	}
	return [...merged.values()].slice(-MAX_SHOWN_ASKS);
}

/**
 * Whether a reply names an ask a read handed over, by either word.
 *
 * The other half of {@link inboxAsk}, over the record the reading door keeps: an ask whose file a
 * person cleared or the TTL ended is still one the session was shown, which is the whole of what the
 * gate promises.
 */
export function shownAsk(shown: readonly ShownAsk[], replyTo: string): ShownAsk | undefined {
	return shown.find((ask) => ask.id === replyTo || ask.key === replyTo);
}

/**
 * The sentence for mail files this build could not read.
 *
 * Named rather than counted, because the name is what a person needs to look at the file, and
 * bounded to three so a directory full of them cannot fill a transcript or a pane. They are not
 * gone: the store leaves them on disk for a build that can read them, and the message TTL ends
 * them. One body because the transcript, a roster row's hover title and the queue's line all say
 * this about the same files — and because the page receives this body's source, it calls nothing:
 * the names arrive flattened from the read that found them.
 */
export function unreadableText(files: readonly string[]): string {
	if (files.length === 0) return "";
	const named = files.slice(0, 3).join(", ");
	const rest = files.length > 3 ? ` and ${files.length - 3} more` : "";
	return `Mail this build cannot read: ${named}${rest} — left on disk, cleared by the TTL.`;
}

/**
 * The id one ask carries, quotable in the reply.
 *
 * Minted by the asker rather than taken from the bus's `messageId`: that one is written into the record
 * when the message is sent, and this id has to be inside the text being sent. Three random bytes is
 * enough for a session's questions, and the prefix keeps it from reading as a session id.
 */
export function askId(): string {
	return `a${randomBytes(3).toString("hex")}`;
}

/** What the asker asks when they name no question: an ask with no text is a message nobody can act on. */
export const DEFAULT_QUESTION = "how is it going?";

/**
 * What an ask says: the question, and the one way back.
 *
 * The reply target is written out because an `ask` is the one kind with no protocol of its own, and the
 * answer it expects is the reason the id on the wire matters: a `replyTo` that names no ask is refused
 * (#1047), so the sentence names the ask and where the answer goes. Clipped to the bus's limit like
 * every other body here.
 */
export function askText(question: string, ask: string, reply: { to: string }): string {
	return clipText(
		[
			`Ask ${ask}: ${question}`,
			`Reply with \`team send to "${reply.to}" replyTo "${ask}"\` — the ask waits on that answer, and the bus prints it as \`re: ${ask}\`.`,
		].join("\n"),
		MAX_MESSAGE_TEXT,
	);
}
