/**
 * The two-mode docked list screen: a selectable list with a focus pane, and a
 * scrollable detail pane over one row.
 *
 * The list frame, navigation, wheel, confirm layer, verbs, place memory and footer live in
 * `dock-list.ts`. This class adds the detail layer: the pane, its prose re-wrap, live refresh,
 * detail verbs, and the keys and rendering that belong to an open pane.
 *
 * Value-only: the pane and detail state live on the instance.
 */

import { Key, matchesKey } from "@earendil-works/pi-tui";
import type { ScreenHint } from "./frame.ts";
import { type Screen } from "./screen.ts";
import { formatRange, isDismissKey, isOpenKey, isShiftTab } from "./cursor.ts";
import { clip } from "./fit.ts";
import { type DetailContents, type DetailSource, paneText, paneTextWidth } from "./detail-pane.ts";
import { DockList } from "./dock-list.ts";
import { LinePane } from "./line-pane.ts";

export type { DockListScreenOptions } from "./dock-list.ts";
export type { DetailContents, DetailSource } from "./detail-pane.ts";
import { paint } from "./tokens.ts";

/**
 * One docked list screen with an optional detail pane. Subclass it and implement the vocabulary
 * hooks; the list frame, keys, field, place memory and strip come from {@link DockList}, and the
 * detail layer's optional members default to what a plain list wants: no pollable pane, a pane
 * fixed at open, no verb inside it.
 */
export abstract class DockListScreen<T> extends DockList<T> {
	/** The open detail pane. */
	private readonly pane = new LinePane();
	private mode: "list" | "detail" = "list";
	private detailFacts: (() => readonly string[]) | undefined;
	/** Prose body for the open pane, wrapped to the width it is rendered at. */
	private detailText: string | undefined;
	private detailWrap: { width: number; lines: string[] } | undefined;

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

	/** The row whose pane is open, while it is still in the list. */
	protected get detailRow(): T | undefined {
		return this.detailRowFrom(this.rows());
	}

	/** The row the open pane belongs to within a rows snapshot. */
	private detailRowFrom(rows: readonly T[]): T | undefined {
		const id = this.pane.id;
		if (!id) return undefined;
		return rows.find((row) => this.idOf(row) === id);
	}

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

	protected openDetail(row: T): void {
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

	/** Dispatch a key by mode: the list's rules while listing, the pane's while reading. */
	protected handleKey(data: string): void {
		if (this.mode === "list") super.handleKey(data);
		else this.handleDetailKey(data);
	}

	/** Apply one wheel delta to the pane while reading. */
	protected handleWheel(delta: number): void {
		if (this.mode === "list") {
			super.handleWheel(delta);
			return;
		}
		this.pane.setScroll(this.pane.scroll + delta);
		this.options.requestRender();
	}

	private handleDetailKey(data: string): void {
		// A detail layer closes the pane and not the screen, so it is not a screen whose whole state is on
		// it: it keeps its own way back, and `q` with Escape and Ctrl+C because a reader will try it.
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

	render(width: number): string[] {
		const w = Math.max(1, width);
		return this.mode === "detail" ? this.renderDetail(w) : super.render(w);
	}

	private renderDetail(w: number): string[] {
		const rows = this.rows();
		this.syncDetail(rows);
		// A live pane whose row is gone has already closed itself: draw the list.
		if (this.mode !== "detail") return super.render(w);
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
			fallback: this.fallbackRows(),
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
