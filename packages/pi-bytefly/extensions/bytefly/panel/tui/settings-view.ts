/**
 * The settings list's rows: group headings, the two-column setting rows, the header
 * that sits above those columns, and the text editor's cell.
 *
 * A row is the selection marker, the label in a measured column, the Global cell and
 * the Project cell — the same column arithmetic as `columnHeader`, so the two layer
 * headers sit above their cells. Booleans carry `On`/`Off` in each cell rather than a
 * checkbox, so a cell never leaves ambiguous which layer a box belongs to. The active
 * write layer's cell on the focused row is bracketed and the header names it with `▸`,
 * so the target is legible without colour.
 *
 * Pure: pure functions over the setting pairs, theme and width passed in.
 */

import type { Theme } from "@earendil-works/pi-coding-agent";
import { sliceByColumn, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { sanitizeLine } from "@gavin-hu/pi-bytefly/lib/base/text.ts";
import { selectionMarker } from "@gavin-hu/pi-bytefly/lib/surface/tui/cursor.ts";
import { BODY_INDENT, clip, clipLine, padTo } from "@gavin-hu/pi-bytefly/lib/surface/tui/fit.ts";
import { paint, type TuiRole } from "@gavin-hu/pi-bytefly/lib/surface/tui/tokens.ts";
import { writeFileLabel, type PendingWrite } from "../../settings/pending.ts";
import { configPath } from "../../settings/runtime.ts";
import type { WriteScope } from "../../settings/store.ts";
import { globalCell, projectCell, type SettingPair } from "./entries.ts";
import type { FactPaths } from "./facts.ts";

/** The gap between the label and its cells, and between the two cells. */
const GAP = 2;
/** Columns a value cell keeps before the label column starts to clip. */
const CELL_MIN = 12;
/** Columns the selection marker takes. */
const MARKER_WIDTH = 2;
/** The fixed columns around the label and the two cells: indent, marker and two gaps. */
const FIXED = BODY_INDENT + MARKER_WIDTH + GAP * 2;

/** The label and value-cell widths the current frame measured, in columns. */
export interface SettingColumns {
	labelColumn: number;
	cellWidth: number;
}

/** The widest label on screen, capped so both value cells keep `CELL_MIN` columns. */
export function settingColumns(views: readonly SettingPair[], width: number): SettingColumns {
	const widest = views.reduce((columns, pair) => Math.max(columns, visibleWidth(sanitizeLine(pair.global.label))), 0);
	const roomForLabel = Math.max(0, width - FIXED - CELL_MIN * 2);
	const labelColumn = Math.max(0, Math.min(widest, roomForLabel));
	const cellWidth = Math.max(1, Math.floor((width - FIXED - labelColumn) / 2));
	return { labelColumn, cellWidth };
}

/** One group heading: its label and how many rows sit under it. Written, never focused. */
export function groupLine(theme: Theme, width: number, entry: { label: string; count: number }): string {
	const label = paint(theme, "meta", sanitizeLine(entry.label));
	const count = entry.count > 0 ? paint(theme, "faint", ` (${entry.count})`) : "";
	return clip(`${" ".repeat(BODY_INDENT)}${label}${count}`, width);
}

/**
 * The editing cell: the buffer around the caret, scrolled so the caret is always
 * visible, with ellipses where text is off-screen. The cell fits `budget`
 * columns, so a long buffer cannot push the label out of the row.
 */
function editingCell(buffer: string, caret: number, budget: number): string {
	const width = Math.max(1, budget);
	const before = buffer.slice(0, caret);
	const beforeWidth = visibleWidth(before);
	const caretRoom = width - 1;
	if (beforeWidth > caretRoom) {
		// Reserve one column for the leading ellipsis; the caret sits at the right edge.
		const shownWidth = Math.max(0, caretRoom - 1);
		const prefix = shownWidth > 0 ? "…" : "";
		const shown = shownWidth > 0 ? sliceByColumn(before, beforeWidth - shownWidth, shownWidth, true) : "";
		return `${prefix}${shown}▏`;
	}
	const used = beforeWidth + 1;
	const afterRoom = Math.max(0, width - used);
	const after = afterRoom > 0 ? truncateToWidth(buffer.slice(caret), afterRoom, "…") : "";
	return `${before}▏${after}`;
}

/** One cell, padded to its column: the active cell is bracketed so the target needs no colour. */
function cellLine(
	theme: Theme,
	value: string,
	width: number,
	role: TuiRole,
	active: boolean,
	editing: { buffer: string; caret: number } | undefined,
): string {
	const budget = Math.max(1, active ? width - 2 : width);
	const content = editing ? editingCell(editing.buffer, editing.caret, budget) : clip(sanitizeLine(value), budget);
	const plain = active ? `[${content}]` : content;
	return paint(theme, role, padTo(plain, width));
}

/** One setting row: marker, label, Global cell and Project cell, with the active target marked. */
export function settingRow(
	theme: Theme,
	width: number,
	pair: SettingPair,
	selected: boolean,
	editing: { buffer: string; caret: number } | undefined,
	columns: SettingColumns,
	activeScope: WriteScope,
	projectAvailable: boolean,
	pending: readonly PendingWrite[],
): string {
	const labelText = sanitizeLine(pair.global.label);
	const label = paint(
		theme,
		selected ? "accent" : "label",
		padTo(clip(labelText, columns.labelColumn), columns.labelColumn),
	);
	const global = globalCell(pair);
	const project = projectCell(pair, projectAvailable);
	const pendingScopes = new Set(pending.map((write) => write.scope));
	const roleFor = (scope: WriteScope, base: TuiRole): TuiRole => {
		if (pendingScopes.has(scope)) return "warn";
		if (selected && activeScope === scope) return "accent";
		return base;
	};
	const globalRole = roleFor("global", global.state === "global" ? "label" : "faint");
	const projectRole = roleFor("project", project.state === "project" ? "label" : "faint");
	const globalActive = selected && activeScope === "global";
	const projectActive = selected && activeScope === "project";
	const globalLine = cellLine(
		theme,
		global.text,
		columns.cellWidth,
		globalRole,
		globalActive,
		globalActive ? editing : undefined,
	);
	const projectLine = cellLine(
		theme,
		project.text,
		columns.cellWidth,
		projectRole,
		projectActive,
		projectActive ? editing : undefined,
	);
	const prefix = `${" ".repeat(BODY_INDENT)}${selectionMarker(theme, selected)}`;
	return clip(`${prefix}${label}${" ".repeat(GAP)}${globalLine}${" ".repeat(GAP)}${projectLine}`, width);
}

/** A path clipped to a cell, keeping the basename whole whenever the room allows it. */
function fitTargetPath(path: string, room: number): string {
	const clean = sanitizeLine(path);
	if (visibleWidth(clean) <= room) return clean;
	const slash = clean.lastIndexOf("/");
	const base = slash >= 0 ? clean.slice(slash + 1) : clean;
	const head = slash >= 0 ? clean.slice(0, slash) : "";
	const baseWidth = visibleWidth(base);
	const headBudget = room - 1 - baseWidth;
	if (headBudget >= 0) {
		const headShown = headBudget > 0 ? truncateToWidth(head, headBudget, "") : "";
		return `${headShown}…${base}`;
	}
	return clipLine(clean, room, "middle");
}

/** The lead line above the rows: the two layer headers at the cells' own columns. */
export function columnHeader(
	theme: Theme,
	width: number,
	columns: SettingColumns,
	activeScope: WriteScope,
	projectAvailable: boolean,
	paths: FactPaths,
): string {
	const root = paths.settingsRoot ?? paths.cwd;
	const globalFile = writeFileLabel(
		"global",
		configPath("global", paths.cwd, paths.agentDir, paths.settingsRoot),
		root,
	);
	const projectFile = writeFileLabel(
		"project",
		configPath("project", paths.cwd, paths.agentDir, paths.settingsRoot),
		root,
	);
	const headerCell = (scope: WriteScope, name: string, target: string, available: boolean): string => {
		const active = activeScope === scope;
		const room = columns.cellWidth - visibleWidth(name) - 1;
		const targetText = !available ? "not trusted" : room > 0 ? fitTargetPath(target, room) : "";
		const plain = `${name}${targetText === "" ? "" : ` ${targetText}`}`;
		return paint(theme, active ? "accent" : "faint", padTo(clip(plain, columns.cellWidth), columns.cellWidth));
	};
	const gapMarker = (scope: WriteScope): string =>
		paint(theme, activeScope === scope ? "accent" : "faint", activeScope === scope ? " ▸" : "  ");
	const globalHead = headerCell("global", "Global", globalFile, true);
	const projectHead = headerCell("project", "Project", projectFile, projectAvailable);
	const lead = " ".repeat(BODY_INDENT + MARKER_WIDTH + columns.labelColumn);
	return clip(`${lead}${gapMarker("global")}${globalHead}${gapMarker("project")}${projectHead}`, width);
}

/** The editor's keys: `Esc` cancels the edit, it does not close the screen. */
export function editHints(): string[] {
	return ["Esc cancel", "←/→ caret", "Enter save"];
}
