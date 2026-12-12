/**
 * The `/todos` screen: a scrollable, dismissible list with its own frame.
 *
 * The frame, the hints, the range line and the empty state come from the
 * `lib/surface/tui/` kit (`screenFrame`, `screenHint`, `formatRange`, `emptyState`),
 * and the rows from `todoRow` in `format.ts`.
 *
 * Full-screen surfaces live under `view/` and load on first use: the `/todos`
 * command imports this module behind its TUI branch, so registration never pays
 * for it. The widget and the transcript block, which Pi draws synchronously,
 * stay outside this directory on purpose.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { type Component, type TuiMouseEvent, type TuiMouseEventResult } from "@earendil-works/pi-tui";
import { screenHint, type ViewportRowsSource } from "@gavin-hu/pi-bytefly/lib/surface/tui/frame.ts";
import { placeScreen, type DrawnBody, type Screen } from "@gavin-hu/pi-bytefly/lib/surface/tui/screen.ts";
import {
	clampScroll,
	formatRange,
	isDismissKey,
	navigateScroll,
	wheelDelta,
} from "@gavin-hu/pi-bytefly/lib/surface/tui/cursor.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { progressSummary, todoRow } from "../format.ts";
import type { Todo } from "../types.ts";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";

/** Items the `/todos` screen shows when the terminal height is unknown. */
const SCREEN_DEFAULT_ITEMS = 12;

/** Dismissible, scrollable list opened by `/todos`; reads the live list on each render. */
export class TodoListComponent implements Component {
	private scrollTop = 0;
	/** Rows shown at once; recomputed from the terminal height on every render. */
	private visible = SCREEN_DEFAULT_ITEMS;

	constructor(
		private readonly getTodos: () => Todo[],
		private readonly theme: Theme,
		private readonly onClose: () => void,
		private readonly requestRender: () => void,
		private readonly viewportRowsSource?: ViewportRowsSource,
	) {}

	/** The live list; re-read on each render so an open screen follows changes. */
	private get todos(): Todo[] {
		return this.getTodos();
	}

	private setScroll(next: number): void {
		const clamped = clampScroll(next, this.todos.length, this.visible);
		if (clamped === this.scrollTop) return;
		this.scrollTop = clamped;
		this.requestRender();
	}

	handleInput(data: string): void {
		if (isDismissKey(data)) {
			this.onClose();
			return;
		}
		const next = navigateScroll(data, this.scrollTop, this.todos.length, this.visible);
		if (next !== undefined) this.setScroll(next);
	}

	/** Wheel scrolling moves the list, matching the other list screens. */
	handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
		const delta = wheelDelta(event);
		if (delta === undefined) return undefined;
		this.setScroll(this.scrollTop + delta);
		return { handled: true };
	}

	invalidate(): void {}

	render(width: number): string[] {
		const w = Math.max(1, width);
		// The list is read once: both passes below draw the same rows, so a rewrite landing between them
		// cannot make the range row describe a list the body never saw.
		const rows = this.todos;
		// One walk prices the body, windows it and draws the chrome, so the scroll arithmetic is the
		// kit's and this screen keeps only where the reader is.
		const body: DrawnBody<Todo> = {
			rows,
			line: (todo: Todo, lineWidth: number) => todoRow(todo, this.theme, lineWidth),
			from: this.scrollTop,
			empty: "No todos yet. Ask the agent to plan some work.",
		};
		const screen: Screen<Todo> = {
			title: "Todos",
			summary: [paint(this.theme, "meta", progressSummary(rows))],
			body,
			// The range row is what says the list is longer than the window it got.
			range: (from: number, shown: number) =>
				from > 0 || from + shown < rows.length
					? formatRange(this.theme, w, { start: from, end: from + shown, total: rows.length })
					: undefined,
			hint: screenHint(this.theme, w, [
				"Esc close",
				`${GLYPHS.update}/${GLYPHS.hintDown} or k/j scroll`,
				"PgUp/PgDn",
				"g/G or Home/End",
			]),
			fallback: SCREEN_DEFAULT_ITEMS,
		};
		const at = { theme: this.theme, width: w, height: this.viewportRowsSource };
		// The window is settled against the room this frame was given, not the one the last frame had:
		// the offset can fall outside it when a live list shrinks or the terminal grows.
		let placed = placeScreen(screen, at);
		this.visible = placed.room;
		const settled = clampScroll(this.scrollTop, rows.length, this.visible);
		if (settled !== this.scrollTop) {
			// The window moved, so the rows the first pass priced are not the rows this frame shows: ask
			// once more rather than return a frame the reader cannot hold.
			this.scrollTop = settled;
			body.from = settled;
			placed = placeScreen(screen, at);
		}
		return placed.lines;
	}
}
