/**
 * The `/sessions` board: one list over the bus, in three sections.
 *
 * A person opens this screen to ask three things, in this order, and the list answers them in that
 * order: what is waiting on me (`Mail`), who else is here and what they hold (`Here`, each session
 * followed by its own paths), and what nobody owns (`Unheld` — mail whose recipient's record is gone).
 *
 * There are no tabs. Two of the four this board used to have drew subsets of the other two — claims
 * are what a session holds, and the Store pile was a filter over sessions and mail — so a tab strip
 * bought a key, four empty states and a mode, and nothing else. A section heading is a row the cursor
 * steps over (`selectable`), so the whole board is one scroll with no state a key can hide.
 *
 * The rows, summaries, and focus blocks are in `rows.ts`, the two keys in `verbs.ts`; this module owns
 * the order of the sections and the screen that shows them.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { messageOf } from "../../../lib/kernel/core/errors.ts";
import { sanitizeLine, plainDoor } from "../../../lib/kernel/core/text.ts";
import { ageText, messageMeta, messagePaths } from "../format.ts";
import type { ScreenHint, ViewportRowsSource } from "../../../lib/surface/tui/frame.ts";
import { type DetailContents, DockListScreen } from "../../../lib/surface/tui/dock-screen.ts";
import { BODY_INDENT } from "../../../lib/surface/tui/fit.ts";
import { GLYPHS, SEPARATORS } from "../../../lib/surface/tui/glyphs.ts";
import { keyValueRow, listRow } from "../../../lib/surface/tui/rows.ts";
import {
	type SessionRow,
	claimRowLine,
	messageRowLine,
	nextWatchMode,
	sessionFacts,
	sessionDetailBlock,
	sessionRowLine,
	sessionRows,
	summaryCells,
	type WatchSetting,
} from "../rows.ts";
import type { BoardSnapshot, BusMessage, DiscardResult } from "../types.ts";
import { unheldMessages } from "./store.ts";
import { verbHints } from "../../../lib/surface/tui/verbs.ts";
import { answerRow, BOARD_VERBS, type BoardRow, type VerbContext } from "./verbs.ts";

/** The word the frame is titled with. One screen, one name: the sections say where you are. */
const FRAME_TITLE = "Sessions";

/** The empty list: the whole board, not a scope of it. Spelled for a terminal, where a door's
 * markdown mark would print as itself. */
const EMPTY = plainDoor("No sessions on this bus yet. `/team join` puts you on it.");

/** A message body as prose: one paragraph per source line, control characters gone. */
function messageProse(message: BusMessage): string {
	return message.text
		.split("\n")
		.map((line) => sanitizeLine(line))
		.join("\n");
}

/** The pane's facts: the record's own, drawn by the same owner the focus block reads. */
function paneFacts(theme: Theme, row: SessionRow, now: number, width: number): string[] {
	return sessionFacts(row, now).map((fact) =>
		keyValueRow(theme, width, { label: fact.label, labelWidth: 10, value: fact.value }),
	);
}

/**
 * The pane body: every claim this session holds, in path order — or the fact that it holds none, so a
 * recorded session is never the base's `Nothing to show.` beside six facts about it.
 */
function paneLines(row: SessionRow, now: number): string[] {
	if (row.claims.length === 0) return ["No claims held."];
	return row.claims.map((claim) => `${sanitizeLine(claim.path)}${SEPARATORS.item}held ${ageText(now, claim.at)}`);
}

/** A cheap signature of what the board draws, so a poll repaints only on a change. */
function boardKey(board: BoardSnapshot | undefined): string {
	if (!board) return "";
	return [
		...board.status.sessions.map(
			(session) =>
				`${session.id}:${session.label}:${session.unread}:${session.lastSeen}:${session.mode}:${session.cwd}:${session.state}`,
		),
		...board.status.claims.map((claim) => `${claim.path}:${claim.owner}:${claim.ownerLabel}:${claim.at}`),
		board.status.watching ? `${board.status.watching.armed}:${board.status.watching.wake}` : "",
		...board.messages.map((message) => `${message.id}:${message.at}`),
		...(board.status.unaccounted?.messages ?? []).map((entry) => `${entry.message.id}:${entry.at}`),
	].join("|");
}

export interface SessionListCallbacks {
	/** Set this session's listen mode, returning the line to show. */
	toggleWatch(mode: WatchSetting): Promise<string>;
	/** Release one of this session's claims: false when it is no longer this session's. */
	releaseClaim(path: string): Promise<boolean>;
	/** Discard mail by id — this inbox, or an inbox no record holds. */
	discard(ids: readonly string[]): Promise<DiscardResult>;
	/** Send a line back as a reply to one message, returning the line to show. */
	reply(message: BusMessage, text: string): Promise<string>;
	/** Remove a record whose process is gone, returning the line to show. */
	removeRecord(id: string): Promise<string>;
}

interface SessionListOptions {
	/** The board the screen opens on; the command's poll replaces it, and it is never read back. */
	board: BoardSnapshot | undefined;
	theme: Theme;
	callbacks: SessionListCallbacks;
	onClose(): void;
	requestRender(): void;
	now?: () => number;
	viewportRowsSource?: ViewportRowsSource;
}

/**
 * The `/sessions` board.
 *
 * The rows are derived from a board the command's poll supplies, so the screen never reads the bus
 * itself; `liveDetail` keeps an open pane in step with that board, so a peer that expires or a message
 * that is consumed closes its own pane. The cursor is anchored by a kind-prefixed id, so a row that
 * moves between two sections — a session whose record expires — keeps its place.
 */
export class SessionListComponent extends DockListScreen<BoardRow> {
	private board: BoardSnapshot | undefined;
	private readonly callbacks: SessionListCallbacks;
	private readonly now: () => number;

	constructor(options: SessionListOptions) {
		super({
			theme: options.theme,
			title: FRAME_TITLE,
			detailTitle: "Details",
			emptyList: EMPTY,
			emptyDetail: "Nothing to show.",
			requestRender: options.requestRender,
			onClose: options.onClose,
			viewportRowsSource: options.viewportRowsSource,
		});
		this.callbacks = options.callbacks;
		this.now = options.now ?? Date.now;
		this.board = options.board;
	}

	/** Replace the board; a poll that changed nothing does not repaint. */
	setBoard(board: BoardSnapshot | undefined): void {
		const before = boardKey(this.board);
		this.board = board;
		if (boardKey(board) !== before) this.options.requestRender();
	}

	/**
	 * The whole board, in the order a reader asks for it: what is waiting on me, who is here, and what
	 * nobody owns. A section with nothing in it draws no heading, so an empty board is one sentence and
	 * not three empty states.
	 */
	protected rows(): readonly BoardRow[] {
		const status = this.board?.status;
		const rows: BoardRow[] = [];
		const mail = [...(this.board?.messages ?? [])].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
		if (mail.length > 0) {
			rows.push({ kind: "heading", label: "Mail" });
			for (const message of mail) rows.push({ kind: "message", message, held: true });
		}
		const sessions = sessionRows(status);
		if (sessions.length > 0) {
			rows.push({ kind: "heading", label: "Here" });
			for (const session of sessions) {
				rows.push({ kind: "session", row: session });
				// A claim is what a session holds, so it sits under the session that holds it: the Claims
				// tab drew the same rows with no owner above them, and `x` refused every path that was not
				// this session's anyway.
				for (const claim of session.claims) rows.push({ kind: "claim", claim });
			}
		}
		const unheld = unheldMessages(status);
		if (unheld.length > 0) {
			rows.push({ kind: "heading", label: "Unheld" });
			for (const message of unheld) rows.push({ kind: "message", message, held: false });
		}
		return rows;
	}

	/** A heading is drawn to be read, never acted on: the cursor steps over it. */
	protected selectable(row: BoardRow): boolean {
		return row.kind !== "heading";
	}

	/** `Enter` on an ask answers it; on every other row the table declines and the base opens the pane. */
	protected onEnter(row: BoardRow): boolean {
		return this.pressVerb(BOARD_VERBS, "Enter", row, this.verbContext());
	}

	protected emptyLabel(): string {
		return EMPTY;
	}

	protected idOf(row: BoardRow): string {
		switch (row.kind) {
			case "heading":
				return `h:${row.label}`;
			case "session":
				return `s:${row.row.session.id}`;
			case "message":
				return `m:${row.message.id}`;
			case "claim":
				return `c:${row.claim.path}`;
		}
	}

	protected rowLine(row: BoardRow, width: number, selected: boolean): string {
		switch (row.kind) {
			case "heading":
				return listRow(this.theme, width, {
					marker: false,
					indent: BODY_INDENT,
					label: row.label,
					labelRole: "meta",
				});
			case "session":
				return sessionRowLine(row.row, this.theme, width, { selected });
			case "message":
				return messageRowLine(row.message, this.theme, width, { selected });
			case "claim":
				return claimRowLine(row.claim, this.theme, width, {
					selected,
					self: row.claim.owner === this.me(),
					// The holder is the session row directly above: a claim never floats free on this list.
					owner: false,
				});
		}
	}

	protected detailBlock(row: BoardRow): string[] {
		switch (row.kind) {
			case "heading":
				return [];
			case "session":
				return sessionDetailBlock(row.row, this.now());
			case "message": {
				const lines = [`received: ${ageText(this.now(), row.message.at)}`];
				const paths = messagePaths(row.message);
				if (paths) lines.push(`paths: ${paths}`);
				return lines;
			}
			case "claim":
				return [`held ${ageText(this.now(), row.claim.at)}`];
		}
	}

	protected summaryCells(): string[] {
		const status = this.board?.status;
		return summaryCells(
			this.theme,
			sessionRows(status),
			status?.watching,
			status?.onBus !== false,
			status?.unaccounted?.count ?? 0,
			status?.degraded ?? [],
		);
	}

	protected listHints(rows: readonly BoardRow[], focused?: BoardRow): ScreenHint[] {
		// Order: what a reader cannot discover without a hint leads, because a narrow terminal keeps
		// the first hints and drops the rest. `x` and `Enter reply` are the two, then the door, then
		// this session's own switch, then the keys every list shares.
		const tail: ScreenHint[] = [`${GLYPHS.update}/${GLYPHS.hintDown}`, "PgUp/PgDn"];
		return [
			"Esc",
			...verbHints(BOARD_VERBS, focused, this.verbContext()),
			...this.openHint(rows, focused),
			this.watchHint(),
			...tail,
		];
	}

	protected detailHints(row: BoardRow | undefined): ScreenHint[] {
		return [
			"Esc back",
			...verbHints(BOARD_VERBS, row, this.verbContext()),
			`${GLYPHS.update}/${GLYPHS.hintDown} scroll`,
			"g/G ends",
		];
	}

	protected detailFor(row: BoardRow): DetailContents {
		switch (row.kind) {
			case "heading":
				return { title: row.label, lines: [], tail: false };
			case "session":
				return {
					title: `${sanitizeLine(row.row.session.label)}${row.row.self ? " · you" : ""}`,
					subtitle: sanitizeLine(row.row.session.cwd),
					lines: paneLines(row.row, this.now()),
					tail: false,
					facts: (width) => paneFacts(this.theme, row.row, this.now(), width),
				};
			case "message": {
				const paths = messagePaths(row.message);
				return {
					title: messageMeta(row.message),
					subtitle: `${ageText(this.now(), row.message.at)}${paths ? `${SEPARATORS.item}paths: ${paths}` : ""}`,
					text: messageProse(row.message),
					tail: false,
				};
			}
			case "claim": {
				// A claim's pane is the session that holds it: identity plus everything it holds.
				const owner = this.ownerRow(row.claim.owner);
				return {
					title: sanitizeLine(row.claim.ownerLabel),
					subtitle: `holds ${sanitizeLine(row.claim.path)}${SEPARATORS.item}held ${ageText(this.now(), row.claim.at)}`,
					lines: owner ? paneLines(owner, this.now()) : [],
					tail: false,
					...(owner ? { facts: (width: number) => paneFacts(this.theme, owner, this.now(), width) } : {}),
				};
			}
		}
	}

	protected detailById(id: string): { lines: string[] } | undefined {
		const row = this.rows().find((candidate) => this.idOf(candidate) === id);
		if (!row) return undefined;
		switch (row.kind) {
			case "heading":
				return { lines: [] };
			case "session":
				return { lines: paneLines(row.row, this.now()) };
			case "claim": {
				const owner = this.ownerRow(row.claim.owner);
				return { lines: owner ? paneLines(owner, this.now()) : [] };
			}
			case "message":
				// The pane's body is prose, which the base owns; its presence is all this answers.
				return { lines: [] };
		}
	}

	protected liveDetail(): boolean {
		return true;
	}

	protected handleVerb(key: string, focused: BoardRow | undefined): void {
		if (key === "w") {
			this.toggleWatch();
			return;
		}
		this.pressVerb(BOARD_VERBS, key, focused, this.verbContext());
	}

	protected handleDetailVerb(key: string, row: BoardRow): boolean {
		return this.pressVerb(BOARD_VERBS, key, row, this.verbContext());
	}

	/** The verbs' view of the bus: this session's id, and what it may end or answer. */
	private verbContext(): VerbContext {
		return {
			me: this.me(),
			release: (path) => this.callbacks.releaseClaim(path),
			discard: (ids) => this.callbacks.discard(ids),
			reply: (message, text) => this.callbacks.reply(message, text),
			removeRecord: (id) => this.callbacks.removeRecord(id),
		};
	}

	private me(): string {
		return this.board?.status.me.id ?? "";
	}

	/** The row for the session with `id`, when it is still on the board. */
	private ownerRow(id: string): SessionRow | undefined {
		return sessionRows(this.board?.status).find((row) => row.session.id === id);
	}

	/**
	 * `Enter`'s word: the table already hinted `Enter reply` on an ask, so this says the other half —
	 * and says nothing when the cursor holds no row at all.
	 */
	private openHint(rows: readonly BoardRow[], focused: BoardRow | undefined): ScreenHint[] {
		if (rows.length === 0 || focused === undefined) return [];
		if (answerRow(focused) !== undefined) return [];
		return [{ text: "Enter open", color: "accent" }];
	}

	/** The key's word is the action, the chip's is the state: one tense each, one line. */
	private watchHint(): ScreenHint {
		return nextWatchMode(this.board?.status.watching) === "off"
			? { text: "w watch off", color: "warn" }
			: { text: "w watch on", color: "accent" };
	}

	private toggleWatch(): void {
		void this.callbacks
			.toggleWatch(nextWatchMode(this.board?.status.watching))
			.then((line) => this.notify(line))
			.catch((error) => this.notify(messageOf(error)));
	}
}
