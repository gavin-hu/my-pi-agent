/**
 * The panel's entry model: one flat list of display entries per section, made of
 * group headings interleaved with the selectable rows under them.
 *
 * Every section groups. A resource list groups by source — where an extension came
 * from is something its row cannot say — and Settings groups by what the
 * preference does, so sixteen rows read as five short lists instead of one long
 * one. Both are built from a model or a set of views, so the component only has to
 * keep one cursor per section.
 *
 * Pure: the list is rebuilt from a model or a set of views, and navigation is
 * index arithmetic.
 */

import type { SettingGroup, SettingView } from "../settings.ts";
import type { PanelModel, PanelRow } from "../types.ts";

/** A flat display entry: a group header, a selectable row, or the scope row. */
export type PanelEntry =
	| { kind: "group"; key: string; label: string; count: number; qualifier?: string }
	| { kind: "row"; row: PanelRow }
	| { kind: "setting"; setting: SettingView }
	| { kind: "scope"; key: string };

/**
 * The scope row's key. It is the one entry no file backs — it states and flips the
 * scope every write uses — so its key cannot collide with a setting id.
 */
export const SCOPE_KEY = "screen:scope";

/** The scope row: the first entry of Settings, drawn above the first heading. */
export const SCOPE_ENTRY: PanelEntry = { kind: "scope", key: SCOPE_KEY };

/** A selectable entry's stable key, or `undefined` for a group header. */
export function entryKey(entry: PanelEntry | undefined): string | undefined {
	if (entry?.kind === "row") return entry.row.key;
	if (entry?.kind === "setting") return entry.setting.id;
	if (entry?.kind === "scope") return entry.key;
	return undefined;
}

/** Whether an entry can take the focus. */
export function isSelectable(entry: PanelEntry | undefined): boolean {
	return entryKey(entry) !== undefined;
}

/**
 * The heading a given entry sits under, or `undefined` when the list has no heading
 * above it.
 *
 * A scrolled window starts at a row, not at a heading, so the range row cannot see the
 * group the first visible row belongs to — this is that answer, and it is why the row
 * prints `Notifications · 4–15 of 15` instead of a bare `showing`.
 */
export function groupAt(entries: readonly PanelEntry[], index: number): string | undefined {
	for (let cursor = Math.min(index, entries.length - 1); cursor >= 0; cursor -= 1) {
		const entry = entries[cursor];
		if (entry?.kind === "group") return entry.label;
	}
	return undefined;
}

/** The next selectable entry from `from` in `direction`, or `undefined`. */
export function nextRow(entries: PanelEntry[], from: number, direction: -1 | 1): number | undefined {
	for (let index = from + direction; index >= 0 && index < entries.length; index += direction) {
		if (isSelectable(entries[index])) return index;
	}
	return undefined;
}

/** Interleave the extension model's groups and rows into one display list. */
export function entriesOf(model: PanelModel): PanelEntry[] {
	const entries: PanelEntry[] = [];
	for (const group of model.groups) {
		entries.push({ kind: "group", key: group.key, label: group.label, count: group.count });
		for (const row of model.rows) {
			if (row.group === group.key) entries.push({ kind: "row", row });
		}
	}
	return entries;
}

/** The word a heading carries when the extension behind its rows is not in this install. */
export const NOT_INSTALLED = "not installed";

/**
 * The extension each Settings heading is served by, and nothing for this package's own.
 *
 * Exhaustive by type: a heading added to the catalogue cannot be listed without answering
 * whose rows it holds. A declared word rather than a derived one — the directory is the
 * identity every route shares (`join.ts`), and a facet that renames its directory edits
 * this line beside the cases `installedExtensions` keeps.
 */
export const SETTING_SERVED_BY: Readonly<Record<SettingGroup, string | undefined>> = {
	Setup: undefined,
	Notifications: undefined,
	Session: undefined,
	Board: "team",
	Team: "team",
};

/** Whether a heading's rows belong to an extension this install does not have. */
export function unserved(group: SettingGroup, installed: ReadonlySet<string>): boolean {
	const serving = SETTING_SERVED_BY[group];
	return serving !== undefined && !installed.has(serving);
}

/**
 * The Settings entries: one heading per group, in catalogue order, then its rows.
 * The group key names the heading so a filter cannot collide a setting id with it, and a
 * heading whose extension is absent carries the one qualifier a group-wide fact gets: the
 * rows stay listed and editable under it.
 */
export function settingEntries(views: readonly SettingView[], installed: ReadonlySet<string>): PanelEntry[] {
	const entries: PanelEntry[] = [];
	for (const [group, settings] of groupSettings(views)) {
		const qualifier = unserved(group, installed) ? NOT_INSTALLED : undefined;
		entries.push({ kind: "group", key: `setting:${group}`, label: group, count: settings.length, qualifier });
		for (const setting of settings) entries.push({ kind: "setting", setting });
	}
	return entries;
}

/** The views by their group, in catalogue order of first appearance. */
function groupSettings(views: readonly SettingView[]): Map<SettingGroup, SettingView[]> {
	const groups = new Map<SettingGroup, SettingView[]>();
	for (const view of views) {
		const list = groups.get(view.group) ?? [];
		list.push(view);
		groups.set(view.group, list);
	}
	return groups;
}
