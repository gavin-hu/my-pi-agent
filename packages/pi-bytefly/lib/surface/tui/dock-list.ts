/**
 * The docked list screen core: the frame, the cursor, the field, the verbs, the place memory
 * and the list keys every docked screen shares.
 *
 * A subclass supplies `rows`, the row line, the detail block, the summary cells, the hints,
 * and what a verb does. The detail layer — the scrollable pane over one row — is
 * `DockListScreen`'s, this class only knows the list and the open key that layer hooks.
 *
 * Value-only: the cursor, field, pending state and place memory live on the instance.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { type Component, Key, matchesKey, type TuiMouseEvent, type TuiMouseEventResult } from "@earendil-works/pi-tui";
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
	heldOrdinal,
	heldWindow,
	IdCursor,
	isDismissKey,
	isOpenKey,
	isShiftTab,
	navIntent,
	wheelDelta,
} from "./cursor.ts";
import { clip } from "./fit.ts";
import type { EmptyState } from "./rows.ts";
import { PlaceMemory } from "./place-memory.ts";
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
 * field, the place memory and the strip are shared, and every optional member defaults to what a
 * plain list wants: no pollable pane, a pane fixed at open, no verb inside it.
 */
export abstract class DockList<T> implements Component {
	/** Focus anchored to a row id; the list is re-sorted from live state each render. */
	protected readonly cursor = new IdCursor();
	/** The place this screen asks its questions. `protected` so a screen can hand in its own editor. */
	protected readonly field = new Field(() => this.options.requestRender());
	private feedback: string | undefined;
	/** The ink the feedback line wears; `meta` until a screen names a louder one. */
	private feedbackRole: TuiRole = "meta";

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
	/** Footer hints while listing, with the row under the cursor when there is one: a hint that acts
	 * on the focused row must not be offered without one, nor for a row the verb would refuse. */
	protected abstract listHints(rows: readonly T[], focused?: T): ScreenHint[];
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
	private readonly placeMemory = new PlaceMemory();

	/** The place on screen, as the strip names it: the key the cursor's memory files rows under. */
	protected placeKey(): string {
		return this.strip()?.active ?? "";
	}

	/** File the focused row under the place being left, so coming back is coming back to it. */
	protected filePlace(): void {
		const row = this.focusedRow;
		if (row !== undefined) this.placeMemory.remember(this.placeKey(), this.idOf(row));
	}

	/**
	 * Restore the row filed for the place now on screen; a place never visited opens on its first row,
	 * because the row last left may be one this place holds too.
	 */
	protected restorePlace(): void {
		this.cursor.id = this.placeMemory.rowFor(this.placeKey());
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
		this.handleKey(data);
	}

	/** Wheel scrolling moves the selection; a detail layer overrides this to scroll its pane. */
	handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
		const delta = wheelDelta(event);
		if (delta === undefined) return undefined;
		if (this.field.pending) return { handled: true };
		this.handleWheel(delta);
		return { handled: true };
	}

	/** Apply one wheel delta to the list. */
	protected handleWheel(delta: number): void {
		this.select(heldOrdinal(this.scope(), this.cursor) + delta);
	}

	/** The list as the cursor sees it: a snapshot of the rows, their key, and where one may sit. */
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

	/** Focus the row at `ordinal`, counted among the rows the cursor may hold. */
	private select(ordinal: number): void {
		focusHeld(this.scope(), this.cursor, ordinal);
		this.options.requestRender();
	}

	/** The list-mode key pass; `DockListScreen` overrides the dispatch when a pane is open. */
	protected handleKey(data: string): void {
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
			if (row !== undefined) this.openDetail(row);
			return;
		}
		const lane = matchesKey(data, Key.tab) ? 1 : isShiftTab(data) ? -1 : 0;
		if (lane !== 0 && this.onTab?.(lane) === true) return;
		this.handleVerb(data, this.focusedRow);
	}

	/** A row's own detail door, hooked by `DockListScreen`; a plain list opens nothing. */
	protected openDetail(_row: T): void {}

	/** The footer: an open question, one line of feedback, or the hints. */
	protected footer(width: number, hints: ScreenHint[]): string {
		const asked = this.field.line(this.theme, width);
		if (asked !== undefined) return asked;
		if (this.feedback) return clip(`  ${paint(this.theme, this.feedbackRole, this.feedback)}`, width);
		return screenHint(this.theme, width, hints);
	}

	/** Body rows when the terminal height is unknown. */
	protected fallbackRows(): number {
		return this.options.fallback ?? SCREEN_DEFAULT_ROWS;
	}

	/**
	 * Place a screen, let its window settle on the room the walk left, and re-place once
	 * when the window moved: the rows the walk priced are not the rows the cursor needs.
	 * `settle` updates the cursor or pane and answers the `from` its window landed on.
	 */
	protected draw<Row, Lead>(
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

	render(width: number): string[] {
		return this.renderList(Math.max(1, width));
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
			fallback: this.fallbackRows(),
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
}
