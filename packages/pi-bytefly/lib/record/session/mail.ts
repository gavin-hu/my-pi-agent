/**
 * The session bus's mail, read as data.
 *
 * `session-bus` owns the mail: it writes one file per recipient, consumes what a
 * reader asked for, and prunes what nobody read. Two other readers need the same
 * shape without the bus's code — the terminal can be in a session whose bus never
 * started, and the Team tab draws a repository's whole mail queue from the files —
 * so the message's fields, the order a queue is read in, and the guard that says a
 * file is a message live here once, and `session-bus` imports them back.
 *
 * Ordering is the one rule worth stating twice: a message's own `at` is the
 * sender's clock, and a peer whose clock runs ahead would sort to the back of the
 * queue it just joined. A file's mtime is when the message landed here, which every
 * session shares — so the queue is ordered by arrival, and the file name settles a
 * tie that one filesystem tick produced.
 *
 * **Waiting is a read, never a take.** {@link readMailLedger} looks at every inbox and
 * removes nothing: an inbox is its owner's to consume, and a page that deleted what
 * it drew would eat the mail it was describing.
 */

import { randomBytes } from "node:crypto";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { clipText } from "../../base/text.ts";
import { asRecord } from "../../base/value.ts";

/** What a message is for: a note, a broadcast, a question, or work handed over. */
export type MessageKind = "message" | "event" | "ask" | "handoff";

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

/** One message waiting in a recipient's inbox. */
export interface BusMessage {
	id: string;
	from: string;
	fromLabel: string;
	/** Recipient session id. */
	to: string;
	toLabel: string;
	/** The role word this message was addressed by, when it was one. */
	toRole?: string;
	kind: MessageKind;
	text: string;
	/**
	 * The sender's name for this message, when it gave one.
	 *
	 * A key is how a resend folds into the copy still waiting instead of arriving as a second one;
	 * it is not an identity, so every delivery keeps its own id — a reused id would be a file the
	 * recipient's cursor already names, and a message nobody is ever told about.
	 */
	key?: string;
	paths?: string[];
	/**
	 * The id of the message this one answers, when it answers one — an ask's id in the workflow's use.
	 *
	 * Not the same as `key`: a key folds a resend, and this is a link a reader can follow. The bus
	 * keeps it opaque; `session` prints it as `re: <id>` and a caller decides what it means.
	 */
	replyTo?: string;
	/**
	 * What this message is about, in the sender's own spelling — a card's `#673`, in the workflow's
	 * use — kept to one line, at most 64 characters.
	 *
	 * Opaque to the bus for the same reason `replyTo` is: the transport carries a reference, and
	 * the domain that made it is the one that reads it.
	 */
	about?: string;
	at: number;
}

/** Whether a parsed file is a message this build can read. */
export function isBusMessage(value: unknown): value is BusMessage {
	const entry = asRecord(value);
	if (!entry) return false;
	return (
		typeof entry.id === "string" &&
		typeof entry.from === "string" &&
		typeof entry.fromLabel === "string" &&
		typeof entry.to === "string" &&
		typeof entry.toLabel === "string" &&
		(entry.toRole === undefined || typeof entry.toRole === "string") &&
		typeof entry.kind === "string" &&
		typeof entry.text === "string" &&
		typeof entry.at === "number" &&
		(entry.key === undefined || typeof entry.key === "string") &&
		(entry.replyTo === undefined || typeof entry.replyTo === "string") &&
		(entry.about === undefined || typeof entry.about === "string") &&
		(entry.paths === undefined || (Array.isArray(entry.paths) && entry.paths.every((path) => typeof path === "string")))
	);
}

/** One message file, and the moment it landed in the inbox it sits in. */
export interface Arrival {
	/** The file's name, which is where its message id is read from. */
	name: string;
	/** The file's mtime: when the message became this inbox's, on the clock every session shares. */
	at: number;
}

/** The document layer: one file listed, one parsed. Deferred for the reason above. */
async function docFiles(): Promise<typeof import("../../host/files.ts")> {
	return import("../../host/files.ts");
}

/**
 * One inbox's message files, in the order they arrived, each with the arrival it was ordered by.
 *
 * A file published between the readdir and the stat is already read by the next poll, so
 * a stat that fails drops the file rather than failing the page. Two files that landed in
 * one filesystem tick tie on the mtime, and the name settles it so the page is stable.
 *
 * The stamp is handed out rather than kept, because a queue read needs it: the ledger draws the
 * age of every message and used to stat each file a second time for the one number this pass had
 * already read.
 */
export async function listArrivals(dir: string): Promise<Arrival[]> {
	const { listJson } = await docFiles();
	const names = await listJson(dir);
	const stamped = await Promise.all(
		names.map((name) =>
			stat(join(dir, name)).then(
				(info): Arrival | undefined => ({ name, at: info.mtimeMs }),
				() => undefined,
			),
		),
	);
	return stamped
		.filter((entry): entry is Arrival => entry !== undefined)
		.sort((a, b) => a.at - b.at || a.name.localeCompare(b.name));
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
	const { readJsonAs } = await docFiles();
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
 * One inbox's message files, in the order they arrived.
 *
 * The names alone, for the reader that opens each file anyway: `session-bus` reads the mail it is
 * about to consume, so the arrival `listArrivals` hands out would be paid for and thrown away.
 */
export async function listMessages(dir: string): Promise<string[]> {
	return (await listArrivals(dir)).map((arrival) => arrival.name);
}

/** The inbox directories under one repository's bus, hashed as the bus names them. */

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
 * The watch a session asked for, in one word.
 *
 * `off` is a door's `listen: false` and is never turned back on by another door; absent is a record
 * written before this field existed. A start adopts it, so a restart restores what the user asked
 * for instead of the mode the next join happens to spell.
 */
export type WatchMode = "off" | "on" | "wake";

/** The watch field's own guard, for the word a record states beside the pair a peer reads. */
export function isWatchMode(value: unknown): value is WatchMode {
	return value === "off" || value === "on" || value === "wake";
}

/**
 * The listening field, read only when it is the shape the bus writes.
 *
 * A malformed field is not a reason to hide a teammate: the row still draws, and the only thing
 * lost is the claim that mail will reach it. Here rather than in a reader because
 * `lib/session-tool.ts` reads the same field over a tool result rather than over a file — one
 * reader for one shape.
 */
export function watchingOf(value: unknown): { armed: boolean; wake: boolean } | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const { armed, wake } = value as Record<string, unknown>;
	return typeof armed === "boolean" && typeof wake === "boolean" ? { armed, wake } : undefined;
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
