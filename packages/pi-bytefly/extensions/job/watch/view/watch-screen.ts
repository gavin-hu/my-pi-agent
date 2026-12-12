/**
 * The `/watchers` screen: a dismissible list with a focused detail pane and a
 * matches view, drawn as a `DockListScreen`.
 *
 * It reads live state through injected closures and tracks the selection by id
 * so a live re-sort cannot move the cursor, through the shared `IdCursor` and
 * `LinePane`. The frame, the navigation keys, the y/N confirmation, and the
 * matches pane come from the shared `DockListScreen`, so this module owns only
 * the watch vocabulary: the rows, the focus block, the counts, the hints, and
 * what the verbs do. Matched lines arrive already sanitized by the runtime.
 *
 * Full-screen surfaces live under `view/` and load on first use: the `/watchers`
 * command imports this module behind its TUI branch, so registration never
 * pays for it.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import type { ScreenHint, ViewportRowsSource } from "@gavin-hu/pi-bytefly/lib/surface/tui/frame.ts";
import { DockListScreen, type DetailContents } from "@gavin-hu/pi-bytefly/lib/surface/tui/dock-screen.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { compareWatches, formatWatchDetail, shortLabel, watchRow } from "../format.ts";
import type { WatchRecord } from "../types.ts";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { verbHints } from "@gavin-hu/pi-bytefly/lib/surface/tui/verbs.ts";
import { WATCH_VERBS, type WatchContext } from "./verbs.ts";

export interface WatchListCallbacks {
	/** Current matched lines for a watcher, or undefined when unknown. */
	lines(id: string): { lines: string[]; more?: boolean } | undefined;
	/** End the row: stop it while it runs, drop it once it stopped. */
	drop(watch: WatchRecord): Promise<string>;
}

/** Dismissible `/watchers` screen: a selectable list with a focus pane and a matches view. */
export class WatchListComponent extends DockListScreen<WatchRecord> {
	constructor(
		private readonly watches: () => WatchRecord[],
		theme: Theme,
		private readonly callbacks: WatchListCallbacks,
		onClose: () => void,
		requestRender: () => void,
		viewportRowsSource?: ViewportRowsSource,
	) {
		super({
			theme,
			title: "Watchers",
			detailTitle: "Watcher Matches",
			emptyList: "No watchers.",
			emptyDetail: "No matches yet.",
			requestRender,
			onClose,
			viewportRowsSource,
		});
	}

	/** Replace the matches pane contents (called by the command's poll loop). */
	setLines(title: string, lines: string[], meta: { more?: boolean } = {}): void {
		this.setDetail({ title, lines, more: meta.more });
	}

	/** The watcher whose matches pane is open, or undefined in list mode. */
	currentLineId(): string | undefined {
		return this.currentDetailId();
	}

	/** Re-read the open matches pane from the runtime. */
	refreshLines(id: string): void {
		this.refreshDetail(id);
	}

	protected rows(): readonly WatchRecord[] {
		return [...this.watches()].sort(compareWatches);
	}

	protected idOf(watch: WatchRecord): string {
		return watch.id;
	}

	protected rowLine(watch: WatchRecord, width: number, selected: boolean): string {
		return watchRow(watch, this.theme, width, { selected });
	}

	protected detailBlock(watch: WatchRecord): string[] {
		return formatWatchDetail(watch, Date.now());
	}

	protected summaryCells(rows: readonly WatchRecord[]): string[] {
		const cells = [paint(this.theme, "meta", `${rows.length} watcher${rows.length === 1 ? "" : "s"}`)];
		const running = rows.filter((watch) => watch.status === "running").length;
		const matched = rows.reduce((sum, watch) => sum + watch.matchCount, 0);
		if (running > 0) cells.push(paint(this.theme, "meta", `${running} running`));
		if (matched > 0) cells.push(paint(this.theme, "accent", `${matched} matches`));
		return cells;
	}

	/** What the verb may reach: the one door a watcher's ending goes through. */
	private verbContext(): WatchContext {
		return { drop: (watch) => this.callbacks.drop(watch) };
	}

	protected listHints(_rows: readonly WatchRecord[], focused?: WatchRecord): ScreenHint[] {
		return [
			"Esc close",
			`${GLYPHS.update}/${GLYPHS.hintDown} or j/k select`,
			{ text: "Enter matches", color: "accent" },
			...verbHints(WATCH_VERBS, focused, this.verbContext()),
		];
	}

	protected detailHints(watch: WatchRecord | undefined): ScreenHint[] {
		return [
			"Esc back",
			`${GLYPHS.update}/${GLYPHS.hintDown} scroll`,
			"g/G ends",
			...verbHints(WATCH_VERBS, watch, this.verbContext()),
		];
	}

	protected detailFor(watch: WatchRecord): DetailContents {
		const result = this.callbacks.lines(watch.id);
		return {
			title: `${watch.id} ${shortLabel(watch)}`,
			lines: result?.lines ?? [],
			more: result?.more ?? false,
		};
	}

	protected detailById(id: string): { lines: string[]; more?: boolean } | undefined {
		return this.callbacks.lines(id);
	}

	protected handleVerb(key: string, watch: WatchRecord | undefined): void {
		this.pressVerb(WATCH_VERBS, key, watch, this.verbContext());
	}

	protected handleDetailVerb(key: string, watch: WatchRecord): boolean {
		return this.pressVerb(WATCH_VERBS, key, watch, this.verbContext());
	}
}
