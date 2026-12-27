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
 *
 * The inbox's own helpers — ids, the text cap, and the ask vocabulary — live in the team
 * extension's `inbox/mail.ts` since #1825; this module keeps only the seam every bus reader needs.
 */

import { stat } from "node:fs/promises";
import { join } from "node:path";
import { asRecord } from "@gavin-hu/pi-bytefly/lib/base/value.ts";

/** What a message is for: a note, a broadcast, a question, or work handed over. */
export type MessageKind = "message" | "event" | "ask" | "handoff";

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
async function docFiles(): Promise<typeof import("@gavin-hu/pi-bytefly/lib/host/files.ts")> {
	return import("@gavin-hu/pi-bytefly/lib/host/files.ts");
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

/**
 * One inbox's message files, in the order they arrived.
 *
 * The names alone, for the reader that opens each file anyway: `session-bus` reads the mail it is
 * about to consume, so the arrival `listArrivals` hands out would be paid for and thrown away.
 */
export async function listMessages(dir: string): Promise<string[]> {
	return (await listArrivals(dir)).map((arrival) => arrival.name);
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
