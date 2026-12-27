/**
 * Pure text formatting for the rewind extension.
 *
 * No terminal access and no theme: these turn prompts, restore summaries, and
 * diffs into the short strings the command notice and the timeline renderer
 * show.
 */

import { sliceByColumn, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import type { RestoreSummary } from "../types.ts";

/** Longest prompt summary shown before truncation. Its own budget, not the kit's label width: a
 * prompt summary is sized for the notice and the timeline, and coupling it to `lib/tui`'s label
 * rule would resize this text the day a surface changes how wide it draws a label. */
const PROMPT_SUMMARY_WIDTH = 48;

/** Longest stored prompt summary, so metadata commits stay small. */
export const PROMPT_WIDTH = 100;

/** Lines of diff shown in a notice before eliding. */
const DIFF_PREVIEW_LINES = 20;

/** Truncate text to `max` display columns, appending `…` when cut. */
function truncate(text: string, max = PROMPT_SUMMARY_WIDTH): string {
	return visibleWidth(text) > max ? `${sliceByColumn(text, 0, max - 1)}…` : text;
}

/**
 * A short, single-line summary of a user prompt for storage and display.
 * Takes the first non-empty line, collapses whitespace, and truncates.
 *
 * A run started by a custom message (a wake) has no user prompt: `event.prompt`
 * is typed `string` but is `undefined` there, so a missing prompt is accepted
 * and yields no summary rather than throwing.
 */
export function summarizePrompt(text: string | undefined): string | undefined {
	if (typeof text !== "string") return undefined;
	const line = text
		.split(/\r?\n/)
		.map((part) => sanitizeLine(part))
		.find((part) => part.length > 0);
	if (!line) return undefined;
	return visibleWidth(line) > PROMPT_WIDTH ? `${sliceByColumn(line, 0, PROMPT_WIDTH - 1)}…` : line;
}

/** `3s ago`, `2m ago`, `1h ago`, `4d ago`. */
export function formatRelativeTime(timestamp: number, now = Date.now()): string {
	const seconds = Math.max(0, Math.round((now - timestamp) / 1000));
	if (seconds < 60) return `${seconds}s ago`;
	const minutes = Math.round(seconds / 60);
	if (minutes < 60) return `${minutes}m ago`;
	const hours = Math.round(minutes / 60);
	if (hours < 24) return `${hours}h ago`;
	return `${Math.round(hours / 24)}d ago`;
}

/** `2 files changed, 1 created` for a diff or restore preview. */
export function formatChangeSummary(changed: number, removed: number): string {
	const changedText = `${changed} file${changed === 1 ? "" : "s"} changed`;
	return removed > 0 ? `${changedText}, ${removed} created` : changedText;
}

/** The parts of one timeline row, for the shared list-row grammar. */
export interface RewindRowParts {
	/** The `⬥` snapshot marker, or a blank to keep the label column aligned. */
	glyph: string;
	/** The sanitized prompt summary. */
	label: string;
	/** The right-aligned relative time. */
	trailing: string;
}

/**
 * The timeline row's parts, composed by the screen through `listRow`.
 * `formatRewindRow` below stays the plain-text form the headless listing uses;
 * the screen wants the marker, colors, and column math of the shared grammar.
 */
export function formatRewindParts(
	summary: string | undefined,
	hasSnapshot: boolean,
	timestamp: number,
	now = Date.now(),
): RewindRowParts {
	return {
		glyph: hasSnapshot ? GLYPHS.snapshot : " ",
		label: sanitizeLine(summary || "(no text)"),
		trailing: formatRelativeTime(timestamp, now),
	};
}

/**
 * Id-free row for the rewind timeline: `⬥ "prompt"          2m ago`.
 * The leading glyph marks a point with a code snapshot; the time is
 * right-aligned so the whole row never exceeds `width`.
 */
export function formatRewindRow(
	summary: string | undefined,
	hasSnapshot: boolean,
	timestamp: number,
	now = Date.now(),
	width = 80,
): string {
	const prefix = hasSnapshot ? `${GLYPHS.snapshot} ` : "  ";
	const suffix = `  ${formatRelativeTime(timestamp, now)}`;
	const available = Math.max(1, width - visibleWidth(prefix) - visibleWidth(suffix));
	const label = truncate(sanitizeLine(summary || "(no text)"), available);
	const gap = Math.max(1, width - visibleWidth(prefix) - visibleWidth(label) - visibleWidth(suffix));
	return truncateToWidth(`${prefix}${label}${" ".repeat(gap)}${suffix}`, width);
}

/** Focused-row detail: whether code is snapshotted at this point. */
export function formatRewindDetail(hasSnapshot: boolean, snapshotId?: string): string {
	if (!hasSnapshot) return "conversation only";
	return snapshotId ? `code snapshot #${snapshotId}` : "code snapshot";
}

/** Headless list text for `/rewind` in modes without a picker. */
export function formatRewindListText(
	points: ReadonlyArray<{ summary: string | undefined; timestamp: number; hasSnapshot: boolean }>,
	now = Date.now(),
): string {
	if (points.length === 0) return "No prompts to rewind to yet.";
	const lines = points.map((point) => formatRewindRow(point.summary, point.hasSnapshot, point.timestamp, now));
	return [`${points.length} prompt${points.length === 1 ? "" : "s"} (newest first):`, ...lines].join("\n");
}

/** Bounded diff preview for a confirm dialog or notice. */
export function previewDiffText(diff: string, maxLines = DIFF_PREVIEW_LINES): string {
	const lines = diff.split("\n");
	if (lines.length <= maxLines) return diff;
	return [...lines.slice(0, maxLines), `… ${lines.length - maxLines} more lines`].join("\n");
}

/** Restore confirmation text; a partial restore also names how much it covered. */
export function formatRestoreText(summary: RestoreSummary): string {
	const scope = summary.of === undefined ? "" : ` of ${summary.of}`;
	const files = `${summary.changed}${scope} file${summary.changed === 1 && summary.of === undefined ? "" : "s"}`;
	const parts = [`Restored snapshot #${summary.id}: ${files} changed`];
	if (summary.removed > 0) parts.push(`${summary.removed} removed`);
	const line = `${parts.join(", ")}.`;
	const safety = summary.safety
		? ` A safety snapshot #${summary.safety} captures the pre-restore state; run /rewind --undo to use it.`
		: "";
	return `${line}${safety}`;
}
