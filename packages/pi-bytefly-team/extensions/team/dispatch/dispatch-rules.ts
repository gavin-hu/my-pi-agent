/**
 * The debt dispatch rules: what the round owes, who may take it, and where it went.
 *
 * Pure: cards, the mail ledger and the roster are handed in, and the clock is the caller's. The
 * runner (`dispatch.ts`) owns the lock, the files and the messages, so this module can be read and
 * tested without a bus or a filesystem.
 */

import { cardRef, type Card, holds } from "../board/card.ts";
import { liveRequest } from "../board/sign.ts";
import { type MailLedger, type WaitingMail, answered } from "../session/ledger.ts";
import { type RosterSession, rosterStateOf } from "../session/roster.ts";
import type { SessionPresence } from "../roster/who.ts";
import { byCodepoint, ROLE_INBOX_PREFIX } from "../role/role-address.ts";

/** The three debts dispatch serves. */
export type DebtKind = "ready" | "review" | "ask";

/** How a debt reached its target: a sent wake, an existing inbox, a re-filed ask, or the person queue. */
export type DispatchChannel = "wake" | "inbox" | "ask" | "person";

/** How long a live, idle target may leave a wake unresolved before dispatch tries another. */
export const DISPATCH_RETRY_MS = 10 * 60_000;

/** One active debt, named by a stable key until it is resolved. */
export interface Debt {
	/** `ready:<cardId>`, `review:<cardId>:<requestAt>`, or `ask:<messageId>`. */
	key: string;
	kind: DebtKind;
	/** What a surface prints: `#12` for a card, the ask's message id for an ask. */
	ref: string;
	/** The card's title, when the debt is a card's. */
	title?: string;
	/** The card id, when the debt is a card's. */
	cardId?: string;
	/** The card's holder, which a review wake must exclude. */
	holderId?: string;
	holderLabel?: string;
	/** The ask's message id, sender and text. */
	askId?: string;
	askFrom?: string;
	askFromLabel?: string;
	askText?: string;
	/** A parked role ask's word (`reviewer` or `lead`). */
	askRole?: string;
	/** A direct ask's recipients, in the order the inboxes were read. */
	askRecipients?: readonly AskRecipient[];
}

/** One recipient copy of a direct ask. */
export interface AskRecipient {
	id: string;
	label: string;
	/** Whether a session record holds the inbox; absent is the same as `false` for a parked role. */
	held?: boolean;
}

/** What one entry in the ledger records: the target chosen, or the person message that carries it. */
export interface DispatchEntry {
	key: string;
	kind: DebtKind;
	ref: string;
	at: number;
	channel: DispatchChannel;
	target?: string;
	/** Targets already tried for this debt, oldest first; absent on entries written before retry. */
	tried?: readonly string[];
	humanId?: string;
	humanAt?: number;
}

/** The dispatch ledger as one file at `<team>/dispatch.json`. */
export interface DispatchFile {
	v: 1;
	entries: Record<string, DispatchEntry>;
}

/** What a surface prints for one active dispatch entry. */
export interface DispatchFact {
	key: string;
	kind: DebtKind;
	ref: string;
	channel: DispatchChannel;
	at: number;
	target?: string;
}

/** The facts `debtsOf` derives the three debts from. */
export interface DebtInput {
	ready: readonly Card[];
	unreviewed: readonly Card[];
	asks: readonly WaitingMail[];
	replies: ReadonlySet<string>;
}

const DISPATCH_KINDS: readonly DebtKind[] = ["ready", "review", "ask"];
const DISPATCH_CHANNELS: readonly DispatchChannel[] = ["wake", "inbox", "ask", "person"];
const KIND_SET: ReadonlySet<string> = new Set(DISPATCH_KINDS);
const CHANNEL_SET: ReadonlySet<string> = new Set(DISPATCH_CHANNELS);

/** An empty ledger. */
export function emptyDispatch(): DispatchFile {
	return { v: 1, entries: {} };
}

/** Whether a value is one debt kind this build reads. */
function isDispatchDebtKind(value: unknown): value is DebtKind {
	return typeof value === "string" && KIND_SET.has(value);
}

/** Whether a value is one dispatch channel this build reads. */
function isDispatchChannel(value: unknown): value is DispatchChannel {
	return typeof value === "string" && CHANNEL_SET.has(value);
}

/** One ledger entry narrowed from untrusted JSON, or nothing when it is malformed. */
function asEntry(value: unknown, key: string): DispatchEntry | undefined {
	if (typeof value !== "object" || value === null) return undefined;
	const record = value as Record<string, unknown>;
	if (!isDispatchDebtKind(record.kind) || !isDispatchChannel(record.channel)) return undefined;
	if (typeof record.ref !== "string" || record.ref === "") return undefined;
	if (typeof record.at !== "number" || !Number.isFinite(record.at)) return undefined;
	if (record.key !== undefined && record.key !== key) return undefined;
	if (record.target !== undefined && (typeof record.target !== "string" || record.target === "")) return undefined;
	if (record.humanId !== undefined && (typeof record.humanId !== "string" || record.humanId === "")) return undefined;
	if (record.humanAt !== undefined && (typeof record.humanAt !== "number" || !Number.isFinite(record.humanAt)))
		return undefined;
	if (
		record.tried !== undefined &&
		(!Array.isArray(record.tried) ||
			record.tried.length > 50 ||
			record.tried.some((id) => typeof id !== "string" || id === ""))
	)
		return undefined;
	return {
		key,
		kind: record.kind,
		ref: record.ref,
		at: record.at,
		channel: record.channel,
		...(record.target === undefined ? {} : { target: record.target }),
		...(record.tried === undefined ? {} : { tried: [...(record.tried as string[])] }),
		...(record.humanId === undefined ? {} : { humanId: record.humanId }),
		...(record.humanAt === undefined ? {} : { humanAt: record.humanAt }),
	};
}

/** What a dispatch document parsed to: the entries this build reads, and why it cannot rewrite the rest. */
export interface ParsedDispatchDocument {
	file: DispatchFile;
	/** A sentence when the document or any entry is not a shape this build can safely write back. */
	refused?: string;
}

/**
 * Parse a dispatch document tolerantly for reading, and strictly for rewriting.
 *
 * `file` holds every entry this build validates so a reader can still draw what it understands;
 * `refused` is set whenever the top-level shape or an entry is unusable, because rewriting then
 * would drop a newer build's record or debris this build only failed to parse.
 */
export function parseDispatchDocument(raw: unknown): ParsedDispatchDocument {
	if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
		return { file: emptyDispatch(), refused: "the document is not a JSON object" };
	}
	const record = raw as Record<string, unknown>;
	if (record.v !== 1) return { file: emptyDispatch(), refused: "the ledger's version is not one this build reads" };
	const rawEntries = record.entries;
	if (typeof rawEntries !== "object" || rawEntries === null || Array.isArray(rawEntries)) {
		return { file: emptyDispatch(), refused: "the ledger's entries are not an object" };
	}
	const entries: Record<string, DispatchEntry> = {};
	let refused: string | undefined;
	for (const [key, value] of Object.entries(rawEntries as Record<string, unknown>)) {
		const entry = asEntry(value, key);
		if (entry === undefined) {
			refused ??= `the entry "${key}" is not a shape this build reads`;
			continue;
		}
		entries[key] = entry;
	}
	return refused === undefined ? { file: { v: 1, entries } } : { file: { v: 1, entries }, refused };
}

/** Parse a dispatch file for display; an unreadable shape reads as the entries it could keep. */
export function parseDispatchFile(raw: unknown): DispatchFile {
	return parseDispatchDocument(raw).file;
}

/** The card id an `about` reference names, when it carries one. */
function aboutCardId(about: string | undefined): string | undefined {
	if (about === undefined) return undefined;
	const match = /#?(\d+)/.exec(about);
	return match?.[1];
}

/** A parked role ask's word, or nothing when the message names no role inbox. */
function parkedRoleOf(message: WaitingMail): string | undefined {
	const roles = message.to
		.map((recipient) => recipient.id)
		.filter((id) => id.startsWith(ROLE_INBOX_PREFIX))
		.map((id) => id.slice(ROLE_INBOX_PREFIX.length));
	const word = roles[0] ?? message.toRole;
	return word === undefined || word === "person" ? undefined : word;
}

/**
 * The active debts, in one fixed order: ready cards, review cards, asks.
 *
 * Ready is the round's own pool split, not a second reading of a card; review is an executed card's
 * live request; an ask is a `kind: "ask"` message no reply names. `role:person` asks are already the
 * human queue and are left out.
 */
export function debtsOf(input: DebtInput): Debt[] {
	const ready = input.ready.map(
		(card): Debt => ({
			key: `ready:${card.id}`,
			kind: "ready",
			ref: cardRef(card.id),
			title: card.title,
			cardId: card.id,
		}),
	);
	const review = input.unreviewed.map((card): Debt => {
		const request = liveRequest(card);
		return {
			key: `review:${card.id}:${request?.at ?? 0}`,
			kind: "review",
			ref: cardRef(card.id),
			title: card.title,
			cardId: card.id,
			...(card.owner?.id === undefined ? {} : { holderId: card.owner.id }),
			...(card.owner === undefined ? {} : { holderLabel: card.owner.label }),
		};
	});
	const asks: Debt[] = [];
	for (const message of input.asks) {
		if (message.kind !== "ask") continue;
		if (answered(message, input.replies)) continue;
		const role = parkedRoleOf(message);
		if (message.toRole === "person" || message.to.every((recipient) => recipient.id === "person")) continue;
		const about = aboutCardId(message.about);
		asks.push({
			key: `ask:${message.id}`,
			kind: "ask",
			ref: message.id,
			askId: message.id,
			askFrom: message.from,
			askFromLabel: message.fromLabel,
			askText: message.text,
			...(role === undefined ? {} : { askRole: role }),
			...(role === undefined
				? {
						askRecipients: message.to.map((recipient) => ({
							id: recipient.id,
							label: recipient.label,
							...(recipient.held === undefined ? {} : { held: recipient.held }),
						})),
					}
				: {}),
			...(about === undefined ? {} : { cardId: about }),
		});
	}
	return [...ready, ...review, ...asks];
}

/** The facts eligibility reads: the roster, the open cards, the seat and the acting session. */
export interface CandidateFacts {
	rows: readonly RosterSession[];
	cards: readonly Card[];
	now: number;
	seatHolder?: string;
	/** The session running the pass; busy unless the pass is its own idle edge. */
	actingId?: string;
	/** True on a write/send trigger, false on `session_start`/`agent_settled`. */
	actingBusy: boolean;
	/** `team.wip.perOwner`: the open cards one session may hold before a ready card skips it. */
	perOwner?: number;
}

/** One chosen target: the session and how the debt reaches it. */
export interface TargetChoice {
	id: string;
	channel: DispatchChannel;
}

/** The wait a session is in: live, idle, and armed to wake. */
function idleWake(row: RosterSession, facts: CandidateFacts): boolean {
	if (row.id === "" || row.watching?.armed !== true || row.watching.wake !== true) return false;
	if (rosterStateOf(row, facts.now) !== "live") return false;
	if (row.id === facts.actingId) return !facts.actingBusy;
	return row.turnAt === undefined;
}

/** The ordered eligible idle sessions for a fact set, deterministic by start and then id. */
export function candidatesOf(
	rows: readonly RosterSession[],
	facts: CandidateFacts,
	keep: (row: RosterSession) => boolean,
): RosterSession[] {
	return rows
		.filter((row) => idleWake(row, facts) && keep(row))
		.sort((a, b) => (a.startedAt ?? a.lastSeen) - (b.startedAt ?? b.lastSeen) || byCodepoint(a.id, b.id));
}

/** The open cards one session holds for `team.wip.perOwner`, in the lanes `ownerRefusal` counts. */
function openCardsOf(row: RosterSession, facts: CandidateFacts): number {
	return facts.cards.filter((card) => card.lane !== "done" && holds(card, { id: row.id, label: row.label })).length;
}

/** Whether this session still has room for a ready card under `team.wip.perOwner`. */
function hasCapacity(row: RosterSession, facts: CandidateFacts): boolean {
	const limit = Math.max(1, Math.floor(facts.perOwner ?? 1));
	return openCardsOf(row, facts) < limit;
}

/** A target the caller should not try again for this debt. */
function allowed(id: string, exclude?: ReadonlySet<string>): boolean {
	return exclude === undefined || !exclude.has(id);
}

/** Choose the one deterministic target for a debt, or nothing when no session can take it. */
export function chooseTarget(
	debt: Debt,
	facts: CandidateFacts,
	exclude?: ReadonlySet<string>,
): TargetChoice | undefined {
	if (debt.kind === "ready") {
		const picked = candidatesOf(
			facts.rows,
			facts,
			(row) => allowed(row.id, exclude) && row.id !== facts.seatHolder && hasCapacity(row, facts),
		)[0];
		return picked === undefined ? undefined : { id: picked.id, channel: "wake" };
	}
	if (debt.kind === "review") {
		const card = debt.cardId === undefined ? undefined : facts.cards.find((one) => one.id === debt.cardId);
		const picked = candidatesOf(facts.rows, facts, (row) => {
			if (!allowed(row.id, exclude)) return false;
			if (card !== undefined) return !holds(card, { id: row.id, label: row.label });
			if (debt.holderId !== undefined && row.id === debt.holderId) return false;
			return debt.holderLabel === undefined || row.label !== debt.holderLabel;
		})[0];
		return picked === undefined ? undefined : { id: picked.id, channel: "wake" };
	}
	if (debt.askRole === "lead") {
		const holder = facts.seatHolder;
		if (holder === undefined || !allowed(holder, exclude)) return undefined;
		const picked = candidatesOf(facts.rows, facts, (row) => row.id === holder)[0];
		return picked === undefined ? undefined : { id: picked.id, channel: "ask" };
	}
	if (debt.askRole === "reviewer") {
		const card = debt.cardId === undefined ? undefined : facts.cards.find((one) => one.id === debt.cardId);
		const picked = candidatesOf(
			facts.rows,
			facts,
			(row) =>
				allowed(row.id, exclude) &&
				row.id !== debt.askFrom &&
				(card === undefined || !holds(card, { id: row.id, label: row.label })),
		)[0];
		return picked === undefined ? undefined : { id: picked.id, channel: "ask" };
	}
	const recipients = debt.askRecipients ?? [];
	for (const row of sortRows(facts.rows)) {
		if (!allowed(row.id, exclude)) continue;
		if (debt.askFrom !== undefined && row.id === debt.askFrom) continue;
		if (!recipients.some((recipient) => recipient.id === row.id && recipient.held !== false)) continue;
		if (rosterStateOf(row, facts.now) === "gone") continue;
		return { id: row.id, channel: "inbox" };
	}
	return undefined;
}

/** Whether a wake target is still a live session that can take this debt. */
function wakeTargetUsable(row: RosterSession | undefined, debt: Debt, facts: CandidateFacts): boolean {
	if (row === undefined || row.id === "") return false;
	if (row.watching?.armed !== true || row.watching.wake !== true) return false;
	if (rosterStateOf(row, facts.now) !== "live") return false;
	if (debt.kind === "ready") {
		if (row.id === facts.seatHolder) return false;
		if (!hasCapacity(row, facts)) return false;
	}
	if (debt.kind === "review") {
		const card = debt.cardId === undefined ? undefined : facts.cards.find((one) => one.id === debt.cardId);
		if (card !== undefined && holds(card, { id: row.id, label: row.label })) return false;
		if (debt.holderId !== undefined && row.id === debt.holderId) return false;
	}
	return true;
}

/** Whether an inbox re-file target is still a session the message can wait for. */
function askTargetUsable(entry: DispatchEntry, debt: Debt, facts: CandidateFacts): boolean {
	const row = facts.rows.find((one) => one.id === entry.target);
	if (row === undefined) return false;
	if (rosterStateOf(row, facts.now) === "gone") return false;
	if (entry.channel === "inbox") {
		const recipients = debt.askRecipients ?? [];
		if (!recipients.some((recipient) => recipient.id === row.id && recipient.held !== false)) return false;
	}
	return true;
}

/** What a pass should do with an existing ledger entry: keep it, retarget a lost target, or retry an idle one. */
export type EntryVerdict = "keep" | "retarget" | "retry";

/** Judge one existing entry against the current roster, board and clock. */
export function entryVerdict(entry: DispatchEntry, debt: Debt, facts: CandidateFacts): EntryVerdict {
	if (entry.channel === "person") return "keep";
	if (entry.channel === "wake") {
		const row = facts.rows.find((one) => one.id === entry.target);
		if (!wakeTargetUsable(row, debt, facts)) return "retarget";
		if (facts.now - entry.at >= DISPATCH_RETRY_MS && row?.turnAt === undefined) return "retry";
		return "keep";
	}
	return askTargetUsable(entry, debt, facts) ? "keep" : "retarget";
}

/** Roster rows in deterministic order, for a direct ask's recipient pick. */
function sortRows(rows: readonly RosterSession[]): RosterSession[] {
	return [...rows].sort((a, b) => (a.startedAt ?? a.lastSeen) - (b.startedAt ?? b.lastSeen) || byCodepoint(a.id, b.id));
}

/** Split the ledger into still-active entries and the entries whose debt resolved. */
export function pruneResolved(
	entries: Readonly<Record<string, DispatchEntry>>,
	activeKeys: ReadonlySet<string>,
): { kept: DispatchEntry[]; dropped: DispatchEntry[] } {
	const kept: DispatchEntry[] = [];
	const dropped: DispatchEntry[] = [];
	for (const entry of Object.values(entries)) {
		if (activeKeys.has(entry.key)) kept.push(entry);
		else dropped.push(entry);
	}
	kept.sort((a, b) => a.at - b.at || byCodepoint(a.key, b.key));
	dropped.sort((a, b) => a.at - b.at || byCodepoint(a.key, b.key));
	return { kept, dropped };
}

/** The one event message a ready or review debt sends to its chosen session. */
export function wakeText(debt: Debt): string | undefined {
	if (debt.kind === "ready" && debt.cardId !== undefined) {
		return `dispatch: ${debt.ref} "${debt.title ?? debt.ref}" is ready in the pool — \`card take ${debt.cardId}\`.`;
	}
	if (debt.kind === "review" && debt.cardId !== undefined) {
		return `dispatch: ${debt.ref} "${debt.title ?? debt.ref}" awaits review — \`card show ${debt.cardId}\`, then \`card verify ${debt.cardId}\` and \`card review ${debt.cardId}\`.`;
	}
	return undefined;
}

/** The one human-queue message a debt owes when no session can take it. */
export function escalationText(debt: Debt): string {
	if (debt.kind === "ready" && debt.cardId !== undefined) {
		return `dispatch: ${debt.ref} "${debt.title ?? debt.ref}" is ready and no idle session can take it — \`card take ${debt.cardId}\`.`;
	}
	if (debt.kind === "review" && debt.cardId !== undefined) {
		return `dispatch: ${debt.ref} "${debt.title ?? debt.ref}" awaits review and no idle reviewer can take it — \`card verify ${debt.cardId}\`, then \`card review ${debt.cardId}\` (or \`/board sign ${debt.cardId}\`).`;
	}
	const from = debt.askFromLabel ?? debt.askFrom ?? "a peer";
	return `dispatch: ask ${debt.ref} from ${from} is unanswered and no session can take it — \`team read\`.`;
}

/** What a message owes the person reading it — or `read`, the absence of a debt; `nobody` is mail everyone has left. */
export type MailDebt = "answer" | "start" | "nobody" | "read";

/**
 * What one message owes the person reading the pane, or `read` when nothing is owed.
 *
 * `nobody` leads: mail every reader has left is no longer anyone's to answer, so the row is a
 * clearing job before it is a debt of content. Then the two kinds that assign work — an `ask` no
 * reply names, and a `handoff` whose card has not moved since it landed. Everything else was
 * delivered and read: it is news, and news is the Agents card's `N mail`, not a row here.
 *
 * A reply names an ask by the ask's own id or by the `key` its asker minted, so both are asked. A
 * handoff whose card the board no longer holds was archived, which is a card that finished.
 */
export function owedOf(
	message: Pick<WaitingMail, "id" | "kind" | "about" | "at" | "key">,
	to: readonly { state?: SessionPresence }[],
	since: ReadonlyMap<string, number | undefined>,
	replies: ReadonlySet<string> | undefined,
): MailDebt {
	// `nobody` needs a known answer for every recipient: a machine with no roster has recorded nobody,
	// which is a question rather than an absence, so its rows are judged by what they are instead.
	const answeredFor = to.every((recipient) => recipient.state !== undefined);
	const nobody =
		to.length > 0 && answeredFor && to.every((recipient) => recipient.state === "gone" || recipient.state === "absent");
	if (nobody) return "nobody";
	if (message.kind === "ask") return answered(message, replies) ? "read" : "answer";
	if (message.kind === "handoff") {
		const moved = message.about === undefined ? undefined : since.get(message.about);
		return moved !== undefined && moved > message.at ? "read" : "start";
	}
	return "read";
}

/**
 * The asks one session sent to one peer that nothing on the bus answers.
 *
 * The mirror of `overdue`: that one counts what an inbox owes its reader, this one what a sender
 * is still owed, and both are one question asked from the two ends of the same file — has a
 * `replyTo` named it. Scoped to a recipient because an ask is one recipient's debt, and a row is one
 * peer; a total would be a number nobody can act on.
 */
export function owedAsks(ledger: MailLedger, from: string, to: string): number {
	return ledger.messages.filter(
		(message) =>
			message.from === from &&
			message.kind === "ask" &&
			message.to.some((recipient) => recipient.id === to) &&
			!answered(message, ledger.replies),
	).length;
}

/** The ledger entries as the one projection `team state` and the board view read. */
export function dispatchFacts(entries: readonly DispatchEntry[], namer: (id: string) => string): DispatchFact[] {
	return [...entries]
		.sort((a, b) => a.at - b.at || byCodepoint(a.key, b.key))
		.map((entry) => ({
			key: entry.key,
			kind: entry.kind,
			ref: entry.ref,
			channel: entry.channel,
			at: entry.at,
			...(entry.channel === "person" || entry.target === undefined ? {} : { target: namer(entry.target) }),
		}));
}
