/**
 * The two-mode docked list screen: a selectable list with a focus pane, and a
 * scrollable detail pane over one row.
 *
 * Every live list in this package has the same body: `/jobs`, `/watchers`, the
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
import { wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { frameRows, screenFrame, screenHint, type ScreenHint, type ViewportRowsSource } from "./frame.ts";
import { messageOf } from "../core/errors.ts";
import { ComposeState } from "./compose.ts";
import { ConfirmState } from "./confirm.ts";
import { formatRange, IdCursor, isCloseKey, navIntent, wheelDelta } from "./cursor.ts";
import { BODY_INDENT, cells, clip } from "./fit.ts";
import { SEPARATORS } from "./glyphs.ts";
import { LinePane } from "./line-pane.ts";
import { emptyState } from "./rows.ts";
import { paint } from "./tokens.ts";
import { type PressRun, type Verb } from "./verbs.ts";

/** Rows the body shows when the terminal height is unknown. */
const SCREEN_DEFAULT_ROWS = 14;

/** What a detail pane shows: its title, lines, and the one-line subtitle. */
export interface DetailContents {
	/** Pane title, e.g. `j1 build`. */
	title: string;
	/** The body lines, already sanitized by the caller. Omit for a `text` pane. */
	lines?: string[];
	/**
	 * Prose body, built once at open and wrapped to the render width on every
	 * frame. Takes precedence over `lines`. A resize re-wraps; a blank line in the
	 * source stays a blank line in the pane.
	 */
	text?: string;
	/** More lines exist above the ones supplied. */
	more?: boolean;
	/** Subtitle under the title, e.g. the log file path. */
	subtitle?: string;
	/**
	 * Whether the pane follows its tail. Default true, which is a log's behavior;
	 * false opens a prose or list pane at the top and never says `following`.
	 */
	tail?: boolean;
	/**
	 * Rows above the scrollable body that depend on the width: key/value facts,
	 * a legend, a divider. Read fresh every frame with the live width and already
	 * painted by the subclass, because the body's lines are built once at open and
	 * would keep the width they were built at. Counted against the pane's height.
	 */
	facts?: (width: number) => string[];
}

/** What the pane can be refreshed from: the lines for one row id. */
export interface DetailSource {
	lines: string[];
	more?: boolean;
}

export interface DockListScreenOptions {
	theme: Theme;
	/** The header rule's label. */
	title: string;
	/** The detail pane's title when the opened row supplies none. */
	detailTitle: string;
	/** Empty-list line. */
	emptyList: string;
	/** Empty-detail line. */
	emptyDetail: string;
	/** Ask the host to repaint. */
	requestRender(): void;
	/** Close the screen. */
	onClose(): void;
	/** The terminal height source, for the visible-row count. */
	viewportRowsSource?: ViewportRowsSource;
}

/**
 * One docked list screen. Subclass it and implement the vocabulary hooks; the
 * frame, the keys, the confirm layer, and the pane lifecycle are shared.
 *
 * `/jobs`, `/watchers`, `/sessions`, and `/worktree` are the subclasses. The optional
 * members are for a screen that needs more than the basic shape, and default to
 * the behavior a plain list wants: no pollable pane (`detailById`), a pane whose
 * lines are fixed at open (`liveDetail`), and no verb inside the pane
 * (`handleDetailVerb`).
 */
export abstract class DockListScreen<T> implements Component {
	/** Focus anchored to a row id; the list is re-sorted from live state each render. */
	protected readonly cursor = new IdCursor();
	/** The open detail pane. */
	protected readonly pane = new LinePane();
	private mode: "list" | "detail" = "list";
	private readonly confirmState = new ConfirmState();
	private readonly composeState = new ComposeState();
	private feedback: string | undefined;
	private detailFacts: ((width: number) => string[]) | undefined;
	/** Prose body for the open pane, wrapped to the width it is rendered at. */
	private detailText: string | undefined;
	private detailWrap: { width: number; lines: string[] } | undefined;

	constructor(protected readonly options: DockListScreenOptions) {}

	/** The rows to show, already ordered. Re-read on every render. */
	protected abstract rows(): readonly T[];
	/** A row's stable id, for the cursor and the pane. */
	protected abstract idOf(row: T): string;
	/** One list line for `row`. */
	protected abstract rowLine(row: T, width: number, selected: boolean): string;
	/** The focus block under the list: one entry per line, unpainted. */
	protected abstract detailBlock(row: T): string[];
	/** The summary cells, painted by the subclass and joined by the base. */
	protected abstract summaryCells(rows: readonly T[]): string[];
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
	/**
	 * Whether a row can hold the cursor. A heading — a row drawn to be read, never acted on — answers
	 * false, and every move, page and clamp steps over it, so the marker never lands on a word that is
	 * not a row and no key is offered for one.
	 */
	protected selectable(_row: T): boolean {
		return true;
	}
	/**
	 * A row's own door, asked before the base opens its pane: `true` when the screen took the press.
	 * An ask opens its answer rather than a pane, and says so here rather than growing a second key.
	 */
	protected onEnter(_row: T): boolean {
		return false;
	}

	/** Paint through the theme. */
	protected get theme(): Theme {
		return this.options.theme;
	}

	/**
	 * The row under the cursor, if any.
	 *
	 * Not named `focused`: Pi's `Focusable` check is `"focused" in component`, and a
	 * component that answers it is handed the focus flag by assignment
	 * (`component.focused = true`). A read-only accessor under that name throws a
	 * `TypeError` on the way back to the editor and takes the process with it. This
	 * screen paints its own selection marker and needs no hardware cursor.
	 */
	protected get focusedRow(): T | undefined {
		const rows = this.rows();
		const holds = this.holds(rows);
		if (holds.length === 0) return undefined;
		const at = holds.indexOf(this.cursor.indexOf(rows, (row) => this.idOf(row)));
		return rows[holds[at < 0 ? 0 : at]];
	}

	/** The row whose pane is open, while it is still in the list. */
	protected get detailRow(): T | undefined {
		const id = this.pane.id;
		if (!id) return undefined;
		return this.rows().find((row) => this.idOf(row) === id);
	}

	/** Ask for a y/N confirmation before `accept` runs. */
	protected confirm(prompt: string, accept: () => void): void {
		this.confirmState.ask(prompt, accept);
		this.options.requestRender();
	}

	/**
	 * Ask for one line of text before `submit` runs, in the footer.
	 *
	 * The screen owns what submitting does, so the request carries no type and no payload: a verb
	 * hands over a closure, exactly as {@link confirm} does. The field is a mode — every key is
	 * claimed while it is open — so what a person types can never reach the list underneath.
	 */
	protected compose(prompt: string, submit: (text: string) => void): void {
		this.composeState.ask({ prompt, submit });
		this.options.requestRender();
	}

	/**
	 * The header rule's label. A screen whose list is one of several scopes
	 * overrides it, so the rule names what is on screen.
	 */
	protected headerLabel(): string {
		return this.options.title;
	}

	/** The empty-list line; a screen whose scopes differ overrides it. */
	protected emptyLabel(): string {
		return this.options.emptyList;
	}

	/** Show one line of feedback in place of the hints. */
	protected notify(text: string): void {
		this.feedback = text;
		this.options.requestRender();
	}

	/** Re-clamp the focus after a mutation removed the selected row. */
	protected resort(): void {
		this.anchor(this.rows());
		this.options.requestRender();
	}

	/**
	 * Press one key against a table: say why not, ask first, ask for a line, or run it.
	 *
	 * The five shapes a verb answers with are the base's business because every docked screen asks
	 * them the same way — `ask` goes through {@link confirm}, `compose` through {@link compose}, and
	 * either answer runs through {@link runVerb}, so a verb's sentence always lands in the footer's
	 * one line. Answers whether the key was this table's at all.
	 *
	 * The table is `lib/tui/verbs.ts`'s, and it carries the rows: a screen hands over its own and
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
	protected runVerb(run: PressRun): void {
		void run()
			.then((line) => this.notify(line))
			.catch((error) => this.notify(messageOf(error)));
	}

	invalidate(): void {}

	/** Replace the open detail pane's contents. */
	setDetail(contents: DetailContents): void {
		// Facts stay with the pane unless this update supplies its own, so a poll that
		// only refreshes the body cannot drop the facts the row opened with.
		if (contents.facts) this.detailFacts = contents.facts;
		// `text` and `tail` belong to the row that opened the pane; an update either
		// replaces the prose or settles the pane back onto a line buffer.
		if (contents.text !== undefined || contents.lines !== undefined) {
			this.detailText = contents.text;
			this.detailWrap = undefined;
		}
		const changed =
			contents.subtitle === undefined
				? this.pane.update({ title: contents.title, lines: contents.lines, more: contents.more })
				: this.pane.update({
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
		if (this.composeState.pending) {
			this.composeState.resolve(data);
			this.options.requestRender();
			return;
		}
		if (this.confirmState.pending) {
			this.handleConfirmKey(data);
			return;
		}
		if (this.mode === "list") this.handleListKey(data);
		else this.handleDetailKey(data);
	}

	/** Wheel scrolling moves the selection, or scrolls the open pane. */
	handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
		const delta = wheelDelta(event);
		if (delta === undefined) return undefined;
		if (this.confirmState.pending || this.composeState.pending) return { handled: true };
		if (this.mode === "list") {
			this.select(this.ordinal(this.rows()) + delta);
		} else {
			this.pane.setScroll(this.pane.scroll + delta);
			this.options.requestRender();
		}
		return { handled: true };
	}

	/** The indices of the rows the cursor may hold: every row but a heading. */
	private holds(rows: readonly T[]): number[] {
		return rows.flatMap((row, index) => (this.selectable(row) ? [index] : []));
	}

	/** The focused row's ordinal among the rows the cursor may hold; 0 when it holds none. */
	private ordinal(rows: readonly T[]): number {
		const at = this.holds(rows).indexOf(this.cursor.indexOf(rows, (row) => this.idOf(row)));
		return at < 0 ? 0 : at;
	}

	/**
	 * Keep the anchor on a row the cursor may hold. A live re-sort can leave the anchor on a heading —
	 * a list whose first row is one anchors there before the first move — so the marker steps to the
	 * next row it is allowed to hold rather than drawing itself beside a word no key acts on.
	 */
	private anchor(rows: readonly T[]): void {
		this.cursor.clamp(rows, (row) => this.idOf(row));
		const holds = this.holds(rows);
		if (holds.length === 0) return;
		const index = this.cursor.indexOf(rows, (row) => this.idOf(row));
		if (holds.includes(index)) return;
		const target = rows[holds.find((candidate) => candidate > index) ?? holds[holds.length - 1] ?? -1];
		if (target !== undefined) this.cursor.id = this.idOf(target);
	}

	/** Focus the selectable row at `ordinal`, counted among the rows the cursor may hold. */
	private select(ordinal: number): void {
		const rows = this.rows();
		const holds = this.holds(rows);
		const target = holds[Math.min(Math.max(0, ordinal), holds.length - 1)];
		if (target === undefined) return;
		this.cursor.select(rows, (row) => this.idOf(row), target);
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
		if (isCloseKey(data) || data === "q") {
			this.options.onClose();
			return;
		}
		// Any other key dismisses a prior notice, so it does not linger.
		if (this.feedback !== undefined) {
			this.feedback = undefined;
			this.options.requestRender();
		}
		const rows = this.rows();
		const at = this.ordinal(rows);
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
				this.select(this.holds(rows).length - 1);
				return;
		}
		if (matchesKey(data, Key.enter) || data === "l") {
			const row = this.focusedRow;
			if (row !== undefined && this.onEnter(row)) return;
			this.openDetail();
			return;
		}
		this.handleVerb(data, this.focusedRow);
	}

	private handleConfirmKey(data: string): void {
		const outcome = this.confirmState.resolve(data);
		if (!outcome) return;
		if (outcome === "accept") this.anchor(this.rows());
		this.options.requestRender();
	}

	private handleDetailKey(data: string): void {
		if (matchesKey(data, Key.escape) || matchesKey(data, Key.backspace) || data === "q") {
			this.closeDetail();
			this.options.requestRender();
			return;
		}
		const row = this.detailRow;
		// The verb owns its repaint: it may change state the host already watches.
		if (row !== undefined && this.handleDetailVerb?.(data, row) === true) return;
		// The row's own door is the same one the list presses, so an ask can be answered from its pane
		// as well as from the row it sits on.
		if (row !== undefined && (matchesKey(data, Key.enter) || data === "l") && this.onEnter(row)) return;
		if (this.pane.handleKey(data)) this.options.requestRender();
	}

	/** The footer: an open field, a pending confirmation, one line of feedback, or the hints. */
	private footer(width: number, hints: ScreenHint[]): string {
		if (this.composeState.pending) return clip(`  ${this.composeState.render(Math.max(1, width - 2))}`, width);
		const pending = this.confirmState.pending;
		if (pending) return clip(`  ${paint(this.theme, "warn", pending.prompt)}`, width);
		if (this.feedback) return clip(`  ${paint(this.theme, "meta", this.feedback)}`, width);
		return screenHint(this.theme, width, hints);
	}

	private summary(rows: readonly T[], width: number): string {
		const separator = paint(this.theme, "meta", SEPARATORS.item);
		const dropped = paint(this.theme, "meta", "…");
		return clip(
			`  ${cells(this.summaryCells(rows), Math.max(1, width - 2), { align: "drop", separator, overflow: dropped })}`,
			width,
		);
	}

	render(width: number): string[] {
		const w = Math.max(1, width);
		return this.mode === "detail" ? this.renderDetail(w) : this.renderList(w);
	}

	private renderList(w: number): string[] {
		const rows = this.rows();
		const id = (row: T): string => this.idOf(row);
		this.anchor(rows);
		const focused = this.focusedRow;
		const block = focused ? this.detailBlock(focused) : [];
		this.cursor.visible = frameRows(
			{ summary: true, detail: block.length },
			this.options.viewportRowsSource,
			rows.length,
			SCREEN_DEFAULT_ROWS,
		);
		this.anchor(rows);
		const index = this.cursor.indexOf(rows, id);
		this.cursor.ensureVisible(index);

		const body: string[] = [];
		let range: string | undefined;
		if (rows.length === 0) {
			body.push(...emptyState(this.theme, w, { label: this.emptyLabel() }));
		} else {
			const end = Math.min(rows.length, this.cursor.scroll + this.cursor.visible);
			for (let i = this.cursor.scroll; i < end; i++) body.push(this.rowLine(rows[i], w, i === index));
			if (this.cursor.scroll > 0 || end < rows.length) {
				range = formatRange(this.theme, w, { start: this.cursor.scroll, end, total: rows.length });
			}
		}

		return screenFrame({
			theme: this.theme,
			width: w,
			title: this.headerLabel(),
			summary: this.summary(rows, w),
			body,
			range,
			detail: block.map((line) => clip(`  ${paint(this.theme, "meta", line)}`, w)),
			hint: this.footer(w, this.listHints(rows, this.focusedRow)),
		}).lines;
	}

	private renderDetail(w: number): string[] {
		this.syncDetail();
		// A live pane whose row is gone has already closed itself: draw the list.
		if (this.mode !== "detail") return this.renderList(w);
		this.syncText(w);
		const facts = this.detailFacts ? this.detailFacts(w) : [];
		// The blank under the facts is the lead's own row, not the body's first: the frame counts the
		// lead it is given, so leaving the blank in the body would spend a row the pane still shows
		// and draw one more line than the terminal holds.
		const lead = facts.length > 0 ? [...facts, ""] : [];
		const visible = frameRows(
			{ summary: true, lead: lead.length },
			this.options.viewportRowsSource,
			this.pane.count,
			SCREEN_DEFAULT_ROWS,
		);
		this.pane.fit(visible);

		const body: string[] = [];
		let range: string | undefined;
		if (this.pane.count === 0) {
			body.push(...emptyState(this.theme, w, { label: this.options.emptyDetail }));
		} else {
			const { start, end } = this.pane.window();
			for (let i = start; i < end; i++) body.push(clip(`  ${this.pane.lines[i]}`, w));
			if (start > 0 || end < this.pane.count) {
				range = formatRange(this.theme, w, { start, end, total: this.pane.count, label: "line" });
			}
		}

		return screenFrame({
			theme: this.theme,
			width: w,
			title: this.pane.title(this.options.detailTitle),
			summary: clip(`  ${paint(this.theme, "faint", this.pane.subtitleLine())}`, w),
			lead,
			body,
			range,
			hint: this.footer(w, this.detailHints(this.detailRow)),
		}).lines;
	}

	/**
	 * Re-read a live pane in place. This runs inside a render, so it must not ask
	 * for another frame; a source that disappeared closes the pane instead of
	 * showing lines the list no longer has a row for. A prose pane is skipped here:
	 * `syncText` owns its lines, and this still closes it when the row is gone.
	 */
	private syncDetail(): void {
		if (!this.liveDetail()) return;
		const id = this.pane.id;
		if (!id) return;
		const row = this.rows().find((entry) => this.idOf(entry) === id);
		const source = this.detailById?.(id);
		if (!row || !source) {
			this.closeDetail();
			return;
		}
		// Facts and subtitle are derived from the row, so they are re-derived here: a run that
		// finishes under an open pane must stop saying `running` with a growing duration.
		const contents = this.detailFor(row);
		this.detailFacts = contents.facts;
		this.pane.update({ subtitle: contents.subtitle });
		if (this.detailText === undefined) this.pane.update({ lines: source.lines, more: source.more });
	}

	/**
	 * Wrap a prose body to the width the pane actually renders at, once per width.
	 * The pane's body lines are built at open, so this is the one source that can
	 * follow a resize.
	 */
	private syncText(width: number): void {
		if (this.detailText === undefined) return;
		const inner = Math.max(1, width - BODY_INDENT);
		if (this.detailWrap?.width === inner) return;
		const lines = this.detailText.split("\n").flatMap((line) => (line === "" ? [""] : wrapTextWithAnsi(line, inner)));
		this.detailWrap = { width: inner, lines };
		this.pane.update({ lines });
	}
}
