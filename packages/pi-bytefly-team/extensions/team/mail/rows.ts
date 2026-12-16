/**
 * How the bus draws a row: a session, a held path, or a message, as a line for the `/mails`
 * board and the `session` tool block's expanded result.
 *
 * The words it draws are not its own — a message's sender and kind, its paths and its age come from
 * `format.ts`, which is where every surface's copy of them comes from. What is here is the drawing:
 * the glyph, the role, the width the row is clipped to, and the meta a row trails.
 *
 * Every field came from another session's record, message, or claim, so it is
 * sanitized here, at the boundary that reaches the terminal, and every row is
 * clipped to the width it is given by `listRow`/`statusRow`.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { clipText, formatAge, plural, sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import type { RosterState } from "@gavin-hu/pi-bytefly/lib/record/session/roster.ts";
import { peerMark } from "../roster/who.ts";
import { clip, usableWidth } from "@gavin-hu/pi-bytefly/lib/surface/tui/fit.ts";
import { GLYPH_GAP, GLYPHS, SEPARATORS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { listRow, statusRow } from "@gavin-hu/pi-bytefly/lib/surface/tui/rows.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import type { TailRowLine } from "@gavin-hu/pi-bytefly/lib/surface/tui/tool.ts";
import { ageText, messageMeta, type PresenceWord, presenceWord, UNACCOUNTED_PREVIEW } from "./format.ts";
import { shortId } from "./protocol.ts";
import type { BusMessage, ClaimRecord, SessionRecord, SessionStatus, UnaccountedMessage } from "./types.ts";

/** Columns between a row's body and the trailing cell beside it. */
const TRAILING_GAP = 2;

/** One session on the board, with the claims it holds. */
export interface SessionRow {
	session: SessionRecord & { unread: number; state: RosterState; owed?: number };
	/** Whether this row is the session reading the board. */
	self: boolean;
	claims: ClaimRecord[];
}

/** A row of the transcript's expanded result: one entity per action. */
export type BusRow =
	| { kind: "session"; row: SessionRow }
	| { kind: "claim"; claim: Pick<ClaimRecord, "path" | "ownerLabel"> }
	| { kind: "message"; message: BusMessage }
	| { kind: "orphan"; mail: UnaccountedMessage }
	| { kind: "result"; label: string; tone: "ok" | "warn" };

/** Label order by code unit, so a live re-sort is deterministic. */
function byLabel(a: { label: string }, b: { label: string }): number {
	return a.label < b.label ? -1 : a.label > b.label ? 1 : 0;
}

/**
 * The board's rows: this session first, then peers by label, each with its own
 * claims. A status without sessions (a failed read) is an empty board.
 */
export function sessionRows(status: SessionStatus | undefined): SessionRow[] {
	if (!status) return [];
	const rows = status.sessions.map((session) => ({
		session,
		self: session.id === status.me.id,
		claims: status.claims
			.filter((claim) => claim.owner === session.id)
			.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
	}));
	return rows.sort((a, b) => (a.self === b.self ? byLabel(a.session, b.session) : a.self ? -1 : 1));
}

/** One fact a record says, in the two shapes the board prints it: a pane's label and value, and one
 * term of the block's single line. */
export interface RecordFact {
	label: string;
	value: string;
}

/**
 * The word a record earns on every surface: `gone`, `not listening`, `working`, or nothing.
 *
 * It is `presenceWord`'s, not a second spelling of it: the text listing draws the same function
 * (`format.ts`'s `formatStatus`), so one record cannot read `working` here and something else there.
 */
export function markOf(session: SessionRow["session"]): PresenceWord | undefined {
	return presenceWord({
		state: session.state,
		listening: session.watching?.armed,
		...(session.turnAt === undefined ? {} : { turnAt: session.turnAt }),
	});
}

/** The roster's word for a peer that is on the bus and not reading its mail. */
const OFF_THE_QUEUE = peerMark({ state: "live", listening: false }) ?? "not listening";

/** One listen mode: off, on, and the wake a join can ask for. */
export type WatchSetting = "off" | "on" | "wake";

/** The word a mode prints — the chip, the key hint, and the line `w` answers with. */
export function modeWords(mode: WatchSetting): string {
	if (mode === "off") return OFF_THE_QUEUE;
	return mode === "wake" ? "watch wake" : "watch on";
}

/**
 * What the next `w` sets: `on` when this session is not reading its mail, `off` when it is.
 *
 * Two states, not the three the chip can print. `wake` is what a `/team join` asks for, so a key
 * pressed to go quiet cannot walk into the loudest mode on the next press — and the chip still says
 * `watch wake` for a session that joined for it, which is where that choice belongs.
 */
export function nextWatchMode(watching: SessionRecord["watching"]): "on" | "off" {
	return watching === undefined || !watching.armed ? "on" : "off";
}

/** The watch's own word, for the facts a record prints: the chip says the same three. */
export function watchWords(watching: SessionRecord["watching"]): string {
	if (watching === undefined) return "not recorded";
	return modeWords(watching.armed ? (watching.wake ? "wake" : "on") : "off");
}

/**
 * What a record says, as the facts the pane and the focus block both print.
 *
 * One owner for one fact: the block joins these into its line and the pane renders them as
 * key/value rows, so the two cannot describe the same record differently. `up` is how long the
 * session has run and `last` when it was last heard from — the two clocks a peer is judged on —
 * and `mail` is that session's own unread beside the claims it holds.
 */
export function sessionFacts(row: SessionRow, now: number): RecordFact[] {
	const session = row.session;
	const word = markOf(session);
	const state = session.state === "gone" ? "gone · process gone" : (word ?? session.state);
	return [
		// Ordered by what a reader acts on, because the block's line is one clipped line on a narrow
		// board: the count that needs a reader comes before the identity the pane shows in full.
		{ label: "state", value: state },
		{ label: "watch", value: watchWords(session.watching) },
		{ label: "mail", value: `${session.unread} unread · ${plural(row.claims.length, "claim")}` },
		{ label: "up", value: formatAge(now, session.startedAt) },
		{ label: "last", value: ageText(now, session.lastSeen) },
		{ label: "mode", value: `${sanitizeLine(session.mode)} · ${shortId(session.id)}` },
	];
}

/**
 * One session row: the label, a `you` tag on this session, and what the next call acts on — the
 * word first when the record earns one, then the unread count, the claims, and what it owes.
 *
 * The mark and the counts share one role, chosen by the mark: a row's trailing cell is painted in
 * one colour by `listRow`, and a per-part role would be a change to the shared kit.
 */
export function sessionRowLine(
	row: SessionRow,
	theme: Theme,
	width: number,
	options: { selected?: boolean; marker?: boolean } = {},
): string {
	const label = `${sanitizeLine(row.session.label)}${row.self ? " · you" : ""}`;
	const mark = markOf(row.session);
	// What the row has to say, and nothing it would say with a zero: silence is the common case for a
	// healthy peer, and `0 unread` on every row is a column of noise beside the one number that matters.
	// The claims are rows under this one, so the row does not count them either.
	const counts = [
		...(row.session.unread > 0 ? [`${row.session.unread} unread`] : []),
		// What that peer owes this session, after the mail this session owes it: the two directions of
		// one debt, side by side in the cell that already counts them.
		...(row.session.owed !== undefined && row.session.owed > 0 ? [plural(row.session.owed, "ask")] : []),
	];
	const trailing = [...(mark === undefined ? [] : [mark]), ...counts].join(SEPARATORS.item);
	return listRow(theme, width, {
		selected: options.selected === true,
		marker: options.marker !== false,
		label,
		labelRole: options.selected === true ? "accent" : "label",
		trailing,
		trailingRole: mark === "gone" ? "bad" : mark === "not listening" ? "warn" : "meta",
	});
}

/** One held path: the claim glyph, the path, and — unless the owner is the row above — the holder. */
export function claimRowLine(
	claim: Pick<ClaimRecord, "path" | "ownerLabel">,
	theme: Theme,
	width: number,
	options: { selected?: boolean; marker?: boolean; self?: boolean; owner?: boolean } = {},
): string {
	const holder = `${sanitizeLine(claim.ownerLabel)}${options.self === true ? " · you" : ""}`;
	return statusRow(theme, width, {
		selected: options.selected === true,
		marker: options.marker !== false,
		glyph: GLYPHS.target,
		glyphRole: "info",
		label: sanitizeLine(claim.path),
		labelRole: options.selected === true ? "accent" : "label",
		// The board nests a claim under the session that holds it, so the holder there is the row above
		// and saying it again is the kind of repetition a list pays for twice.
		trailing: options.owner === false ? "" : holder,
	});
}

/** The glyph a message of this kind is led by. A handoff is work, not a notification. */
function messageGlyph(kind: BusMessage["kind"]): { glyph: string; role: "warn" | "info" } {
	if (kind === "event") return { glyph: GLYPHS.warn, role: "warn" };
	if (kind === "ask") return { glyph: GLYPHS.unknown, role: "info" };
	if (kind === "handoff") return { glyph: GLYPHS.delegation, role: "info" };
	return { glyph: GLYPHS.pending, role: "info" };
}

/** One message row: the sender and kind as meta trailing the text. */
export function messageRowLine(
	message: BusMessage,
	theme: Theme,
	width: number,
	options: { selected?: boolean; marker?: boolean } = {},
): string {
	const { glyph, role } = messageGlyph(message.kind);
	return statusRow(theme, width, {
		selected: options.selected === true,
		marker: options.marker !== false,
		glyph,
		glyphRole: role,
		label: sanitizeLine(message.text),
		labelRole: options.selected === true ? "accent" : "label",
		trailing: messageMeta(message),
	});
}

/**
 * One message in the expanded transcript block: the row above when its body fits
 * beside the sender, and otherwise a `sender · kind` heading with the body wrapped
 * under it.
 *
 * A message body is prose the reader asked to see, so an expanded block never clips
 * one in mid-sentence: a handoff carries the step to take past the point a clipped
 * row stops, which is the whole reason a wake is worth anything.
 */
export function messageRowLines(message: BusMessage, theme: Theme, width: number): string[] {
	const trailing = messageMeta(message);
	const body = paint(theme, "label", sanitizeLine(message.text));
	const w = usableWidth(width);
	// The glyph and the column after it are reserved on every line, so the wrapped
	// body hangs under its first character instead of restarting at the margin.
	const textColumn = visibleWidth(messageGlyph(message.kind).glyph) + GLYPH_GAP;
	const room = Math.max(1, w - textColumn);
	if (visibleWidth(body) + visibleWidth(trailing) + TRAILING_GAP <= w) {
		return [messageRowLine(message, theme, width, { marker: false })];
	}
	const { glyph, role } = messageGlyph(message.kind);
	const head = statusRow(theme, width, {
		marker: false,
		glyph,
		glyphRole: role,
		label: trailing,
		labelRole: "faint",
		trailing: "",
	});
	const indent = " ".repeat(textColumn);
	return [head, ...wrapTextWithAnsi(body, room).map((line) => clip(`${indent}${line}`, w))];
}

/** The one row renderer the expanded transcript block uses. */
export const busRowLine: TailRowLine<BusRow> = (row, width, theme) => {
	switch (row.kind) {
		case "session":
			return sessionRowLine(row.row, theme, width, { marker: false });
		case "claim":
			return claimRowLine(row.claim, theme, width, { marker: false });
		case "message":
			return messageRowLines(row.message, theme, width);
		case "orphan": {
			// The id is the message's identity on every surface — a `replyTo` answers one, and the board's
			// tab is keyed by one — so it goes in the trailing cell whole rather than clipped.
			return statusRow(theme, width, {
				marker: false,
				glyph: GLYPHS.warn,
				glyphRole: "warn",
				label: sanitizeLine(clipText(row.mail.message.text, UNACCOUNTED_PREVIEW)),
				labelRole: "label",
				trailing: `${sanitizeLine(row.mail.message.id)}${SEPARATORS.item}${messageMeta(row.mail.message)}`,
			});
		}
		case "result":
			return statusRow(theme, width, {
				marker: false,
				glyph: row.tone === "ok" ? GLYPHS.check : GLYPHS.cross,
				glyphRole: row.tone,
				label: sanitizeLine(row.label),
				trailing: "",
			});
	}
};

/**
 * The watch, as one chip: `you: watch on`, `you: watch wake`, or the roster's word when this session
 * is not reading its mail. The Inbox and Claims summaries and `summaryCells` print this one string,
 * so the same watch cannot be two words on two scopes.
 */
export function watchChip(theme: Theme, watching: { armed: boolean; wake: boolean }): string {
	return paint(theme, watching.armed ? "ok" : "warn", `you: ${watchWords(watching)}`);
}

/** The summary cells: the counts a reader scans before the rows, and no zero among them. */
export function summaryCells(
	theme: Theme,
	rows: readonly SessionRow[],
	watching: { armed: boolean; wake: boolean } | undefined,
	onBus = true,
	unaccounted = 0,
	degraded: readonly string[] = [],
): string[] {
	// This session's own unread, never the bus's: the section counts the mail addressed here, and a
	// word that meant two numbers would be read as the wrong one. Each row still carries its own.
	const unread = rows.find((row) => row.self)?.session.unread ?? 0;
	const claims = rows.reduce((total, row) => total + row.claims.length, 0);
	const gone = rows.filter((row) => row.session.state === "gone").length;
	// Zero is not a count a reader acts on, and a bar of `0 sessions · 0 claims` says nothing the empty
	// state under it does not say once. A cell appears when it has a number to show.
	const cells = rows.length > 0 ? [paint(theme, "meta", plural(rows.length, "session"))] : [];
	if (gone > 0) cells.push(paint(theme, "bad", `${gone} gone`));
	if (unread > 0) cells.push(paint(theme, "label", `${unread} unread`));
	// Mail no record holds is not any row's unread count, so it is counted beside them rather than
	// inside one: the number a reader has to act on, and the verb is in the expanded section.
	if (unaccounted > 0) cells.push(paint(theme, "warn", `${unaccounted} unaccounted`));
	if (claims > 0) cells.push(paint(theme, "meta", plural(claims, "claim")));
	if (watching) cells.push(watchChip(theme, watching));
	if (!onBus) cells.push(paint(theme, "warn", "not on the bus"));
	// A step the start skipped is a fact about what this bus can answer, so it sits with the numbers
	// rather than in a notice: the board is open, and what it cannot say is named on it.
	for (const word of degraded) cells.push(paint(theme, "warn", word));
	return cells;
}

/**
 * The focus block under the list: the record's facts in one line, under its cwd.
 *
 * The claims' paths are the pane's to list: the row already counts them, and the facts line says the
 * count, so the block keeps the height a fourth row of them would cost.
 */
export function sessionDetailBlock(row: SessionRow, now: number): string[] {
	const facts = sessionFacts(row, now)
		.map((fact) => `${fact.label}: ${fact.value}`)
		.join(SEPARATORS.item);
	const lines = [`cwd: ${sanitizeLine(row.session.cwd)}`, facts];

	return lines;
}
