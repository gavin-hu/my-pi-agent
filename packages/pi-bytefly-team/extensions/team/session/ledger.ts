/**
 * The mail a board counts: what was written, what was told, and what nobody holds.
 *
 * The mailbox is [`mail.ts`](./mail.ts)'s — one message, its guard, the order a queue is read in.
 * This module answers the other question: given the records and one bus directory, every message on
 * it, which ids a reader has not been told about, which asks a reply already names, and which files
 * belong to no record at all. A board reads it every second, so the answer is a value, never a write.
 *
 * The direction is one way: `mail.ts` holds the message and the inbox walk, and this module reads
 * them. Value-only beyond the one read, and the clock is the caller's.
 *
 * The team extension's debt rules and unaccounted-mail reader live in `dispatch/dispatch-rules.ts`
 * and `mail/status.ts` since #1825; this module keeps the read and count seam.
 */

import { readdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { readJsonAs } from "@gavin-hu/pi-bytefly/lib/host/files.ts";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { busPaths, storedName } from "./layout.ts";
import { type BusMessage, isBusMessage, type MessageKind, listArrivals } from "./mail.ts";

/**
 * The mail on one bus, as one read found it: the rows oldest first, the asks a reply already names,
 * and the files this build cannot parse.
 *
 * No cap here: the bus keeps every message until its TTL, a person ends it, or a read ends the note it
 * told, so the page a surface draws — and the limit it spends — belong to that surface.
 */
export interface WaitingPage {
	/** Oldest first, uncapped: the order is when a message landed, never a sender's clock. */
	messages: WaitingMail[];
	/**
	 * Every `replyTo` on the bus, by the value a reply carries: an ask's own id, or the `key` its
	 * asker minted. An ask is answered when this names either, which is the one fact a debt needs.
	 */
	replies: ReadonlySet<string>;
	/**
	 * Message files the queue cannot draw, because this build cannot parse them.
	 *
	 * Not counted anywhere a reader takes for mail: they are not waiting to be read, and no read
	 * clears them. Named because the file is there until its TTL — a page that stayed silent about
	 * it would draw a queue that disagrees with `team status`.
	 */
	refused?: readonly string[];
}

/**
 * One session a message is waiting for.
 *
 * The id is the identity: an inbox belongs to it, and `presenceOf` answers by it alone, so a name a
 * later session took cannot lend this row that session's liveness. The label is the sentence the row
 * prints, recorded when the message was sent.
 */
export interface WaitingRecipient {
	/** The session this copy was addressed to, which is also whose inbox it sits in. */
	id: string;
	/** The name the sender addressed it by, as display text. */
	label: string;
	/**
	 * Whether a session record holds this inbox.
	 *
	 * `false` is the copy nothing can read again until a session resumes that id: the inbox outlives
	 * the record the bus pruned, so the file is still there and nobody's. Optional rather than always
	 * stated, because a caller assembling a page by hand says nothing about holding, and a surface must
	 * read that as "not said" rather than as nobody's mail.
	 */
	held?: boolean;
}

/** One message waiting anywhere on the bus, as the page shows it. */
export interface WaitingMail {
	/** The sender's message id; one value per message, however many inboxes hold it. */
	id: string;
	from: string;
	fromLabel: string;
	/** The role word this message was addressed by, when it was one. */
	toRole?: string;
	kind: MessageKind;
	/** The key its sender minted, which a reply may name in place of this message's id. */
	key?: string;
	/** The card a handoff assigns, so a board can tell whether that card has moved. */
	about?: string;
	/**
	 * The message this one answers, when it answers one.
	 *
	 * Held because a desk draws the thread: a reply that names its parent but not what that parent said
	 * reads as a message that arrived from nowhere. Absent when the sender answered nothing.
	 */
	replyTo?: string;
	/** The files the sender named, when it named any: the one fact a reader opens a message for and cannot infer. */
	paths?: readonly string[];
	/**
	 * The recipients it is waiting for, in the order the files were read.
	 *
	 * A broadcast is one file per recipient sharing one id, so this is where the two
	 * shapes meet: one recipient is a message, more than one is the fan-out it really was.
	 * Folded by id rather than by name, so two sessions that share a label stay two, and one
	 * session's copy in two inboxes stays one.
	 */
	to: WaitingRecipient[];
	/** The text, whole: the page wraps it in a tooltip rather than a row. */
	text: string;
	/** When the first copy landed, by file mtime — the clock every session shares. */
	at: number;
}

/** What the ledger needs of one bus record: who it is, what it is called, and what it was told. */
export interface MailRecord {
	id: string;
	label: string;
	/** Message ids its cursor names: the mail it already heard of. */
	told: readonly string[];
}

/** One inbox, as one pass over the bus found it. */
export interface InboxMail {
	/** The session it belongs to: the record's id when one holds it, else the id its mail names. */
	id: string;
	/** The record's label, or the one the mail was addressed by when no record holds it. */
	label: string;
	/** Whether a record holds this inbox: mail in one no record names is unaccounted for. */
	held: boolean;
	/** Every message file in it, in arrival order, with the arrival it was ordered by. */
	mail: Array<{ message: BusMessage; at: number }>;
	/** Files this build cannot read: counted in `untold`, and named rather than drawn. */
	unreadable: string[];
	/** The message ids its owner has been told about. */
	told: ReadonlySet<string>;
	/** Files written that its owner has not been told about: the number every surface draws. */
	untold: number;
}

/** One repository's bus, read once. */
export interface MailLedger {
	/** Every inbox the bus holds, in the order their directories sort. */
	inboxes: InboxMail[];
	/** Every message on the bus, folded by id, oldest first, uncapped. */
	messages: WaitingMail[];
	/** Every `replyTo` any file on the bus carries: what says an ask has been answered. */
	replies: ReadonlySet<string>;
	/** What the inboxes a record holds add up to: the one number a row, a chip or a count draws. */
	untold: number;
}

/**
 * How long an ask may sit unanswered before the seat counts it as a debt rather than a turn in
 * flight.
 *
 * A turn is minutes — a browser file can take a minute, and `SESSION_TTL_MS` treats a stopped session as gone
 * within half an hour — so an hour is several turns long: a peer that has had that much time and has
 * not answered is not going to answer because the seat asked again. A shorter bound nags a peer that
 * is mid-run; a longer one lets the debt outlive the session that owed it.
 */
export const ASK_BOUND_MS = 60 * 60_000;

/** The asks one inbox holds that are past the bound and that nothing on the bus answers. */
export interface OverdueAsks {
	/** How many there are that a live asker could still answer. */
	count: number;
	/** The oldest of them, by arrival mtime: the age the seat's line prints. */
	since: number;
	/**
	 * The asks whose asker holds no record any more.
	 *
	 * An answer is a file in the asker's inbox, so an ask from a session the bus has pruned is one
	 * nobody can read: it is counted apart rather than counted as owed, because a debt nobody can pay
	 * makes the line that lists debts unreadable (#1395).
	 */
	gone: number;
}

/**
 * One repository's bus, read once: every inbox, every message, and the number each owner is owed.
 *
 * The records are the caller's, not read here, because the two questions a page asks — who is on
 * the bus, and how much mail is waiting — come from the same files, and a page that read the
 * records twice would pay for the second read on every frame. A record's `told` is what makes the
 * count "written and not told": a file whose id the cursor names is mail its owner already heard
 * of, so it is neither drawn as waiting nor counted.
 *
 * The count is what the record can *read*: a file this build cannot parse is named in
 * `unreadable` and left out of the number, because a row that counted it would promise its reader
 * mail no line explains and no read clears. The file itself stays where it is until its TTL — it
 * may be mail a newer build can read.
 *
 * Nothing is removed: an inbox is its owner's to consume, and a page that deleted what it drew
 * would eat the mail it was describing.
 */
export async function readMailLedger(busDir: string, records: readonly MailRecord[]): Promise<MailLedger> {
	const held = new Map(records.map((record) => [storedName(record.id), record]));
	const byId = new Map<string, WaitingMail>();
	const replies = new Set<string>();
	const inboxes: InboxMail[] = [];
	let untold = 0;
	for (const dir of await inboxDirs(busDir)) {
		const record = held.get(basename(dir));
		const inbox: InboxMail = {
			id: record?.id ?? basename(dir),
			label: record?.label ?? basename(dir),
			held: record !== undefined,
			mail: [],
			unreadable: [],
			told: new Set(record?.told ?? []),
			untold: 0,
		};
		for (const { name, at } of await listArrivals(dir)) {
			const message = readJsonAs(join(dir, name), isBusMessage);
			if (message === undefined) {
				// Flattened where the name is read, because a message file is written by a peer and
				// every reader of this list prints it — the transcript, a row's title, a pane's line.
				inbox.unreadable.push(sanitizeLine(name));
				continue;
			}
			// The inbox is the identity, not the file: a message's own `to` is what the sender
			// addressed, while an inbox belongs to one session id and its record names it. An inbox
			// no record holds still says whose mail it is through the files inside it, which is the
			// id a resumed session can adopt.
			const recipient = {
				id: record?.id ?? message.to,
				label: record?.label ?? message.toLabel,
				held: record !== undefined,
			};
			if (record === undefined) {
				inbox.id = recipient.id;
				inbox.label = recipient.label;
			}
			if (message.replyTo !== undefined) replies.add(message.replyTo);
			if (!inbox.told.has(message.id)) inbox.untold += 1;
			inbox.mail.push({ message, at });
			const seen = byId.get(message.id);
			if (seen === undefined) {
				byId.set(message.id, {
					id: message.id,
					from: message.from,
					fromLabel: message.fromLabel,
					kind: message.kind,
					...(message.toRole === undefined ? {} : { toRole: message.toRole }),
					...(message.key === undefined ? {} : { key: message.key }),
					...(message.about === undefined ? {} : { about: message.about }),
					...(message.replyTo === undefined ? {} : { replyTo: message.replyTo }),
					...(message.paths === undefined ? {} : { paths: message.paths }),
					to: [recipient],
					text: message.text,
					at,
				});
				continue;
			}
			// The same message in a second inbox: one row, one more recipient, and the
			// earlier of the two arrivals, which is when it first became anyone's. The id
			// decides, so a name a second session took is a second line and not the same one.
			if (!seen.to.some((each) => each.id === recipient.id)) seen.to.push(recipient);
			seen.at = Math.min(seen.at, at);
		}
		if (inbox.held) untold += inbox.untold;
		inboxes.push(inbox);
	}
	// Oldest first: the front of a queue is the item waiting longest, and the id settles a tie
	// that one filesystem tick produced.
	const messages = [...byId.values()].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
	return { inboxes, messages, replies, untold };
}

/** How much mail one session's inbox holds that its record has not been told about. */
export function untoldIn(ledger: MailLedger, id: string): number {
	return ledger.inboxes.find((inbox) => inbox.id === id)?.untold ?? 0;
}

/**
 * Whether the bus holds an answer to this ask: a `replyTo` naming the message's id, or the `key` its
 * asker minted.
 *
 * The whole bus is the judge rather than one inbox, because the answer is filed in the asker's — and
 * absent `replies` means nobody has answered anything, which is a question rather than an absence.
 */
export function answered(message: Pick<WaitingMail, "id" | "key">, replies: ReadonlySet<string> | undefined): boolean {
	return replies?.has(message.id) === true || (message.key !== undefined && replies?.has(message.key) === true);
}

/**
 * The asks in one session's inbox that landed before `until` and that nothing on the bus answers.
 *
 * One inbox rather than the whole ledger: an ask is one recipient's debt, and the seat's line asks
 * about its own inbox. The age is the arrival's, so a message re-addressed to a second inbox is as
 * old as the first copy that landed.
 *
 * `alive` is the sessions this read could still reach — every id whose record is not `gone` — and it
 * is what tells a debt from a memorial: an ask whose asker has left cannot be answered, because a
 * reply is a file in the asker's inbox. Absent, every asker counts, which is the answer for a caller
 * that read no records at all.
 */
export function overdue(
	ledger: MailLedger,
	id: string,
	until: number,
	alive?: ReadonlySet<string>,
): OverdueAsks | undefined {
	const inbox = ledger.inboxes.find((each) => each.id === id);
	if (inbox === undefined) return undefined;
	let count = 0;
	let gone = 0;
	let oldest: number | undefined;
	for (const { message, at } of inbox.mail) {
		if (message.kind !== "ask" || at >= until || answered(message, ledger.replies)) continue;
		oldest = oldest === undefined ? at : Math.min(oldest, at);
		if (alive !== undefined && !alive.has(message.from)) gone += 1;
		else count += 1;
	}
	return oldest === undefined ? undefined : { count, since: oldest, gone };
}

/**
 * The bus's page: every message it holds, oldest first, and what a reader needs to judge a debt.
 *
 * A broadcast lands as one file per recipient, so the files that share an id are one message and are
 * drawn once, with every recipient it waits for — folded by session id, because the name it was
 * addressed by may have been taken since. The age is the first copy's.
 *
 * The cap a surface draws is that surface's: this answers what the bus holds, so a reader that wants
 * fewer slices it and counts what it left out.
 */
export function mailOf(ledger: MailLedger): WaitingPage {
	const refused = refusedOf(ledger);
	// Absent rather than empty, the idiom every optional fact here follows: a reader that draws
	// nothing for "no refused files" cannot draw a line about them either.
	return { messages: ledger.messages, replies: ledger.replies, ...(refused.length === 0 ? {} : { refused }) };
}

/** The files one session's inbox holds that this build cannot read. */
export function refusedIn(ledger: MailLedger, id: string): readonly string[] {
	return ledger.inboxes.find((inbox) => inbox.id === id)?.unreadable ?? [];
}

/**
 * Every refused file the queue's rows would have drawn, for the inboxes a row belongs to.
 *
 * The inboxes no record holds are left out on purpose: `mail/status.ts`'s `unaccountedOf` already
 * counts every file there, readable or not, so a queue that named them twice would overstate what is
 * waiting.
 */
function refusedOf(ledger: MailLedger): readonly string[] {
	return ledger.inboxes.filter((inbox) => inbox.held).flatMap((inbox) => inbox.unreadable);
}

/** The inbox directories under one repository's bus, hashed as the bus names them. */
async function inboxDirs(busDir: string): Promise<string[]> {
	try {
		const entries = await readdir(busPaths(busDir).mail, { withFileTypes: true });
		return entries
			.filter((entry) => entry.isDirectory())
			.map((entry) => entry.name)
			.sort()
			.map((name) => join(busPaths(busDir).mail, name));
	} catch {
		// No bus here, or no mail ever addressed: both are "nothing is waiting".
		return [];
	}
}
