/**
 * The words the session bus prints: what the model reads, and the message grammar every surface
 * shares.
 *
 * Everything that came from another session is untrusted text: it is sanitized here, at the boundary
 * that builds the sentence, and paths and labels are rendered as one line. Three of those words are
 * needed by audiences that style them differently — the transcript rows, the notice, the board's
 * screen — so `messageMeta`, `messagePaths` and `ageText` live here rather than in whichever module
 * drew a line first. What a surface keeps is its frame: a row trails the meta, the notice
 * parenthesises the paths, the screen prefixes them.
 */

import { ageWords, clipText, formatAge, plural, sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { MAX_MESSAGE_TEXT, unreadableText } from "../inbox/mail.ts";
import type { RosterState } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { type PeerMark, peerMark } from "../roster/who.ts";
import { SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { shortId } from "./protocol.ts";
import type { ReadCursor } from "./protocol.ts";
import type {
	BusMessage,
	ClaimRecord,
	CursorSource,
	Direction,
	KeptMail,
	RoleSendResolution,
	SessionStatus,
	UnaccountedPage,
} from "./types.ts";

/** The separator as a glyph, for the scan that neutralizes it inside a value. */
const SEPARATOR_GLYPH = SEPARATORS.item.trim();

/**
 * One field of the meta grammar.
 *
 * Sanitized like any other text another session wrote, and with the separator taken out: the kind is
 * an enum and `replyTo` is on the reference alphabet, but a label is only closed up to one line
 * (`normalizeLabel`) and `about` is the sender's own spelling — so those two can hold the glyph,
 * and either would otherwise read as a field it is not. Exported because the notice builds the same
 * `label · kind` pair and must not answer the question differently.
 */
export function metaField(value: string): string {
	return sanitizeLine(value.split(SEPARATOR_GLYPH).join(""));
}

/** The sender and the kind, and the references the message carries: `api-core · handoff`. */
export function messageMeta(message: BusMessage): string {
	const role =
		message.toRole === undefined
			? ""
			: `${SEPARATORS.item}to ${metaField(message.toRole)} → ${metaField(message.toLabel)}`;
	const answered = message.replyTo === undefined ? "" : `${SEPARATORS.item}re: ${metaField(message.replyTo)}`;
	const about = message.about === undefined ? "" : `${SEPARATORS.item}about: ${metaField(message.about)}`;
	return `${metaField(message.fromLabel)}${SEPARATORS.item}${sanitizeLine(message.kind)}${role}${answered}${about}`;
}

/** The paths a message carries, sanitized and joined, or an empty string when it names none. */
export function messagePaths(message: BusMessage): string {
	return message.paths?.length ? message.paths.map((path) => sanitizeLine(path)).join(", ") : "";
}

/**
 * One id a discard or withdraw kept, with the reason it stayed: a live peer still holds its copy,
 * or the bus holds no unread file for it. One wording for the result line and the expanded rows.
 */
export function keptMailText(entry: KeptMail): string {
	return entry.reason === "held"
		? `${sanitizeLine(entry.id)} held by ${sanitizeLine(entry.holder)} (live)`
		: `${sanitizeLine(entry.id)} not on this bus`;
}

/**
 * The word a record's row carries: a mark when the next call acts on one, `working` inside a live
 * turn, and nothing at all for a session that is simply there.
 *
 * The order is the rule. A dead process outranks the stamp it left behind — a crashed session's
 * `turnAt` is not a turn anyone is in. A peer whose mail waits is said before the work it is in the
 * middle of, because the mark is what a caller acts on. And an idle peer is every peer, so a word on
 * every row would say nothing.
 *
 * Here rather than in `lib/record/session/roster.ts`, which owns the mark: a module the entry pays for
 * before its first draw is a budget that may only fall. This is the bus's row vocabulary —
 * `peerMark` is still the roster's — so it costs the registration graph nothing, and a second
 * screen that wants it lifts it then.
 */
export type PresenceWord = PeerMark | "working";

/** The word a record's row carries, or undefined when it earns none. */
export function presenceWord(session: {
	state: RosterState | undefined;
	listening?: boolean;
	turnAt?: number;
}): PresenceWord | undefined {
	const mark = peerMark(session);
	if (mark !== undefined) return mark;
	// Only a live record is at work: the heartbeat is the gate, so a stale stamp never reads as busy.
	return session.state === "live" && session.turnAt !== undefined ? "working" : undefined;
}

/**
 * How long ago something was, in the words every surface prints: `just now`, `3m ago`, `2h ago`.
 *
 * `lib/format.ts`'s `formatAge` decides the number and the unit (`now` inside 45 seconds, then `3m`,
 * `2h`, `2d`) and its `ageWords` says what a reader is told about it; this is the bus's one call
 * over both, for the text it builds from two numbers rather than from an age it already has.
 */
export function ageText(now: number, at: number): string {
	return ageWords(formatAge(now, at));
}

/**
 * A handoff is an instruction rather than a notification, so the notice reads this much of
 * it: the card, its paths, and the step to take all sit past the point where a message
 * preview stops.
 */
export const HANDOFF_PREVIEW = 800;

function claimLine(claim: ClaimRecord): string {
	return `${sanitizeLine(claim.path)} · ${sanitizeLine(claim.ownerLabel)}`;
}

/**
 * The status listing: sessions, unread counts, claims, and this session's alerts.
 *
 * `now` is the clock the unaccounted ages are read with, passed rather than reached for: a sentence
 * that says `3h` is a fact about two numbers, and a test that could not pin them could not hold it.
 */
export function formatStatus(status: SessionStatus, now: number): string {
	const sessions = status.sessions.map((session) => {
		const unread = session.unread > 0 ? ` · ${session.unread} unread` : "";
		const label = sanitizeLine(session.label);
		const cwd = sanitizeLine(session.cwd);
		// What the next call acts on rides the row it describes: a peer whose process is gone is refused,
		// one that is not listening reads the mail at its next turn, and one inside a turn is `working`.
		const word = presenceWord({
			state: session.state,
			listening: session.watching?.armed,
			...(session.turnAt === undefined ? {} : { turnAt: session.turnAt }),
		});
		const where = `${sanitizeLine(session.mode)}${word === undefined ? "" : ` · ${word}`}`;
		// The other direction of one debt: what that peer owes this session, beside the mail it owes.
		const owed = session.owed === undefined ? "" : ` · ${plural(session.owed, "ask")} owed`;
		return `- ${label} (${shortId(session.id)}) · ${cwd} · ${where}${unread}${owed}`;
	});
	const claims = status.claims.map((claim) => `- ${claimLine(claim)}`);
	const alerts = status.watching ? [`Alerts: inbox watch on${status.watching.wake ? " (wake)" : ""}`] : [];
	// Mail no record accounts for has no session row to sit under, so it is named once, under the
	// sessions it is missing from. A bus where every message has a record draws nothing here.
	const unaccounted = status.unaccounted ? unaccountedLines(status.unaccounted, now) : [];
	const human = humanLines(status.human ?? [], now);
	const roles =
		status.roles === undefined ? [] : [`Roles: ${status.roles.map((role) => role.text).join(SEPARATORS.item)}`];
	// A file this build cannot read is inside the count above and can never leave it except by its
	// TTL, so the read that parsed it names it: a number nobody can act on is worse than a name.
	const refused = unreadableText(status.unreadable ?? []);
	// A start that skipped a step still reads: the board draws this bus, and only a peer on another
	// machine, or a pid the host could not date, is what the missing step would have answered.
	const degraded =
		status.degraded === undefined || status.degraded.length === 0
			? []
			: [`Degraded: ${status.degraded.join(", ")} — a start step this bus can run without.`];
	return [
		`Sessions (${status.sessions.length})`,
		...(sessions.length > 0 ? sessions : ["- none"]),
		...(refused === "" ? [] : ["", refused]),
		...(unaccounted.length > 0 ? ["", ...unaccounted] : []),
		...(human.length > 0 ? ["", ...human] : []),
		...(roles.length > 0 ? ["", ...roles] : []),
		...(degraded.length > 0 ? ["", ...degraded] : []),
		"",
		`Claims (${status.claims.length})`,
		...(claims.length > 0 ? claims : ["- none"]),
		...(alerts.length > 0 ? ["", ...alerts] : []),
		"",
		// The address is the id itself for a session with no title, so the tail beside it would say the
		// same thing twice (card #1077).
		`You: ${sanitizeLine(status.me.label)}${status.onBus ? "" : " \u00b7 not on the bus yet \u2014 `/team join` puts you on it"}`,
	].join("\n");
}

/** How many unaccounted messages a listing names before it counts the rest. */
export const UNACCOUNTED_LINES = 6;

/** How much of a body the listing shows: enough to recognise the mail, not a transcript of it. */
export const UNACCOUNTED_PREVIEW = 60;

/**
 * The mail no record holds, as the lines the status listing prints: a headline naming the count and
 * the tab that acts on it, then one line per message — `- <id> · <sender> · <kind> · <age> · <first
 * line>`.
 *
 * The id is printed whole because it is the message's identity on every surface — `replyTo` answers
 * one, a row is keyed by one — and an id clipped to its tail names no message a reader can follow.
 * The body is clipped, because this is a status listing and not a read — `team read` never does
 * the same, and cannot here either: there is no record whose inbox this mail is.
 *
 * The headline's number is the page's, which counts files: a file this build cannot parse is kept
 * by the TTL and counts there, so a bus holding one reads as one more than the lines it names. It is
 * still the number a person acts on, because the board draws the page it counts.
 */
export function unaccountedLines(page: UnaccountedPage, now: number): string[] {
	if (page.count === 0) return [];
	const lines = [
		`Unaccounted (${page.count}): mail for a record the bus no longer holds \u2014 \`team discard <ids>\` or the board's tab ends one`,
	];
	for (const { message, at } of page.messages.slice(0, UNACCOUNTED_LINES)) {
		const preview = clipText(sanitizeLine(message.text), UNACCOUNTED_PREVIEW);
		lines.push(
			`- ${sanitizeLine(message.id)}${SEPARATORS.item}${messageMeta(message)}${SEPARATORS.item}${ageText(now, at)}${SEPARATORS.item}${preview}`,
		);
	}
	const rest = page.count - Math.min(page.messages.length, UNACCOUNTED_LINES);
	if (rest > 0) lines.push(`- and ${rest} more`);
	return lines;
}

/**
 * The listen mode a surface just set, and where the mail goes now.
 *
 * Not a join's line: the page changes how mail reaches a session that is already on the bus, and
 * a sentence borrowed from `join` would tell the reader it had just put itself there.
 */
/**
 * The shared human queue, as the status listing prints it: a headline naming the count, then one
 * line per message — `- <id> · <sender> · <kind> · <age> · <first line>`.
 */
export function humanLines(entries: readonly { message: BusMessage; at: number }[], now: number): string[] {
	if (entries.length === 0) return [];
	const lines = [`Needs you (${entries.length}): person-addressed mail \u2014 \`team discard <ids>\` ends one`];
	const shown = entries.slice(0, UNACCOUNTED_LINES);
	for (const { message, at } of shown) {
		const preview = clipText(sanitizeLine(message.text), UNACCOUNTED_PREVIEW);
		lines.push(
			`- ${sanitizeLine(message.id)}${SEPARATORS.item}${sanitizeLine(message.fromLabel)}${SEPARATORS.item}${sanitizeLine(message.kind)}${SEPARATORS.item}${ageText(now, at)}${SEPARATORS.item}${preview}`,
		);
	}
	const rest = entries.length - shown.length;
	if (rest > 0) lines.push(`- and ${rest} more`);
	return lines;
}

export function formatWatch(watching: { armed: boolean; wake: boolean }): string {
	if (!watching.armed) return "Not listening: mail waits in the inbox.";
	return watching.wake
		? "Listening: a new message raises one turn."
		: "Listening: new messages appear at your next turn.";
}

/**
 * The whole read is bounded at one message's maximum body: `inbox` is the surface the
 * prompt tells the model to run, so it is also the largest thing the bus can put in a
 * context. The cap is `inbox/mail.ts`'s `MAX_MESSAGE_TEXT` — the same number `send`
 * refuses a body over, and a read never clips one — so a read costs at most one full-length
 * message: a burst of them is one message per call, where a page that clipped each body
 * would have shown a sliver of every one and deleted the rest.
 */
export const INBOX_BUDGET = MAX_MESSAGE_TEXT;

/** One inbox read: the text the model reads, how many messages it covers, and the way on. */
export interface ReadPage {
	text: string;
	shown: number;
	/**
	 * The cursor the tail named for the next page, when it named one.
	 *
	 * The field is the direction the page walked, and the id is the last row the page *printed* — the
	 * page's own last id unless the byte budget cut a row: a cursor naming a message nobody saw would
	 * skip it on the way to the one behind.
	 */
	cursor?: ReadCursor;
}

/** One message as a numbered line, its body whole and its paths on a second line. */
function inboxLine(message: BusMessage, index: number): string {
	const paths = message.paths?.length
		? `\n   paths: ${message.paths.map((path) => sanitizeLine(path)).join(", ")}`
		: "";
	// The same grammar the transcript row and the notice use, so a reference reaches the model's
	// read as it reaches a screen — this line hand-built `from · kind` and dropped both.
	return `${index + 1}. ${messageMeta(message)}${SEPARATORS.item}${sanitizeLine(message.text)}${paths}`;
}

/**
 * The sentence for mail files this build could not read, re-exported from where it is owned.
 *
 * The page prints it too — a roster row's title and the queue's line — and the page bundle embeds
 * its source, so the one body lives in `inbox/mail.ts`.
 */
export { unreadableText };

/** The word a page that walked back prints when there is nothing older to show. */
export const NOTHING_OLDER = "Nothing older in the inbox.";

/**
 * One inbox read, printed from its cursor outward and bounded.
 *
 * Every body is rendered whole. A read displays and then tells, so a clipped body would hide the
 * rest of a message the model never read; the ceiling therefore bounds how many whole messages one
 * read takes, not how much of one it prints. The first message is rendered whatever its size: a cap
 * that showed nothing would leave a caller holding unread mail it can neither see nor name.
 *
 * `shown` is what the caller may consume, and every message it counts reached the text in
 * full. The messages past that point are named rather than rendered, so the tail is true
 * because the mail behind it is left in the inbox for the next read.
 *
 * `waiting` is the mail outside this window for another reason — the caller's `limit`, or
 * mail the caller did not load — and it is counted into the same tail, because it is the
 * same instruction back. It is not clamped here: the caller counts the inbox, not the
 * window it happened to read, so a burst past the peek's own cap is named whole.
 *
 * `next` says the caller can page, and what the page's last message is: the tail then names the
 * last row it printed as the cursor that continues it, in the field `direction` names — `after`
 * for a page that walked newer, `before` for one that walked back. A caller with no cursor to
 * offer — the notice's preview — passes none and keeps the plain sentence.
 *
 * `note` is a line the caller owes above the rows — why the page starts where it does, when the
 * cursor it was given was not one it could use — and it is charged to the same budget the rows are:
 * a page that loses a row to it is still a page whose tail names the way on.
 */
export function formatInbox(
	messages: readonly BusMessage[],
	waiting = 0,
	unreadable: readonly string[] = [],
	next?: string,
	note?: string,
	direction: Direction = "newer",
): ReadPage {
	const refused = unreadableText(unreadable);
	if (messages.length === 0) {
		// The note still prints: an empty page is exactly when a caller needs to hear that its cursor
		// named nothing, and a single word alone would read as "there was never anything there".
		const empty = refused === "" ? (direction === "older" ? NOTHING_OLDER : "Inbox empty.") : refused;
		return { text: [empty, ...(note === undefined ? [] : [note])].join("\n"), shown: 0 };
	}
	const lines: string[] = note === undefined ? [] : [note];
	let used = note === undefined ? 0 : note.length + 1;
	let shown = 0;
	for (const message of messages) {
		const line = inboxLine(message, shown);
		if (shown > 0 && used + line.length > INBOX_BUDGET) break;
		lines.push(line);
		used += line.length + 1;
		shown += 1;
	}
	// The unreadable files are not waiting to be read, so they are not part of what a second
	// `read` would return: counting them here is how a tail promises mail nobody can have.
	const more = Math.max(0, messages.length - shown + waiting - unreadable.length);
	const way = direction === "newer" ? "more" : "older";
	// The field follows the direction, because a cursor continues the page the way it walked.
	const field = direction === "newer" ? "after" : "before";
	// The caller offers the page's last id; a row the byte budget cut is not the way on, because a
	// cursor past a message nobody saw skips it. So the tail names the last row it printed.
	const id = next === undefined ? undefined : (messages[shown - 1]?.id ?? next);
	if (more > 0) {
		lines.push(
			id === undefined
				? `… ${more} ${way} in the inbox — run \`read\` again.`
				: `… ${more} ${way} in the inbox — run \`read\` again with \`${field}: "${id}".`,
		);
	}
	if (refused !== "") lines.push(refused);
	return { text: lines.join("\n"), shown, ...(more > 0 && id !== undefined ? { cursor: { field, id } } : {}) };
}

/**
 * One read of the mail: the bodies, and what the telling did to the files behind them.
 *
 * `read` marks what it shows as told, so the count falls and no notice repeats it. The files stay —
 * unless the section clears on read, which ends the notes the page told — and the last line says which
 * happened: a reader who took this for a consume would not know it can ask again, and one told the
 * files are kept would go looking for a page this call deleted. The cursor the page names is passed
 * back to the caller, which is what puts it in `details` as well as in the tail.
 */
export function formatRead(
	messages: readonly BusMessage[],
	waiting = 0,
	unreadable: readonly string[] = [],
	next?: string,
	note?: string,
	direction: Direction = "newer",
	cleared?: readonly string[],
): ReadPage {
	const read = formatInbox(messages, waiting, unreadable, next, note, direction);
	if (read.shown === 0) return read;
	const keeping = "Marked told; every file is kept, so `read` shows them again.";
	const ended = `Marked told, and ${cleared?.length === 1 ? "one note" : `${cleared?.length} notes`} cleared — \`read\` shows what is left.`;
	return { ...read, text: `${read.text}\n${cleared === undefined ? keeping : ended}` };
}

/** What a read asked to start from, and what the page did instead. */
export interface CursorNote {
	/** The cursor as it arrived, for the sentence. */
	asked: string;
	/** The field the caller named it in: `after` walks newer, `before` walks older. */
	field: "after" | "before";
	/** Whether it is a message id at all — `normalizeCursor`'s answer, not a second rule of this one. */
	wellFormed: boolean;
	/** The cursor the page actually started from. */
	cursor: CursorSource;
}

/**
 * Why a page did not start where the caller asked, for the page to print.
 *
 * A model passes back the id it remembers, and what it remembers is often not a cursor at all — most
 * of all its own `send`'s `messageId`, which names the copy the peer holds and reads after nothing
 * here. The page starts somewhere useful anyway, so the sentence does the teaching in one line:
 * which value was refused, what kind of thing it was, and where the page started instead. Two
 * shapes, because the two mistakes have different fixes: a value that is not an id is a caller
 * naming the wrong field, while a well-formed id this inbox does not hold is a position the mail
 * moved out from under. A cursor that did locate the page gets no note at all.
 */
export function cursorNote(note: CursorNote): string | undefined {
	if (note.cursor === note.field) return undefined;
	const asked = `"${sanitizeLine(note.asked)}"`;
	const why = note.wellFormed
		? `${asked} is not a message in this inbox \u2014 a sent message's id names the copy its recipient holds, and cleared mail is gone`
		: `${asked} is not a message id`;
	const start = note.cursor === "resume" ? "continuing from the page I showed you last" : "showing the newest page";
	return `The \`${note.field}\` ${why}; ${start}.`;
}

/**
 * A question sent: who has it, and where the answer will arrive.
 *
 * No card is named, because an ask touches none — the reader's next question is whether it landed, so
 * the line leads with the peer and then says the one thing a send cannot: that the answer comes back
 * as mail, quoting the ask's own id.
 */
export function formatAsk(ask: string, delivered: readonly string[]): string {
	const names = delivered.map((label) => sanitizeLine(label)).join(", ");
	return [
		`Asked ${delivered.length === 0 ? "nobody" : names} — ask ${sanitizeLine(ask)}.`,
		`  The answer arrives as mail; reply with \`replyTo "${sanitizeLine(ask)}"\`, and nothing is waiting on it.`,
	].join("\n");
}

/** Confirmation for a send. * It says `message`, and it says the id is not a read cursor: a caller that keeps the id it just sent
 * is a caller that pages from a copy filed in some peer's inbox, and this line is where that
 * mistake was first made — the model read `Delivered to jack (1796…)` and passed `1796…` back as
 * `after`. The read's own tail names its cursor as `after: "…"`, so the two ids no longer read alike.
 */
export function formatSend(delivered: readonly string[], messageId: string, resolved?: RoleSendResolution): string {
	const id = sanitizeLine(messageId);
	if (resolved !== undefined) {
		const address = sanitizeLine(resolved.address);
		if (resolved.outcome === "unheld") return `Parked in Unheld \u2014 ${address} is vacant \u2014 message ${id}.`;
		const who = sanitizeLine(delivered[0] ?? resolved.recipients[0] ?? resolved.address);
		if (resolved.outcome === "human") {
			return `Delivered to ${who} \u2014 ${address} → human queue (NEEDS YOU) \u2014 message ${id}.`;
		}
		return `Delivered to ${who} \u2014 ${address} → ${who} \u2014 message ${id} (not a read cursor).`;
	}
	if (delivered.length === 0) return "Delivered to 0 sessions.";
	const names = delivered.map((label) => sanitizeLine(label)).join(", ");
	return `Delivered to ${names} \u2014 message ${id} (not a read cursor).`;
}
