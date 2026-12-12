/**
 * The scroll row under the review body: how far down the plan the reader is.
 *
 * A gauge, the percentage, the section the viewport is in (and whether it changed), how many notes the
 * body ends with, and the visible line range — ranked, because the row is drawn at whatever width the
 * terminal is. The gauge and the percent are kept and everything else drops whole, so a narrow terminal
 * reads a shorter row rather than half a number.
 *
 * Value-only: the caller brings the theme, the width and the numbers.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth, truncateToWidth } from "@earendil-works/pi-tui";
import { gaugeBar } from "@gavin-hu/pi-bytefly/lib/surface/tui/gauge.ts";
import { GLYPHS } from "@gavin-hu/pi-bytefly/lib/surface/tui/glyphs.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";

/** Segments in the scroll gauge. */
const GAUGE_SEGMENTS = 10;

/** A plan section's rendered start line, for navigation and the current-section label. */
export interface SectionOffset {
	title: string;
	offset: number;
	/** True when this section changed since the previous review. */
	changed?: boolean;
}

/** Scroll position below the body: a gauge, the percent, and the visible range. */
export function scrollRow(
	theme: Theme,
	width: number,
	offset: number,
	end: number,
	total: number,
	section?: SectionOffset,
	notes = "",
): string {
	const maxOffset = Math.max(0, total - (end - offset));
	const percent = maxOffset > 0 ? Math.round((offset / maxOffset) * 100) : 100;
	const bar = gaugeBar(theme, { percent, blocks: GAUGE_SEGMENTS, role: "accent", emptyRole: "faint" });
	const head = `${bar} ${paint(theme, "accent", `${percent}%`)}`;
	const range = paint(theme, "faint", `lines ${offset + 1}–${end} of ${total}`);
	// What the block at the end of the body holds: a reader who never scrolls to it still learns it is
	// there, and one note is the whole reason to press `G`.
	const said = notes === "" ? "" : paint(theme, "faint", notes);
	const name = section?.title ? paint(theme, "meta", `${GLYPHS.plan} ${section.title}`) : "";
	const label = name && section?.changed ? name + paint(theme, "accent", " · changed") : name;
	// Keep the gauge and percent; drop the range first, then the section label, on a
	// narrow terminal. The marker-less `name` candidate keeps the section visible
	// when the label with its `· changed` suffix no longer fits.
	const candidates = [
		`  ${head}  ${[label, said, range].filter(Boolean).join("  ")}`,
		`  ${head}  ${[said, range].filter(Boolean).join("  ")}`,
		`  ${head}  ${range}`,
		label ? `  ${head}  ${label}` : "",
		name ? `  ${head}  ${name}` : "",
		`  ${head}`,
	];
	for (const candidate of candidates) {
		if (candidate !== "" && visibleWidth(candidate) <= width) return candidate;
	}
	return truncateToWidth(`  ${head}`, width);
}
