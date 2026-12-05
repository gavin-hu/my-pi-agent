/**
 * The `/sessions` board: a docked list over the bus, one scope at a time.
 *
 * A person opens this screen to ask three things, in this order: what is waiting on me (`Mail`), who
 * else is here and what they hold (`Here`, each session followed by its own paths), and what nobody
 * owns (`Unheld`). One of them is on screen at a time, chosen by the strip on the summary row — which
 * is also where the counts live, so a scope that is not showing still says how much it holds. The
 * four tabs this board used to have are not back: Claims and Store drew subsets of these three, and a
 * claim is still a row under its owner rather than a scope of its own.
 *
 * A switch keeps each scope's place: the row a person left is the row they come back to. That is the
 * one piece of state here that is neither derived from the board nor the base's, and it lives and
 * dies with the screen, like the cursor it feeds.
 *
 * The scopes, their counts and their empty lines are `tabs.ts`; the row grammar is `rows.ts` and the
 * keys are `verbs.ts`. This module owns the scope on screen and the frame that shows it.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { Key, matchesKey } from "@earendil-works/pi-tui";
import { messageOf } from "../../../lib/kernel/core/errors.ts";
import { sanitizeLine } from "../../../lib/kernel/core/text.ts";
import { ageText, messageMeta, messagePaths } from "../format.ts";
import { type ScreenHint, type ViewportRowsSource } from "../../../lib/surface/tui/frame.ts";
import { placeLabel, stepPlace, TAB_HINT, type TabPlace } from "../../../lib/surface/tui/strip.ts";
import { type DetailContents, DockListScreen } from "../../../lib/surface/tui/dock-screen.ts";
import { isShiftTab } from "../../../lib/surface/tui/cursor.ts";
import { GLYPHS, SEPARATORS } from "../../../lib/surface/tui/glyphs.ts";
import { paint } from "../../../lib/surface/tui/tokens.ts";
import { BODY_INDENT, padTo } from "../../../lib/surface/tui/fit.ts";
import {
	type SessionRow,
	claimRowLine,
	messageRowLine,
	nextWatchMode,
	sessionFacts,
	sessionDetailBlock,
	sessionRowLine,
	sessionRows,
	type WatchSetting,
} from "../rows.ts";
import type { BoardSnapshot, BusMessage, DiscardResult } from "../types.ts";
import { verbHints } from "../../../lib/surface/tui/verbs.ts";
import {
	attentionSegments,
	BOARD_PLACES,
	type BoardScope,
	firstScope,
	scopeEmpty,
	scopePlaces,
	scopeRows,
} from "./tabs.ts";
import { answerRow, BOARD_VERBS, type BoardRow, type VerbContext } from "./verbs.ts";

/** The screen's name; the title rule adds the scope on screen to it, so the accent is not the only mark. */
const FRAME_TITLE = "Sessions";

/** A message body as prose: one paragraph per source line, control characters gone. */
function messageProse(message: BusMessage): string {
	return message.text
		.split("\n")
		.map((line) => sanitizeLine(line))
		.join("\n");
}

/** The pane's facts: the record's own, drawn by the same owner the focus block reads. */
function paneFacts(theme: Theme, row: SessionRow, now: number): string[] {
	const indent = " ".repeat(BODY_INDENT);
	return sessionFacts(row, now).map(
		(fact) => `${indent}${paint(theme, "meta", padTo(fact.label, 10))}${paint(theme, "label", fact.value)}`,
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
 * that is consumed closes its own pane. The cursor is anchored by a row id, and one id is kept per
 * scope, so a switch returns to the row it left rather than to the top of a list.
 */
export class SessionListComponent extends DockListScreen<BoardRow> {
	private board: BoardSnapshot | undefined;
	/** The scope on screen. Set once from the board the screen opens with; only `Tab` moves it. */
	private activeScope: BoardScope;
	/** The row each scope returns to, so a switch is a place kept rather than a list re-entered. */
	private readonly focusByScope = new Map<BoardScope, string>();
	private readonly callbacks: SessionListCallbacks;
	private readonly now: () => number;

	constructor(options: SessionListOptions) {
		super({
			theme: options.theme,
			title: FRAME_TITLE,
			detailTitle: "Details",
			emptyList: scopeEmpty("here"),
			emptyDetail: "Nothing to show.",
			requestRender: options.requestRender,
			onClose: options.onClose,
			viewportRowsSource: options.viewportRowsSource,
		});
		this.callbacks = options.callbacks;
		this.now = options.now ?? Date.now;
		this.board = options.board;
		this.activeScope = firstScope(options.board);
	}

	/** Replace the board; a poll that changed nothing does not repaint. */
	setBoard(board: BoardSnapshot | undefined): void {
		const before = boardKey(this.board);
		this.board = board;
		if (boardKey(board) !== before) this.options.requestRender();
	}

	/**
	 * The scope on screen, and nothing of the other two: that is what a scope buys when one inbox holds
	 * more rows than the window can show, and the strip still counts what is behind it.
	 */
	protected rows(): readonly BoardRow[] {
		return scopeRows(this.board, this.activeScope);
	}

	/** The rule names the screen and the scope, so where you are is never carried by colour alone. */
	protected headerLabel(): string {
		return `${FRAME_TITLE}${SEPARATORS.item}${placeLabel(BOARD_PLACES, this.activeScope)}`;
	}

	/** What the bus owes a reader, beside the scope it names: a degraded bus, or a watch nobody can say. */
	protected attention(): ScreenHint[] {
		return attentionSegments(this.board);
	}

	/** `Enter` on an ask answers it; on every other row the table declines and the base opens the pane. */
	protected onEnter(row: BoardRow): boolean {
		return this.pressVerb(BOARD_VERBS, "Enter", row, this.verbContext());
	}

	protected emptyLabel(): string {
		return scopeEmpty(this.activeScope);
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
					// The holder is the session row directly above: a claim never floats free on this list.
					owner: false,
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

	/** The strip: three scopes, one row, and the scope on screen wearing the accent. */
	protected strip(): { places: readonly TabPlace<string>[]; active: string } {
		return { places: scopePlaces(this.board), active: this.activeScope };
	}

	protected listHints(rows: readonly BoardRow[], focused?: BoardRow): ScreenHint[] {
		// Order: what a reader cannot discover without a hint leads, because a narrow terminal keeps
		// the first hints and drops the rest. `x` and `Enter reply` are the two, then the door, then
		// this session's switch — `w` is the key nobody guesses, where a person who sees three tabs
		// reaches for `Tab` on their own. Then the keys every list shares.
		const tail: ScreenHint[] = [`${GLYPHS.update}/${GLYPHS.hintDown}`, "PgUp/PgDn"];
		return [
			"Esc",
			...verbHints(BOARD_VERBS, focused, this.verbContext()),
			...this.openHint(rows, focused),
			this.watchHint(),
			TAB_HINT,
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
			case "session":
				return {
					title: `${sanitizeLine(row.row.session.label)}${row.row.self ? " · you" : ""}`,
					subtitle: sanitizeLine(row.row.session.cwd),
					lines: paneLines(row.row, this.now()),
					tail: false,
					facts: () => paneFacts(this.theme, row.row, this.now()),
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
					...(owner ? { facts: () => paneFacts(this.theme, owner, this.now()) } : {}),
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
		if (this.switchScope(key)) return;
		if (key === "w") {
			this.toggleWatch();
			return;
		}
		this.pressVerb(BOARD_VERBS, key, focused, this.verbContext());
	}

	/** `Tab` works in the pane too: the scope it lands on holds no such row, so the base closes the pane. */
	protected handleDetailVerb(key: string, row: BoardRow): boolean {
		if (this.switchScope(key)) return true;
		return this.pressVerb(BOARD_VERBS, key, row, this.verbContext());
	}

	/**
	 * Move to the next or previous scope, keeping each one's row: the cursor is one id, so the scope
	 * being left files its own before the new one restores its own. A remembered row that has since
	 * left the board is clamped by the base on the next frame.
	 */
	private switchScope(key: string): boolean {
		const delta = matchesKey(key, Key.tab) ? 1 : isShiftTab(key) ? -1 : 0;
		if (delta === 0) return false;
		const focused = this.focusedRow;
		if (focused !== undefined) this.focusByScope.set(this.activeScope, this.idOf(focused));
		this.activeScope = stepPlace(BOARD_PLACES, this.activeScope, delta);
		const remembered = this.focusByScope.get(this.activeScope);
		if (remembered !== undefined) this.cursor.id = remembered;
		this.options.requestRender();
		return true;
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
