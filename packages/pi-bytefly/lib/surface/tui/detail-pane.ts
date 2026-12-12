/**
 * What a detail pane is: the contents a screen hands the dock, the source it can be refreshed
 * from, and the one way prose becomes its lines.
 *
 * The class that owns the keys, the modes and the cursor is `dock-screen.ts`; this file is the
 * vocabulary a screen speaks when it opens a pane. Prose is the case worth naming: a pane's body is
 * wrapped to the width it renders at, so the text is handed over once and every resize re-wraps it
 * — which is what a log's own lines do not need.
 */

import { wrapTextWithAnsi } from "@earendil-works/pi-tui";
import { BODY_INDENT } from "./fit.ts";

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
	 * Rows above the scrollable body: the verdict this pane is open on, key/value
	 * facts, a legend. They are rows, not an answer about a width — the frame prices
	 * them and clips them, so a run that finishes under an open pane re-derives a
	 * word and never re-wraps a line at a width the screen no longer has.
	 */
	facts?: () => readonly string[];
}

/** What the pane can be refreshed from: the lines for one row id. */
export interface DetailSource {
	lines: string[];
	more?: boolean;
}

/** The inner width a pane's prose is wrapped to: what the body indent leaves. */
export function paneTextWidth(width: number): number {
	return Math.max(1, width - BODY_INDENT);
}

/** A pane's prose as lines, wrapped at the width the pane renders at. A blank source line stays blank. */
export function paneText(text: string, width: number): string[] {
	const inner = paneTextWidth(width);
	return text.split("\n").flatMap((line) => (line === "" ? [""] : wrapTextWithAnsi(line, inner)));
}
