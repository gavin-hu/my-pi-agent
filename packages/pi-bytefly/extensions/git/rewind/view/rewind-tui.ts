/**
 * Terminal rendering for the rewind timeline.
 *
 * `RewindListComponent` is the selectable screen `/rewind` opens in the TUI. Rows are id-free and
 * width-safe: a leading `⬥` marks a prompt that has a code snapshot, and the focused row's detail
 * line says whether code will be restored. The component resolves the chosen point through
 * `onClose`, so the scope dialog runs only after the screen is gone and input focus is free.
 *
 * The frame, the cursor, the height and the wheel are `DockListScreen`'s; this module owns the
 * timeline's rows, its sentence summary and the one line under them.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { type DetailContents, DockListScreen } from "@gavin-hu/pi-bytefly/lib/surface/tui/dock-screen.ts";
import { clip } from "@gavin-hu/pi-bytefly/lib/surface/tui/fit.ts";
import type { ScreenHint, ViewportRowsSource } from "@gavin-hu/pi-bytefly/lib/surface/tui/frame.ts";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { listRow } from "@gavin-hu/pi-bytefly/lib/surface/tui/rows.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { formatRewindDetail, formatRewindParts } from "../text/format.ts";
import type { RewindPoint } from "../state/timeline.ts";

/** Body rows on a terminal nobody has measured: the timeline fits twelve. */
const SCREEN_ROWS = 12;

/** Focus-block prompt lines before the rest is clipped; every line costs the list a row. */
const FOCUS_PROMPT_LINES = 2;

/** The focused prompt, sanitized and wrapped to width, with a bounded tail. */
function focusPrompt(prompt: string, width: number): string[] {
	const text = sanitizeLine(prompt).trim();
	if (!text) return [];
	const room = Math.max(1, width);
	const wrapped = wrapTextWithAnsi(text, room);
	if (wrapped.length <= FOCUS_PROMPT_LINES) return wrapped;
	const shown = wrapped.slice(0, FOCUS_PROMPT_LINES);
	const last = shown[FOCUS_PROMPT_LINES - 1] ?? "";
	shown[FOCUS_PROMPT_LINES - 1] = `${clip(last, Math.max(1, room - 1))}…`;
	return shown;
}

export interface RewindListOptions {
	points: RewindPoint[];
	theme: Theme;
	/** Called once when the screen closes, with the chosen point or undefined. */
	onClose: (point?: RewindPoint) => void;
	requestRender: () => void;
	viewportRows?: ViewportRowsSource;
}

/** Selectable, scrollable timeline of prompts opened by `/rewind`. */
export class RewindListComponent extends DockListScreen<RewindPoint> {
	constructor(private readonly rewind: RewindListOptions) {
		super({
			theme: rewind.theme,
			title: "Rewind",
			detailTitle: "Rewind",
			emptyList: "No prompts on this branch yet.",
			emptyDetail: "Nothing recorded for this prompt.",
			requestRender: rewind.requestRender,
			onClose: () => rewind.onClose(undefined),
			viewportRowsSource: rewind.viewportRows,
			fallback: SCREEN_ROWS,
		});
	}

	/** The branch's prompts, newest first: the walk already ordered them. */
	protected rows(): readonly RewindPoint[] {
		return this.rewind.points;
	}

	protected idOf(row: RewindPoint): string {
		return row.entryId;
	}

	protected rowLine(row: RewindPoint, width: number, selected: boolean): string {
		const parts = formatRewindParts(row.summary, Boolean(row.snapshot), row.timestamp, Date.now());
		const tone = selected ? "accent" : "meta";
		return listRow(this.theme, width, {
			selected,
			glyph: parts.glyph,
			glyphRole: tone,
			label: parts.label,
			labelRole: tone,
			trailing: parts.trailing,
			trailingRole: tone,
		});
	}

	/** The focus block under the list: snapshot state and the prompt the row cannot fit. */
	protected detailBlock(row: RewindPoint, width: number): string[] {
		const detail = formatRewindDetail(Boolean(row.snapshot), row.snapshot?.id);
		const lines = detail === "" ? [] : [detail];
		return [...lines, ...focusPrompt(row.prompt, width)];
	}

	/**
	 * The summary is a sentence, not a strip: `/rewind` has one place and no key to switch it, and a
	 * count of prompts is a fact about the list rather than a place to go.
	 */
	protected summaryCells(): string[] {
		const count = `${this.rewind.points.length} prompt${this.rewind.points.length === 1 ? "" : "s"}`;
		return [paint(this.theme, "meta", `${count} · newest first`)];
	}

	protected listHints(): ScreenHint[] {
		return [
			"Esc close",
			{ text: "Enter choose", color: "accent" },
			`${GLYPHS.update}/${GLYPHS.hintDown} or k/j select`,
			"PgUp/PgDn",
			"g/G or Home/End",
		];
	}

	protected detailHints(): ScreenHint[] {
		return this.listHints();
	}

	protected detailFor(row: RewindPoint): DetailContents {
		return { title: row.summary ?? row.entryId, lines: [] };
	}

	/** `Enter`: the point leaves the screen, and the command asks its scope once the focus is free. */
	protected onEnter(row: RewindPoint): boolean {
		this.rewind.onClose(row);
		return true;
	}

	protected handleVerb(): void {}
}
