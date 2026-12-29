/**
 * The two-mode docked list screen: a selectable list with a focus pane, and a
 * scrollable detail pane over one row.
 *
 * Every live list in this package has the same body: `/jobs`, the
 * agent board, and a check result all draw a title rule, a summary line, rows
 * under an id-anchored cursor, an optional focus block, a range note, and a
 * footer that shows either the key hints, a pending y/N confirmation, or one
 * line of feedback. Only the vocabulary differs — the row, the detail block, the
 * verbs, the words.
 *
 * So this class owns the frame, the navigation and scroll keys, the wheel, the
 * confirm layer, and the pane lifecycle; a subclass supplies `rows`, the row
 * line, the detail block, the summary cells, the hints, and what a verb does.
 * The cursor is anchored to a row id, so a live re-sort cannot move the focus or
 * swap the open detail out from under the user.
 *
 * Value-only: the cursor, pane, and pending state live on the instance.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { Key, matchesKey, type Component, type TuiMouseEvent, type TuiMouseEventResult } from "@earendil-works/pi-tui";
import { screenHint, type ScreenHint, type ViewportRowsSource } from "./frame.ts";
import { placeScreen, type Screen } from "./screen.ts";
import type { TabPlace } from "./strip.ts";
import { messageOf } from "../../base/errors.ts";
import { plainDoor } from "../../base/text.ts";
import { Field } from "./field.ts";
import {
	anchorHeld,
	type CursorScope,
	focusHeld,
	formatRange,
	heldIndices,
	heldWindow,
	heldOrdinal,
	IdCursor,
	isDismissKey,
	isOpenKey,
	isShiftTab,
	navIntent,
	wheelDelta,
} from "./cursor.ts";
import { clip } from "./fit.ts";
import { type DetailContents, type DetailSource, paneText, paneTextWidth } from "./detail-pane.ts";
import type { EmptyState } from "./rows.ts";
import { LinePane } from "./line-pane.ts";

export type { DetailContents, DetailSource } from "./detail-pane.ts";
import { paint, type TuiRole } from "./tokens.ts";
import { type PressRun, type Verb } from "./verbs.ts";

/** Rows the body shows when the terminal height is unknown. */
const SCREEN_DEFAULT_ROWS = 14;

export interface DockListScreenOptions {
	theme: Theme;
	/** The header rule's label, and the pane's title when the opened row supplies none. */
	title: string;
	detailTitle: string;
	/** The line a screen shows when it holds no row, and when its pane holds no line. */
	emptyList: string;
	emptyDetail: string;
	requestRender(): void;
	onClose(): void;
	/** The terminal height source, for the visible-row count. */
	viewportRowsSource?: ViewportRowsSource;
	/**
	 * Body rows when the terminal height is unknown: the screen own number, because a timeline and a
	 * plan list disagree about how tall they are by default.
	 */
	fallback?: number;
	/** Rows the body keeps even when the place holds fewer, so `Tab` cannot resize the frame. */
	minRows?: number | (() => number);
}

/**
 * One docked list screen. Subclass it and implement the vocabulary hooks; the frame, the keys, the
 * field, the pane, the place memory and the strip are shared, and every optional member defaults to
 * what a plain list wants: no pollable pane, a pane fixed at open, no verb inside it.
 */
export abstract class DockListScreen<T> implements Component {
	/** Focus anchored to a row id; the list is re-sorted from live state each render. */
	protected readonly cursor = new IdCursor();
	/** The open detail pane. */
	protected readonly pane = new LinePane();
	private mode: "list" | "detail" = "list";
	/** The place this screen asks its questions. `protected` so a screen can hand in its own editor. */
	protected readonly field = new Field(() => this.options.requestRender());
	private feedback: string | undefined;
	/** The ink the feedback line wears; `meta` until a screen names a louder one. */
	private feedbackRole: TuiRole = "meta";
	private detailFacts: (() => readonly string[]) | undefined;
	/** Prose body for the open pane, wrapped to the width it is rendered at. */
	private detailText: string | undefined;
	private detailWrap: { width: number; lines: string[] } | undefined;

	constructor(protected readonly options: DockListScreenOptions) {}

	/** The rows to show, already ordered. Re-read on every render. */
	protected abstract rows(): readonly T[];
	/** A row's stable id, for the cursor and the pane. */
	protected abstract idOf(row: T): string;
	/** One list line for `row`, or several when the row declares a fold. */
	protected abstract rowLine(row: T, width: number, selected: boolean): string | readonly string[];
	/** The focus block under the list: one footnote per line about the focused row, in its width. */
	protected abstract detailBlock(row: T, width: number): readonly (string | ScreenHint)[];
	/** The places this screen offers, and the one on screen — the strip, and the only way to draw one.
	 * Absent means one scope, and `summaryCells` is then the summary row. */
	protected strip(): { places: readonly TabPlace<string>[]; active: string } | undefined {
		return undefined;
	}
	/** The summary cells, for a screen with no places: derived from its rows and joined by the base. */
	protected summaryCells(_rows: readonly T[]): readonly string[] {
		return [];
	}
	/** Footer hints while listing. */
	/** Footer hints while listing, with the row under the cursor when there is one: a hint that acts
	 * on the focused row must not be offered without one, nor for a row the verb would refuse. */
	protected abstract listHints(rows: readonly T[], focused?: T): ScreenHint[];
	/** Footer hints while reading a detail pane. */
	protected abstract detailHints(row: T | undefined): ScreenHint[];
	/** What to open for `row`, fetched fresh. */
	protected abstract detailFor(row: T): DetailContents;
	/** The lines to refresh an already-open pane with; omit when nothing polls it. */
	protected detailById?(id: string): DetailSource | undefined;
	/** Whether the open pane must re-read its source on every frame. */
	protected liveDetail(): boolean {
		return false;
	}
	/** A verb inside the open pane; returns whether it consumed the key. */
	protected handleDetailVerb?(key: string, row: T): boolean;
	/** A list-mode verb other than navigation, open, and close. */
	protected abstract handleVerb(key: string, focused: T | undefined): void;
	/** Whether a row can hold the cursor: a heading, drawn to be read, answers false and is stepped over. */
	protected selectable(_row: T): boolean {
		return true;
	}
	/** A row's own door, asked before the base opens its pane: `true` when the screen took the press. */
	protected onEnter(_row: T): boolean {
		return false;
	}

	/**
	 * The screen's own row-level mode taking every key, before navigation and before the close key: a
	 * caret inside a row belongs to the row, so nothing else may see the key first.
	 */
	protected onKey(_data: string): boolean {
		return false;
	}

	/** `Tab`/`Shift+Tab` for a screen whose list is one of several scopes; `true` when it took the key. */
	protected onTab?(delta: number): boolean;

	/** Paint through the theme. */
	protected get theme(): Theme {
		return this.options.theme;
	}

	/**
	 * The row under the cursor, if any. Not named `focused`: Pi's `Focusable` check is `"focused" in
	 * component`, so a read-only accessor under that name is assigned the flag and throws on the way
	 * back. This screen paints its own marker and needs no hardware cursor.
	 */
	protected get focusedRow(): T | undefined {
		return this.focusedIn(this.scope());
	}

	/** The row whose pane is open, while it is still in the list. */
	protected get detailRow(): T | undefined {
		return this.detailRowFrom(this.rows());
	}

	/** Ask for a y/N confirmation before `accept` runs. */
	protected confirm(prompt: string, accept: () => void): void {
		this.field.ask(prompt, accept);
	}

	/** Ask for one line of text before `submit` runs, in the footer; the screen owns what that means. */
	protected compose(prompt: string, submit: (text: string) => void): void {
		this.field.askLine(prompt, submit);
	}

	/** The header rule's label; a screen with places overrides it so the rule names what is on screen. */
	protected headerLabel(): string {
		return this.options.title;
	}

	/** The empty-list line, and the door its rows come from when the screen names one. */
	protected emptyLabel(): string | EmptyState {
		return this.options.emptyList;
	}

	protected attention(): ScreenHint[] {
		return [];
	}

	/**
	 * Rows a screen places itself between the chrome and the body, built at the width they
	 * are drawn at. Absent means none, which is every list screen's ordinary frame.
	 */
	protected leadLines(_width: number): readonly string[] {
		return [];
	}

	/** Show one line of feedback in place of the hints, in the ink the screen names. */
	notify(text: string, role: TuiRole = "meta"): void {
		this.feedback = text;
		this.feedbackRole = role;
		this.options.requestRender();
	}

	/** Re-clamp the focus after a mutation removed the selected row. */
	protected resort(): void {
		anchorHeld(this.scope(), this.cursor);
		this.options.requestRender();
	}

	/** The row each place returns to, so a switch is a place kept rather than a list re-entered. */
	private readonly placeRows = new Map<string, string>();

	/** The place on screen, as the strip names it: the key the cursor's memory files rows under. */
	protected placeKey(): string {
		return this.strip()?.active ?? "";
	}

	/** File the focused row under the place being left, so coming back is coming back to it. */
	protected filePlace(): void {
		const row = this.focusedRow;
		if (row !== undefined) this.placeRows.set(this.placeKey(), this.idOf(row));
	}

	/**
	 * Restore the row filed for the place now on screen; a place never visited opens on its first row,
	 * because the row last left may be one this place holds too.
	 */
	protected restorePlace(): void {
		this.cursor.id = this.placeRows.get(this.placeKey());
	}

	/**
	 * Press one key against a table: say why not, ask first, ask for a line, or run it.
	 *
	 * The five shapes a verb answers with are the base's business because every docked screen asks
	 * them the same way — `ask` goes through {@link confirm}, `compose` through {@link compose}, and
	 * either answer runs through {@link runVerb}, so a verb's sentence always lands in the footer's
	 * one line. Answers whether the key was this table's at all.
	 *
	 * The table is `lib/surface/tui/verbs.ts`'s, and it carries the rows: a screen hands over its own and
	 * never a key list, which is what makes a hint and a press one decision.
	 */
	protected pressVerb<Row, Ctx>(
		verbs: readonly Verb<Row, Ctx>[],
		key: string,
		row: Row | undefined,
		ctx: Ctx,
	): boolean {
		const verb = verbs.find((candidate) => candidate.key === key);
		if (verb === undefined) return false;
		const pressed = verb.press(row, ctx);
		switch (pressed.kind) {
			case "none":
				return false;
			case "say":
				// A screen's own line goes to a terminal, where the source's markdown mark would print as
				// itself: the command it names keeps its spelling and loses only the backticks.
				this.notify(plainDoor(pressed.text));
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
	protected runVerb(run: PressRun): void {
		void run()
			.then((line) => this.notify(line))
			.catch((error) => this.notify(messageOf(error), "bad"));
	}

	invalidate(): void {}

	/** Replace the open detail pane's contents. */
	setDetail(contents: DetailContents): void {
		// Facts stay with the pane unless the update supplies its own, so a poll cannot drop them; `text`
		// belongs to the row that opened the pane, so an update replaces the prose or settles onto lines.
		if (contents.facts) this.detailFacts = contents.facts;
		// `text` and `tail` belong to the row that opened the pane; an update either
		// replaces the prose or settles the pane back onto a line buffer.
		if (contents.text !== undefined || contents.lines !== undefined) {
			this.detailText = contents.text;
			this.detailWrap = undefined;
		}
		// `pane.update` ignores an undefined subtitle, so the same call preserves an earlier one.
		const changed = this.pane.update({
			title: contents.title,
			lines: contents.lines,
			more: contents.more,
			subtitle: contents.subtitle,
		});
		if (changed) this.options.requestRender();
	}

	/** The row id whose detail is open, or undefined in list mode. */
	currentDetailId(): string | undefined {
		return this.mode === "detail" && this.pane.id ? this.pane.id : undefined;
	}

	/** Re-read the open detail pane, so a poll cannot show stale lines. */
	refreshDetail(id: string): void {
		if (this.detailText !== undefined) return;
		const source = this.detailById?.(id);
		if (source && this.pane.update({ lines: source.lines, more: source.more })) this.options.requestRender();
	}

	handleInput(data: string): void {
		// One question at a time, and it owns the keyboard: the field says whether it took the key.
		const asked = this.field.handle(data);
		if (asked === "accepted") {
			// The answer may have removed the row the cursor was on, so the screen clamps it.
			anchorHeld(this.scope(), this.cursor);
			this.options.requestRender();
			return;
		}
		if (asked === "consumed") return;
		// Any key that reaches the screen dismisses a prior notice, so it does not linger in either mode.
		if (this.feedback !== undefined) {
			this.feedback = undefined;
			this.options.requestRender();
		}
		// A screen's own row-level mode claims the key before navigation and before `Esc`.
		if (this.onKey(data)) return;
		if (this.mode === "list") this.handleListKey(data);
		else this.handleDetailKey(data);
	}

	/** Wheel scrolling moves the selection, or scrolls the open pane. */
	handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
		const delta = wheelDelta(event);
		if (delta === undefined) return undefined;
		if (this.field.pending) return { handled: true };
		if (this.mode === "list") {
			this.select(heldOrdinal(this.scope(), this.cursor) + delta);
		} else {
			this.pane.setScroll(this.pane.scroll + delta);
			this.options.requestRender();
		}
		return { handled: true };
	}

	/** A snapshot of the list as the cursor sees it; one read per render. */
	private scopeOf(rows: readonly T[]): CursorScope<T> {
		return { rows, key: (row) => this.idOf(row), holds: (row) => this.selectable(row) };
	}

	/** The list as the cursor sees it, read fresh for a key or verb. */
	private scope(): CursorScope<T> {
		return this.scopeOf(this.rows());
	}

	/** The held row under the cursor within a scope snapshot. */
	private focusedIn(scope: CursorScope<T>): T | undefined {
		const held = heldIndices(scope);
		const at = held.indexOf(this.cursor.indexOf(scope.rows, scope.key));
		return scope.rows[held[at < 0 ? 0 : at]];
	}

	/** The row the open pane belongs to within a rows snapshot. */
	private detailRowFrom(rows: readonly T[]): T | undefined {
		const id = this.pane.id;
		if (!id) return undefined;
		return rows.find((row) => this.idOf(row) === id);
	}

	/** Focus the row at `ordinal`, counted among the rows the cursor may hold. */
	private select(ordinal: number): void {
		focusHeld(this.scope(), this.cursor, ordinal);
		this.options.requestRender();
	}

	private openDetail(): void {
		const row = this.focusedRow;
		if (!row) return;
		const contents = this.detailFor(row);
		this.mode = "detail";
		this.detailFacts = contents.facts;
		this.detailText = contents.text;
		this.detailWrap = undefined;
		this.pane.open(
			this.idOf(row),
			{
				title: contents.title,
				lines: contents.text === undefined ? (contents.lines ?? []) : [],
				more: contents.more,
				subtitle: contents.subtitle,
			},
			contents.tail ?? true,
		);
		this.options.requestRender();
	}

	/** Leave detail mode and drop everything that belonged to the open row. */
	private closeDetail(): void {
		this.mode = "list";
		this.pane.close();
		this.detailFacts = undefined;
		this.detailText = undefined;
		this.detailWrap = undefined;
	}

	private handleListKey(data: string): void {
		if (isDismissKey(data)) {
			this.options.onClose();
			return;
		}
		// A key can arrive before the first render, when nothing has anchored the cursor yet: navigation
		// starts at the first row, exactly as it does once the screen has been drawn.
		if (this.cursor.id === undefined) anchorHeld(this.scope(), this.cursor);
		const at = heldOrdinal(this.scope(), this.cursor);
		switch (navIntent(data)) {
			case "up":
				this.select(at - 1);
				return;
			case "down":
				this.select(at + 1);
				return;
			case "pageUp":
				this.select(at - this.cursor.visible);
				return;
			case "pageDown":
				this.select(at + this.cursor.visible);
				return;
			case "home":
				this.select(0);
				return;
			case "end":
				// Past every count: `focusHeld` clamps, so the last row a person may hold is what it lands on.
				this.select(heldIndices(this.scope()).length);
				return;
		}
		if (isOpenKey(data)) {
			const row = this.focusedRow;
			if (row !== undefined && this.onEnter(row)) return;
			this.openDetail();
			return;
		}
		const lane = matchesKey(data, Key.tab) ? 1 : isShiftTab(data) ? -1 : 0;
		if (lane !== 0 && this.onTab?.(lane) === true) return;
		this.handleVerb(data, this.focusedRow);
	}

	private handleDetailKey(data: string): void {
		// A detail layer closes the pane and not the screen, so it is not a screen whose whole state is on
		// it: it keeps its own two ways back, and `q` with them because a reader will try it.
		if (isDismissKey(data) || matchesKey(data, Key.backspace)) {
			this.closeDetail();
			this.options.requestRender();
			return;
		}
		const row = this.detailRow;
		// The verb owns its repaint: it may change state the host already watches.
		if (row !== undefined && this.handleDetailVerb?.(data, row) === true) return;
		// `Tab` rings the places from the pane as well as from the list: the row being read is filed
		// against the place being left, and the place that lands has no reason to hold it — so the pane
		// closes and the reader gets that place's list, which is the only honest thing to show.
		const lane = matchesKey(data, Key.tab) ? 1 : isShiftTab(data) ? -1 : 0;
		if (lane !== 0 && this.onTab?.(lane) === true) {
			this.closeDetail();
			this.options.requestRender();
			return;
		}
		// The row's own door is the same one the list presses, so an ask can be answered from its pane
		// as well as from the row it sits on.
		if (row !== undefined && isOpenKey(data) && this.onEnter(row)) return;
		if (this.pane.handleKey(data)) this.options.requestRender();
	}

	/** The footer: an open question, one line of feedback, or the hints. */
	private footer(width: number, hints: ScreenHint[]): string {
		const asked = this.field.line(this.theme, width);
		if (asked !== undefined) return asked;
		if (this.feedback) return clip(`  ${paint(this.theme, this.feedbackRole, this.feedback)}`, width);
		return screenHint(this.theme, width, hints);
	}

	render(width: number): string[] {
		const w = Math.max(1, width);
		return this.mode === "detail" ? this.renderDetail(w) : this.renderList(w);
	}

	/**
	 * Place a screen, let its window settle on the room the walk left, and re-place once
	 * when the window moved: the rows the walk priced are not the rows the cursor needs.
	 * `settle` updates the cursor or pane and answers the `from` its window landed on.
	 */
	private draw<Row, Lead>(
		screen: Screen<Row, Lead>,
		at: { theme: Theme; width: number; height?: ViewportRowsSource },
		settle: (room: number) => number,
	): string[] {
		let placed = placeScreen(screen, at);
		const from = settle(placed.room);
		if (from !== placed.from) {
			screen.body.from = from;
			placed = placeScreen(screen, at);
		}
		return placed.lines;
	}

	private renderList(w: number): string[] {
		const rows = this.rows();
		const scope = this.scopeOf(rows);
		// A window nobody has measured yet holds everything, so the first frame cannot scroll past a
		// row: a heading above the first selectable row is drawn with it rather than left above the fold.
		if (this.cursor.id === undefined) this.cursor.visible = Math.max(1, rows.length);
		anchorHeld(scope, this.cursor);
		const index = this.cursor.indexOf(rows, scope.key);
		this.cursor.ensureVisible(index);
		const focused = this.focusedIn(scope);
		const block = focused ? this.detailBlock(focused, w) : [];
		const strip = this.strip();
		const lead = this.leadLines(w);
		const screen: Screen<T, string> = {
			title: this.headerLabel(),
			attention: this.attention(),
			// One row, one author: a screen with places hands them, and one without hands its cells.
			...(strip === undefined ? { summary: this.summaryCells(rows) } : { strip }),
			...(lead.length > 0 ? { lead: { rows: lead, line: (line: string) => line } } : {}),
			body: {
				rows,
				line: (row, width, selected) => this.rowLine(row, width, selected),
				selected: index,
				from: this.cursor.scroll,
				empty: this.emptyLabel(),
				minRows: typeof this.options.minRows === "function" ? this.options.minRows() : this.options.minRows,
			},
			detail: block.map((line) =>
				typeof line === "string"
					? clip(`  ${paint(this.theme, "meta", line)}`, w)
					: clip(`  ${paint(this.theme, line.color ?? "meta", line.text)}`, w),
			),
			hint: this.footer(w, this.listHints(rows, focused)),
			range: (from, shown) => {
				// The range counts rows a key can land on, so a heading is not one of them.
				const at = heldWindow(scope, { start: from, end: from + shown });
				return at.start > 0 || at.end < at.total ? formatRange(this.theme, w, at) : undefined;
			},
			fallback: this.options.fallback ?? SCREEN_DEFAULT_ROWS,
		};
		const at = { theme: this.theme, width: w, height: this.options.viewportRowsSource };
		// The cursor's window is the room the body had, not the entries it happened to draw: a place
		// whose first row is a heading draws two entries for three rows, and a window measured on
		// those left the heading above the fold on the next frame.
		const lines = this.draw(screen, at, (room) => {
			this.cursor.visible = room;
			this.cursor.ensureVisible(index);
			return this.cursor.scroll;
		});
		anchorHeld(scope, this.cursor);
		return lines;
	}

	private renderDetail(w: number): string[] {
		const rows = this.rows();
		this.syncDetail(rows);
		// A live pane whose row is gone has already closed itself: draw the list.
		if (this.mode !== "detail") return this.renderList(w);
		this.syncText(w);
		const facts = this.detailFacts ? this.detailFacts() : [];
		const paneLines = this.pane.lines;
		const indented = (text: string, width: number): string => clip(`  ${text}`, width);
		const led = (text: string, width: number): string => clip(text, width);
		const screen: Screen<string> = {
			title: this.pane.title(this.options.detailTitle),
			summary: [paint(this.theme, "faint", this.pane.subtitleLine())],
			// The facts and their blank are the lead: the frame counts them, so a pane does not have to
			// leave their rows out of its own body to keep the terminal from overflowing.
			lead: { rows: facts.length > 0 ? [...facts, ""] : [], line: led },
			body: { rows: paneLines, line: indented, from: this.pane.scroll, empty: this.options.emptyDetail },
			hint: this.footer(w, this.detailHints(this.detailRowFrom(rows))),
			range: (from, shown) =>
				from > 0 || from + shown < paneLines.length
					? formatRange(this.theme, w, { start: from, end: from + shown, total: paneLines.length, label: "line" })
					: undefined,
			fallback: this.options.fallback ?? SCREEN_DEFAULT_ROWS,
		};
		const at = { theme: this.theme, width: w, height: this.options.viewportRowsSource };
		return this.draw(screen, at, (room) => {
			this.pane.fit(room);
			return this.pane.scroll;
		});
	}

	/** Re-read a live pane inside a render: a source that disappeared closes it. Prose is `syncText`'s. */
	private syncDetail(rows: readonly T[]): void {
		if (!this.liveDetail()) return;
		const id = this.pane.id;
		if (!id) return;
		const row = rows.find((entry) => this.idOf(entry) === id);
		const source = this.detailById?.(id);
		if (!row || !source) {
			this.closeDetail();
			return;
		}
		// Facts and subtitle are derived from the row and re-derived here: a run that finishes under an
		// open pane must stop saying `running` with a growing duration.
		const contents = this.detailFor(row);
		this.detailFacts = contents.facts;
		this.pane.update({ subtitle: contents.subtitle });
		if (this.detailText === undefined) this.pane.update({ lines: source.lines, more: source.more });
	}

	/**
	 * Wrap a prose body to the width the pane renders at, once per width: the one source a resize reaches.
	 */
	private syncText(width: number): void {
		if (this.detailText === undefined) return;
		const inner = paneTextWidth(width);
		if (this.detailWrap?.width === inner) return;
		const lines = paneText(this.detailText, width);
		this.detailWrap = { width: inner, lines };
		this.pane.update({ lines });
	}
}
