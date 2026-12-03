/**
 * The `/sessions` board: a docked list over the bus, with four scopes.
 *
 * `Tab` cycles Sessions → Inbox → Unaccounted → Claims. Sessions and claims come from the bus
 * snapshot, mail from a read-only peek, and the mail no record holds from the same snapshot, so the
 * board announces nothing and consumes nothing. The rows, summaries, and focus blocks are in
 * `rows.ts`, the two removals in `verbs.ts`; this module owns the screen and the scope it shows.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { matchesKey, Key } from "@earendil-works/pi-tui";
import { messageOf } from "../../../lib/core/errors.ts";
import { sanitizeLine } from "../../../lib/core/text.ts";
import { ageText, messageMeta, messagePaths } from "../format.ts";
import type { ScreenHint, ViewportRowsSource } from "../../../lib/tui/frame.ts";
import { type DetailContents, DockListScreen } from "../../../lib/tui/dock-screen.ts";
import { GLYPHS, SEPARATORS } from "../../../lib/tui/glyphs.ts";
import { keyValueRow } from "../../../lib/tui/rows.ts";
import { paint } from "../../../lib/tui/tokens.ts";
import { plural } from "../../../lib/core/text.ts";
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
	watchChip,
} from "../rows.ts";
import type { BoardSnapshot, BusMessage, DiscardResult } from "../types.ts";
import type { VerbPress } from "../../../lib/tui/verbs.ts";
import { storeCounts, storeItems, storeRows } from "./store.ts";
import { BOARD_VERBS, type BoardRow, type VerbContext } from "./verbs.ts";

/** The scopes `Tab` cycles through. */
export type BoardScope = "sessions" | "inbox" | "store" | "claims";

const SCOPE_ORDER: readonly BoardScope[] = ["sessions", "inbox", "store", "claims"];

/** The word the frame is titled with, whatever scope is showing. */
const FRAME_TITLE = "Sessions";

const SCOPE_TITLE: Readonly<Record<BoardScope, string>> = {
	sessions: FRAME_TITLE,
	inbox: "Inbox",
	store: "Store",
	claims: "Claims",
};

const SCOPE_EMPTY: Readonly<Record<BoardScope, string>> = {
	sessions: "No sessions on this bus yet. `/team join` puts you on it.",
	inbox: "No unread mail.",
	store: "Nothing here is nobody's: every record and every message has an owner.",
	claims: "No claims.",
};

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
	/** The tab the screen opens on: the capture's and a caller's seam, `sessions` by default. */
	scope?: BoardScope;
}

/**
 * The `/sessions` board.
 *
 * The rows are derived from a board the command's poll supplies, so the screen
 * never reads the bus itself; `liveDetail` keeps an open pane in step with that
 * board, so a peer that expires or a message that is consumed closes its own pane.
 * The focus is anchored by a scope-prefixed id, so switching scopes lands on the
 * first row of the new list instead of a row that is no longer there.
 */
export class SessionListComponent extends DockListScreen<BoardRow> {
	private board: BoardSnapshot | undefined;
	private scope: BoardScope;
	private readonly callbacks: SessionListCallbacks;
	private readonly now: () => number;

	constructor(options: SessionListOptions) {
		super({
			theme: options.theme,
			title: FRAME_TITLE,
			detailTitle: "Details",
			emptyList: "No sessions on this bus.",
			emptyDetail: "Nothing to show.",
			requestRender: options.requestRender,
			onClose: options.onClose,
			viewportRowsSource: options.viewportRowsSource,
		});
		this.callbacks = options.callbacks;
		this.now = options.now ?? Date.now;
		this.board = options.board;
		this.scope = options.scope ?? "sessions";
	}

	/** Replace the board; a poll that changed nothing does not repaint. */
	setBoard(board: BoardSnapshot | undefined): void {
		const before = boardKey(this.board);
		this.board = board;
		if (boardKey(board) !== before) this.options.requestRender();
	}

	/** The scope currently listed, for a test or a caller that wants to label it. */
	get currentScope(): BoardScope {
		return this.scope;
	}

	protected headerLabel(): string {
		// The frame's word first, then the scope: `Tab` used to retitle the frame, which left a reader
		// without the name they entered through and made `Tab claims` point at a word on no screen.
		return this.scope === "sessions" ? FRAME_TITLE : `${FRAME_TITLE} · ${SCOPE_TITLE[this.scope]}`;
	}

	protected emptyLabel(): string {
		return SCOPE_EMPTY[this.scope];
	}

	protected rows(): readonly BoardRow[] {
		switch (this.scope) {
			case "sessions":
				return sessionRows(this.board?.status).map((row) => ({ kind: "session", row }));
			case "inbox":
				return (this.board?.messages ?? []).map((message) => ({ kind: "message", message, held: true }));
			case "store":
				// The pile the clock still owns: dead records, and the mail their loss left unheld. Both
				// arrive on the snapshot the poll already paid for, so the tab costs no second read.
				return storeRows(this.board?.status);
			case "claims":
				return (this.board?.status.claims ?? []).map((claim) => ({ kind: "claim", claim }));
		}
	}

	protected idOf(row: BoardRow): string {
		switch (row.kind) {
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
			case "session":
				return sessionRowLine(row.row, this.theme, width, { selected });
			case "message":
				return messageRowLine(row.message, this.theme, width, { selected });
			case "claim":
				return claimRowLine(row.claim, this.theme, width, {
					selected,
					self: row.claim.owner === this.me(),
				});
		}
	}

	protected detailBlock(row: BoardRow): string[] {
		switch (row.kind) {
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

	protected summaryCells(rows: readonly BoardRow[]): string[] {
		const watching = this.board?.status.watching;
		switch (this.scope) {
			case "sessions": {
				const sessions = rows.flatMap((row) => (row.kind === "session" ? [row.row] : []));
				// The count the poll already paid for — the same read that fills the Unaccounted tab — and the
				// tab is where its number can be acted on row by row.
				return summaryCells(
					this.theme,
					sessions,
					watching,
					this.board?.status.onBus !== false,
					this.board?.status.unaccounted?.count ?? 0,
					this.board?.status.degraded ?? [],
				);
			}
			case "inbox": {
				const cells = [paint(this.theme, "meta", plural(rows.length, "unread message"))];
				if (watching) cells.push(this.watchCell(watching));
				return cells;
			}
			case "store": {
				// Two counts because they are two kinds a person ends differently, and the page's own
				// total counts files: the difference is what this build cannot read, kept beside them.
				const counts = storeCounts(this.board?.status);
				const page = this.board?.status.unaccounted;
				const cells = [
					paint(this.theme, "meta", plural(counts.records, "gone record")),
					paint(this.theme, "meta", plural(counts.messages, "unheld message")),
				];
				const unreadable = (page?.count ?? 0) - counts.messages;
				if (unreadable > 0) cells.push(paint(this.theme, "warn", plural(unreadable, "unreadable file")));
				if (watching) cells.push(this.watchCell(watching));
				return cells;
			}
			case "claims": {
				const own = rows.flatMap((row) => (row.kind === "claim" && row.claim.owner === this.me() ? [row] : []));
				const cells = [paint(this.theme, "meta", plural(rows.length, "claim"))];
				if (own.length > 0) cells.push(paint(this.theme, "label", `${own.length} yours`));
				// The watch is this session's on every scope: the key is the same `w` wherever it is read.
				if (watching) cells.push(this.watchCell(watching));
				return cells;
			}
		}
	}

	protected listHints(rows: readonly BoardRow[], focused?: BoardRow): ScreenHint[] {
		const tab = (scope: BoardScope): ScreenHint => ({ text: `Tab ${SCOPE_TITLE[scope].toLowerCase()}` });
		// The scopes differ in their own words, not in their tail: the arrows and the page keys are the
		// same gesture on every list, so they are written once. The removals come before `Enter` and the
		// tail because they are the one thing a reader cannot discover without them — a narrow terminal
		// keeps the first hints and drops the rest, so the undiscoverable ones lead.
		const tail: ScreenHint[] = [`${GLYPHS.update}/${GLYPHS.hintDown}`, "PgUp/PgDn"];
		const open: ScreenHint[] = rows.length > 0 ? [{ text: "Enter open", color: "accent" }] : [];
		return ["Esc", tab(this.nextScope()), ...this.verbHints(focused), ...open, this.watchHint(), ...tail];
	}

	protected detailHints(row: BoardRow | undefined): ScreenHint[] {
		return ["Esc back", ...this.verbHints(row), `${GLYPHS.update}/${GLYPHS.hintDown} scroll`, "g/G ends"];
	}

	protected detailFor(row: BoardRow): DetailContents {
		switch (row.kind) {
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
		if (matchesKey(key, Key.tab)) {
			this.cycleScope();
			return;
		}
		if (key === "w") {
			this.toggleWatch();
			return;
		}
		this.press(key, focused);
	}

	protected handleDetailVerb(key: string, row: BoardRow): boolean {
		return this.press(key, row);
	}

	/** One press of a board verb: say why not, ask first, or run it — and show the line it answers. */
	private press(key: string, row: BoardRow | undefined): boolean {
		const verb = BOARD_VERBS.find((candidate) => candidate.key === key);
		if (verb === undefined) return false;
		const pressed: VerbPress = verb.press(row, this.verbContext());
		switch (pressed.kind) {
			case "none":
				return false;
			case "say":
				this.notify(pressed.text);
				return true;
			case "run":
				this.runVerb(pressed.run);
				return true;
			case "compose":
				this.compose(pressed.prompt, (text) => this.runVerb(() => pressed.run(text)));
				return true;
			case "ask":
				this.confirm(pressed.prompt, () => this.runVerb(pressed.run));
				return true;
		}
	}

	/** Every verb's run ends the same way: its own line in the footer, or the failure it threw. */
	private runVerb(run: () => Promise<string>): void {
		void run()
			.then((line) => this.notify(line))
			.catch((error) => this.notify(messageOf(error)));
	}

	/** The verbs' view of the bus: this session's id, the tab it is looking at, and what it may end. */
	private verbContext(): VerbContext {
		return {
			me: this.me(),
			scope: this.scope,
			unowned: () => storeItems(this.board?.status),
			release: (path) => this.callbacks.releaseClaim(path),
			discard: (ids) => this.callbacks.discard(ids),
			reply: (message, text) => this.callbacks.reply(message, text),
			removeRecord: (id) => this.callbacks.removeRecord(id),
		};
	}

	/** The removals the footer offers for this row, in the table's order. */
	private verbHints(row: BoardRow | undefined): ScreenHint[] {
		const context = this.verbContext();
		return BOARD_VERBS.flatMap((verb) => {
			const label = verb.hint(row, context);
			return label === undefined ? [] : [{ text: `${verb.key} ${label}`, color: "warn" as const }];
		});
	}

	private me(): string {
		return this.board?.status.me.id ?? "";
	}

	/** The row for the session with `id`, when it is still on the board. */
	private ownerRow(id: string): SessionRow | undefined {
		return sessionRows(this.board?.status).find((row) => row.session.id === id);
	}

	private nextScope(): BoardScope {
		const index = SCOPE_ORDER.indexOf(this.scope);
		return SCOPE_ORDER[(index + 1) % SCOPE_ORDER.length] ?? "sessions";
	}

	private cycleScope(): void {
		this.scope = this.nextScope();
		this.options.requestRender();
	}

	private watchCell(watching: { armed: boolean; wake: boolean }): string {
		return watchChip(this.theme, watching);
	}

	private watchHint(): ScreenHint {
		const next = nextWatchMode(this.board?.status.watching);
		if (next === "off") return { text: "w watch off", color: "warn" };
		return { text: next === "wake" ? "w watch wake" : "w watch on", color: "accent" };
	}

	private toggleWatch(): void {
		void this.callbacks
			.toggleWatch(nextWatchMode(this.board?.status.watching))
			.then((line) => this.notify(line))
			.catch((error) => this.notify(messageOf(error)));
	}
}
