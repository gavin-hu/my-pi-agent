/**
 * The resource row: the one row grammar Extensions and Skills share, and the heading above a group.
 *
 * A row is a checkbox, a status glyph, the resource's name, and one verdict word.
 * A clean row carries no glyph and no word, and an off row's box and `off` carry its
 * enablement, so the column reads as one shape instead of a checkmark that comes and
 * goes, and the eye finds the rows that need it.
 *
 * Pure: the theme, the width and the model row come in, one clipped line comes out.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { visibleWidth } from "@earendil-works/pi-tui";
import { BODY_INDENT, clip, padTo } from "@gavin-hu/pi-bytefly/lib/surface/tui/fit.ts";
import { checkbox, listRow } from "@gavin-hu/pi-bytefly/lib/surface/tui/rows.ts";
import { paint } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { rowBadge, verdictText } from "../format.ts";
import type { PanelRow } from "../types.ts";

/** The indent a heading hangs under: the body indent every row uses. */
const INDENT = " ".repeat(BODY_INDENT);

/**
 * One group heading: its label, how many rows sit under it, and — for a Settings heading whose
 * extension this install does not have — the one word that says so. Written, never focused.
 */
export function groupLine(
	theme: Theme,
	width: number,
	entry: { label: string; count: number; qualifier?: string },
): string {
	const label = paint(theme, "meta", sanitizeLine(entry.label));
	const count = entry.count > 0 ? paint(theme, "faint", ` (${entry.count})`) : "";
	// Last in the line and clipped last: a narrow heading loses the qualifier, not the label.
	const qualifier = entry.qualifier === undefined ? "" : paint(theme, "warn", ` · ${sanitizeLine(entry.qualifier)}`);
	return clip(`${INDENT}${label}${count}${qualifier}`, width);
}

/** Columns the verdict keeps before the name is clipped instead. */
const MIN_VERDICT_WIDTH = 9;

/** The widest verdict the visible rows print, `· pending` included, so the column lines up. */
export function verdictColumn(rows: readonly PanelRow[]): number {
	return rows.reduce((columns, row) => Math.max(columns, verdictText(row).length), 0);
}

/** One resource row: its checkbox, verdict glyph, name, and verdict word. */
export function resourceRow(theme: Theme, width: number, row: PanelRow, selected: boolean, verdicts = 0): string {
	const badge = rowBadge(row);
	const name = sanitizeLine(row.label);
	// The verdict sits in its own column instead of against the name, so a column
	// of rows can be read down rather than across; a long name loses its tail
	// before the verdict loses its word.
	const room = Math.max(MIN_VERDICT_WIDTH, Math.min(verdicts, Math.max(0, width - 22)));
	const nameCell = verdicts > 0 ? padTo(clip(name, Math.max(1, width - 22)), room) : name;
	// A suffix is worth a whole word or nothing: when the row cannot hold it beside the
	// name, the plain verdict is drawn rather than a suffix clipped to `· pend…`.
	const verdict = verdictText(row);
	const fits = visibleWidth(`    ${nameCell} ${verdict}`) <= width;
	const trailing = row.pending === true && !fits ? (badge.text ?? "") : verdict;
	return listRow(theme, width, {
		selected,
		// A reported-only row has no enable pattern, but still reserves the box
		// column so the list stays aligned.
		leading: row.item ? checkbox(theme, row.item.enabled) : " ",
		glyph: badge.glyph ?? " ",
		glyphRole: badge.role,
		label: nameCell,
		labelRole: selected ? "accent" : row.item && !row.item.enabled ? "faint" : "label",
		trailing,
		// The glyph carries the status colour; the word stays quiet unless it is a
		// problem or a change is waiting, so a clean row does not shout.
		trailingRole: row.pending === true ? "warn" : badge.role === "bad" || badge.role === "warn" ? badge.role : "faint",
		align: "inline",
	});
}
