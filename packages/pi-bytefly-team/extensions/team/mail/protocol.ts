/**
 * Pure protocol rules for the session bus.
 *
 * No filesystem or process access lives here: labels, targets, claim paths, and
 * validation are testable without a runtime. `store.ts` owns the files.
 */

import { isAbsolute, relative, resolve, sep } from "node:path";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { EMPTY_PATH, outsideRepository, overLimit, tooManyPaths } from "@gavin-hu/pi-bytefly/lib/base/copy.ts";
import { memberOf } from "@gavin-hu/pi-bytefly/lib/base/value.ts";
import { type BusMessage, type MessageKind } from "../session/mail.ts";
import { inboxAsk, shownAsk, MAX_MESSAGE_TEXT, MESSAGE_KINDS, type ShownAsk } from "../inbox/mail.ts";
import type { EscalationReason } from "../board/escalation.ts";
import { normalizeReason } from "../escalation/ledger.ts";
import { TEAM_TOOL } from "../tool/names.ts";
import type { ClaimRecord } from "./types.ts";

/**
 * The address rules live in `lib/` because an address is shared vocabulary: the board records one
 * on a card it claims, and `session-bus` settles the one it is reached by. The two symbols this
 * protocol's modules still read are re-exported here; the rest a module imports where it needs it
 * (card #1059).
 */
export { MAX_LABEL, shortId } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";

import { labelKey } from "@gavin-hu/pi-bytefly/lib/record/session/who.ts";
import type { PeerRow } from "../session/roster.ts";
import { addressable, ambiguousLabel, lookupPeer } from "../roster/who.ts";

export const TOOL_NAME = TEAM_TOOL;
export const COMMAND_NAME = "mails";
/**
 * The caps and the default this protocol settles for itself — the text cap is not one: it is the
 * envelope's own `MAX_MESSAGE_TEXT`, in `extensions/team/session/mail.ts`.
 *
 * `MAX_CLAIM_PATHS` is exported because the tool's schema publishes it: the host refuses a longer list
 * before `execute`, while the request path a command takes still reads it here. `MIN_PATHS` is the
 * same read for the other end: `normalizePaths` refuses an empty list, and the schema states it.
 */
export const MIN_PATHS = 1;
export const MAX_CLAIM_PATHS = 20;
const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 50;

/**
 * The most ids one `discard` may name.
 *
 * `team status` lists six unheld rows per call (`UNACCOUNTED_LINES`) and an inbox page is twenty,
 * so fifty is several of the first and more than two of the second, and still one array the schema
 * bounds before any file is opened.
 */
export const MAX_DISCARD = 50;

/**
 * How long a message lives when nobody says otherwise: a day.
 *
 * The constant is the default and the sweep's fallback, never the policy: the `session-bus` section
 * of `bytefly.json` states the age in minutes, and `open.ts` reads it over `DEFAULT_SESSION_BUS_CONFIG`,
 * whose number this is — so the page, the loader and the sweep cannot come to disagree about what
 * "the default" means.
 */
export const MESSAGE_TTL_MS = 24 * 60 * 60_000;

/**
 * How long mail survives the record that could read it, when nobody says otherwise: an hour.
 *
 * Counted from the death, not from the message's arrival: the record of a stopped session is pruned
 * ten minutes after its process is gone, and mail that landed before that was still its pane's to
 * read on a `/resume`. A `message` or an `event` ends when this lapses; an `ask`, a `handoff` and a
 * file this build cannot parse wait for `MESSAGE_TTL_MS`, because a debt and an unknown are not a
 * note.
 */
export const UNHELD_GRACE_MS = 60 * 60_000;

/**
 * The sweep a pane older than a landing is without: a sweep is maintenance, so a no-op stands in for it.
 *
 * `store.ts` hands this to the deferred load of the temp sweep, the one module whose loss may not cost
 * a caller its mail: every mail action prunes before it fetches, so a pane older than the merge that
 * moved the sweep answers its mail still, and its next `/reload` sweeps what this skipped (#1728).
 */
export const NO_SWEEP = { dropStaleTemps: async (): Promise<void> => undefined };

import type { SessionMode } from "../session/record.ts";

/**
 * The mode a record says its session was started in. `extensions/team/session/layout.ts` owns the word, because
 * the record's shape and the guard that accepts it live together there; re-exported so this
 * extension keeps importing its protocol's vocabulary from its protocol.
 */
export type { SessionMode };
/** The refusal every door says when this session has no record on the bus. */
export const NOT_ON_BUS = "this session is not on the bus — `/team join` puts it on.";

type SessionAction =
	| "join"
	| "leave"
	| "name"
	| "claim"
	| "unclaim"
	| "status"
	| "state"
	| "send"
	| "read"
	| "withdraw"
	| "discard";

/**
 * The mail's kinds, and the field they are written in, are `extensions/team/session/mail.ts`'s — the one
 * reader and writer of a message file. Re-exported so this extension keeps importing its
 * protocol's vocabulary from its protocol.
 */
export type { MessageKind } from "../session/mail.ts";

const ACTIONS: readonly SessionAction[] = [
	"join",
	"leave",
	"name",
	"claim",
	"unclaim",
	"status",
	"state",
	"send",
	"read",
	"withdraw",
	"discard",
];

/** The session mode as the record stores it. */
export function sessionMode(mode: string | undefined): SessionMode {
	return mode === "tui" || mode === "rpc" || mode === "json" || mode === "print" ? mode : "unknown";
}

/** An action, or undefined when the model sent an unknown one. */
export function normalizeAction(raw: unknown): SessionAction | undefined {
	return memberOf(ACTIONS, raw);
}

/**
 * The fields each action reads are `TEAM_VERBS.fields`, in `packages/pi-bytefly-team/extensions/team/tool/verbs.ts`.
 *
 * The parameters are one flat object, so every field is published to every action at once and only
 * that table stops one reaching an action that would drop it. It is the same table the description
 * prints and the `card` half asks as a sibling — one copy, because two were how `join` came to
 * publish a `take` no schema holds. `lib/stray-fields.ts` words the refusal; `stray-field.test.ts`
 * holds the other direction, so a published field cannot go unclaimed.
 */

/** A message kind; `message` is the default, which is this protocol's fact rather than a lookup's. */
export function normalizeKind(raw: unknown): MessageKind {
	return memberOf(MESSAGE_KINDS, raw) ?? "message";
}

/** Trimmed message text, or an error message. */
export function normalizeText(raw: unknown): { text: string } | { error: string } {
	if (typeof raw !== "string" || raw.trim() === "") return { error: "text is required." };
	const text = raw.trim();
	if (text.length > MAX_MESSAGE_TEXT) return { error: overLimit("text", text.length, MAX_MESSAGE_TEXT) };
	return { text };
}

/** The longest a reference may be, and the longest key a sender may name a message with. */
export const MAX_REFERENCE = 64;

/**
 * What a one-word reference may hold, so it is a word a person can retype.
 *
 * Exported because the tool's schema publishes it: the host refuses a bad `key` or `replyTo`
 * before the call runs, while the guards below stay the boundary for the request path a command
 * takes. One pattern with two readers, so the published rule cannot say something else.
 */
export const REFERENCE_PATTERN = /^[A-Za-z0-9._:-]+$/;

/** The pattern above, as a refusal says it. */
const REFERENCE_ALPHABET = 'letters, digits, ".", "_", "-" and ":"';

/** A sender's name for one message, or an error; absent when it gave none. */
export function normalizeKey(raw: unknown): { key?: string } | { error: string } {
	if (typeof raw !== "string" || raw.trim() === "") return {};
	const key = raw.trim();
	if (key.length > MAX_REFERENCE) return { error: overLimit("key", key.length, MAX_REFERENCE) };
	if (!REFERENCE_PATTERN.test(key)) return { error: `key "${sanitizeLine(key)}" may hold ${REFERENCE_ALPHABET}.` };
	return { key };
}

/** An id one message answers, or an error; absent when the sender answered nothing. */
export function normalizeReplyTo(raw: unknown): { value?: string } | { error: string } {
	if (raw === undefined) return {};
	if (typeof raw !== "string" || raw.trim() === "") return { error: "replyTo must be a non-empty string." };
	const value = raw.trim();
	if (value.length > MAX_REFERENCE) return { error: overLimit("replyTo", value.length, MAX_REFERENCE) };
	if (!REFERENCE_PATTERN.test(value)) {
		return { error: `replyTo "${sanitizeLine(value)}" may hold ${REFERENCE_ALPHABET}.` };
	}
	return { value };
}

/**
 * What a message is about, or an error; absent when the sender said nothing.
 *
 * Deliberately not on {@link REFERENCE_PATTERN}: `about` names something another domain built — a
 * card is `#673` on the board, which is the spelling `cardRef` prints and `normalizeCardId` reads
 * back — so the bus carries the sender's own spelling rather than a vocabulary of its own. What
 * one line of it may be is all this settles: sanitized (control characters out, newlines closed
 * up, spaces collapsed) and bounded, because it is stored on a message and drawn on a row.
 */
export function normalizeAbout(raw: unknown): { value?: string } | { error: string } {
	if (raw === undefined) return {};
	const value = typeof raw === "string" ? sanitizeLine(raw) : "";
	if (value === "") return { error: "about must be a non-empty string." };
	if (value.length > MAX_REFERENCE) return { error: overLimit("about", value.length, MAX_REFERENCE) };
	return { value };
}

/** A send's words once they are settled: what the envelope will carry, in the order it says them. */
export interface SendFields {
	text: string;
	kind: MessageKind;
	key?: string;
	replyTo?: string;
	about?: string;
	/** The escalation reason code a send to `person` carries. */
	reason?: EscalationReason;
}

/**
 * Settle a send's own words — its body, kind, and the three references — or say why not.
 *
 * One body, because these five are one envelope and their refusals are one answer: a caller that
 * settled them apart would have to keep the order and the sentences, and `runtime.send` would be
 * the second copy. What the bus cannot check here — who the recipients are, and whether a `replyTo`
 * names an ask in the replier's inbox ({@link unaskedReply}) — stays outside, because only the
 * runtime holds those files.
 */
export function settleSend(input: {
	to: string;
	text: string;
	kind?: unknown;
	key?: unknown;
	replyTo?: unknown;
	about?: unknown;
	reason?: unknown;
}): { fields: SendFields } | { error: string } {
	const text = normalizeText(input.text);
	if ("error" in text) return { error: text.error };
	const keyed = normalizeKey(input.key);
	if ("error" in keyed) return { error: keyed.error };
	const replyTo = normalizeReplyTo(input.replyTo);
	if ("error" in replyTo) return { error: replyTo.error };
	const about = normalizeAbout(input.about);
	if ("error" in about) return { error: about.error };
	const reason = normalizeReason(input.reason);
	if ("error" in reason) return { error: reason.error };
	const kind = normalizeKind(input.kind);
	if (input.to.trim() === "*" && kind !== "event") return { error: 'a broadcast needs kind: "event".' };
	const fields: SendFields = {
		text: text.text,
		kind,
		...(keyed.key === undefined ? {} : { key: keyed.key }),
		...(replyTo.value === undefined ? {} : { replyTo: replyTo.value }),
		...(about.value === undefined ? {} : { about: about.value }),
		...(reason.value === undefined ? {} : { reason: reason.value }),
	};
	const owed = owedBy(fields);
	return owed === undefined ? { fields } : { error: owed };
}

/**
 * What a settled envelope still owes, or the sentence that refuses it.
 *
 * A kind's obligation is a reference the bus can check alone, and the check lives here beside
 * `settleSend` for the reason the five words do: a rule and the sentence a caller reads are one
 * body, so a kind that gains an obligation cannot ship with its refusal written somewhere else.
 */
export function owedBy(fields: SendFields): string | undefined {
	if (fields.replyTo !== undefined && fields.kind !== "message") {
		return `a \`replyTo\` answers a message, and this one is a ${fields.kind}: send the answer as kind "message".`;
	}
	if (fields.kind === "handoff" && fields.about === undefined) {
		return "a handoff names the card it hands over: add `about`.";
	}
	return undefined;
}

/**
 * The other half of the rule: a reply names an ask this session saw, or hears why not.
 *
 * The inbox is asked because a reply is answered by the mail it answers, and the record a `read`
 * keeps because the file may be gone — a person's `x` or the TTL — while the session was still
 * shown the ask. Both lookups live in `extensions/team/session/mail.ts` so that this sentence and the two
 * words cannot disagree about which id was looked for (card #1047).
 */
export function unaskedReply(
	messages: readonly BusMessage[],
	replyTo: string,
	shown: readonly ShownAsk[],
): string | undefined {
	if (inboxAsk(messages, replyTo) !== undefined) return undefined;
	if (shownAsk(shown, replyTo) !== undefined) return undefined;
	return `replyTo "${sanitizeLine(replyTo)}" names no ask this session saw.`;
}

/** The most paths a lapse notice names before it counts the rest. */
const NOTICE_PATHS = 6;

/**
 * The claims a lapse notice is owed for, grouped by owner.
 *
 * Two of the three skips are the bus's reach rather than a preference: a claim another machine wrote
 * is judged by that machine's heartbeat, and mail reaches only the sessions here, so that owner is
 * not told by this bus. The third is this session's own row — a session is its own recipient, and
 * its housekeeping is not news to it.
 */
export function lapsedOwners(
	claims: readonly ClaimRecord[],
	view: { host?: string; self: string },
): Map<string, ClaimRecord[]> {
	const owners = new Map<string, ClaimRecord[]>();
	for (const claim of claims) {
		if (claim.owner === view.self) continue;
		if (claim.host !== undefined && claim.host !== view.host) continue;
		const held = owners.get(claim.owner);
		if (held === undefined) owners.set(claim.owner, [claim]);
		else held.push(claim);
	}
	return owners;
}

/**
 * What one lapsed owner is told: the paths it no longer holds, and the one thing to do about them.
 *
 * The paths are named back because they are the whole of what it lost — a returning session knows
 * its work, not which of its files a peer may now take — and at most six of them, so the notice
 * stays a sentence. Their spelling is the store's, which is already sanitized, and this line is
 * the last place a filename could carry a newline into a message body.
 */
export function lapseNotice(paths: readonly string[]): string {
	const named = paths.slice(0, NOTICE_PATHS).join(", ");
	const rest = paths.length - NOTICE_PATHS;
	const counted = paths.length === 1 ? "1 path is" : `${paths.length} paths are`;
	const again = paths.length === 1 ? "it" : "them";
	const more = rest > 0 ? ` and ${rest} more` : "";
	return sanitizeLine(
		`claim lapse: ${counted} no longer yours — ${named}${more}. Claim ${again} again if the work is still yours.`,
	);
}

/** A shared inbox limit. */
export function normalizeLimit(raw: unknown): number {
	if (typeof raw !== "number" || !Number.isFinite(raw)) return DEFAULT_LIMIT;
	return Math.min(MAX_LIMIT, Math.max(1, Math.floor(raw)));
}

/**
 * The longest a page's cursor may be, and what one may hold: a message id, or the word an inbox files
 * it under — the alphabet a file name allows, so one pattern reads the wire and the disk alike.
 *
 * Exported because the schema publishes the bound for both fields; the pattern stays here, because a
 * malformed cursor is refused with the sentence that says where a real one comes from, and the host's
 * own refusal would only say what it is not.
 */
export const MAX_CURSOR = 80;
const CURSOR_PATTERN = new RegExp(`^[A-Za-z0-9_-]{1,${MAX_CURSOR}}$`);

/**
 * A page's cursor — the id an `after` or a `before` names — or nothing when the value cannot be one.
 *
 * A cursor that cannot be a message id answers `undefined` like an absent one, and the caller refuses
 * it instead of dropping it in silence: a cursor read as absent would show the newest page again,
 * which is the page the caller already has, so the tail's own advice would spend another call
 * learning nothing.
 */
export function normalizeCursor(raw: unknown): string | undefined {
	if (typeof raw !== "string") return undefined;
	const value = raw.trim();
	return CURSOR_PATTERN.test(value) ? value : undefined;
}

/** What one read asks to start from: the field, its id, or nothing for the newest page. */
export interface ReadCursor {
	field: "after" | "before";
	id: string;
}

/**
 * The cursor one read names, or the sentence that refuses a bad one.
 *
 * One cursor per call because a page has one direction: `after` walks newer, `before` walks older, and
 * a call naming both is asking for two pages at once. A value that cannot be a message id is refused
 * here rather than guessed at: a pure read never falls back to another page or mutates a cursor nobody
 * named correctly.
 */
export function settleReadCursor(input: {
	after: unknown;
	before: unknown;
}): { cursor?: ReadCursor } | { error: string } {
	if (input.after !== undefined && normalizeCursor(input.after) === undefined) {
		return { error: `\`after\` must be a message id, got ${JSON.stringify(input.after)}.` };
	}
	if (input.before !== undefined && normalizeCursor(input.before) === undefined) {
		return { error: `\`before\` must be a message id, got ${JSON.stringify(input.before)}.` };
	}
	const after = normalizeCursor(input.after);
	const before = normalizeCursor(input.before);
	if (after !== undefined && before !== undefined) {
		return { error: "a page walks one way: name `after` or `before`, not both." };
	}
	if (after !== undefined) return { cursor: { field: "after", id: after } };
	if (before !== undefined) return { cursor: { field: "before", id: before } };
	return {};
}

/**
 * Repository-relative, posix-normalized paths, or an error.
 *
 * An entry is resolved against the session's own directory first — `src/a.ts` from `repo/frontend` is
 * `frontend/src/a.ts` — and against the repository when that lands outside it. A session's record can
 * name one checkout while the round's root names another: a worktree session holds the checkout it
 * started in as `cwd` and the worktree as `repoRoot`, so every relative entry it claims would read as
 * a climb out of the root. A claim is repository-relative data either way, so the entry is spelled
 * against the root then, and what is left here is the spelling and whether it climbs as written —
 * whether it resolves inside is `resolve.ts`'s question, asked of the real path (#1656).
 *
 * A path that resolves to the repository root is handed on in the caller's own spelling rather than
 * refused here: what it resolves to is the whole repository, and that refusal, with the sentence it is
 * worded in, belongs to `resolve.ts` — one rule, one wording, and one module that owns both.
 */
export function normalizePaths(repoRoot: string, cwd: string, raw: unknown): { paths: string[] } | { error: string } {
	if (!Array.isArray(raw) || raw.length < MIN_PATHS) return { error: "paths must contain at least one path." };
	if (raw.length > MAX_CLAIM_PATHS) return { error: tooManyPaths(MAX_CLAIM_PATHS) };
	const paths: string[] = [];
	for (const entry of raw) {
		if (typeof entry !== "string" || entry.trim() === "") return { error: EMPTY_PATH };
		const given = entry.trim();
		const fromCwd = relative(repoRoot, resolve(cwd, given));
		const rel = escapes(fromCwd) ? relative(repoRoot, resolve(repoRoot, given)) : fromCwd;
		if (rel === "") {
			if (!paths.includes(given)) paths.push(given);
			continue;
		}
		if (escapes(rel)) return { error: outsideRepository(entry) };
		const normalized = rel.split(sep).join("/");
		if (!paths.includes(normalized)) paths.push(normalized);
	}
	return { paths };
}

/** Whether a path is outside the root it was taken relative to, either way it can be written. */
function escapes(rel: string): boolean {
	return rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel);
}

/**
 * Resolve `to` to active sessions; `*` is broadcast and excludes the sender.
 *
 * Which record a name reaches is `extensions/team/session/roster.ts`'s rule; this function only words its
 * answers, and refuses a stopped record rather than confirming mail nobody will read.
 */
export function resolveRecipients(
	rows: readonly PeerRow[],
	to: string,
	from: string,
): { recipients: PeerRow[] } | { error: string } {
	const target = to.trim();
	if (target === "") return { error: "to is required." };
	if (target === "*") {
		const recipients = addressable(rows, from).filter((row) => row.id !== from);
		return recipients.length === 0 ? { error: "there are no other active sessions." } : { recipients };
	}
	const found = lookupPeer(rows, { id: target, label: target }, from);
	if (found.ambiguous !== undefined) {
		// Two records may hold one name now (#925), so the refusal names both ids rather than guessing: a
		// label is a word, and the only thing that tells one of them from the other is what it addresses.
		return { error: ambiguousLabel(target, found.ambiguous) };
	}
	// A name no live record holds and a name only a stopped record holds are different facts: one is a
	// typo to retype, the other a name to drop. Only a **label** reaches this branch — `lookupPeer`'s
	// last step answers a stopped record by its id, so an id spelling arrives with a peer below — and
	// `lookupPeer` answers nothing for a label, because a label is a role a later session may take. So
	// the label's stopped holder is read here, where nothing but the sentence depends on it.
	const stopped = (peer: PeerRow | undefined): boolean => peer !== undefined && peer.state === "gone";
	if (found.peer === undefined) {
		const key = labelKey(target);
		const gone = rows.some((row) => row.state === "gone" && labelKey(row.label) === key);
		return {
			// A name is not an address any more (card #1059): the bus addresses what a session *is*, so
			// a miss is either a stale address or a teammate's name typed here, and the second one has
			// a door of its own worth naming.
			error: gone
				? `no active session "${target}" — its process is gone.`
				: `no active session "${target}"; a teammate's name is not an address — \`team send\` reaches it.`,
		};
	}
	// The sender is its own recipient whatever its record says, which is what a note to itself is.
	if (stopped(found.peer) && found.peer.id !== from) {
		return { error: `no active session "${target}" — its process is gone.` };
	}
	return { recipients: [found.peer] };
}
