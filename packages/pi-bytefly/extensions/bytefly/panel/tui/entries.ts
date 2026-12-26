/**
 * The panel's entry model: one flat list of display entries, made of group
 * headings interleaved with the settings rows under them, plus the one scope row
 * that states and flips where changes are written.
 *
 * Settings group by what the preference does, so the fourteen rows read as four
 * short lists instead of one long one.
 *
 * Pure: the list is rebuilt from a set of views.
 */

import type { SettingGroup, SettingView } from "../../settings/catalogue.ts";

/** A flat display entry: a group header, a selectable setting, or the scope row. */
export type PanelEntry =
	| { kind: "group"; key: string; label: string; count: number }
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
	if (entry?.kind === "setting") return entry.setting.id;
	if (entry?.kind === "scope") return entry.key;
	return undefined;
}

/** The Settings entries: one heading per group, in catalogue order, then its rows. */
export function settingEntries(views: readonly SettingView[]): PanelEntry[] {
	const entries: PanelEntry[] = [];
	for (const [group, settings] of groupSettings(views)) {
		entries.push({ kind: "group", key: `setting:${group}`, label: group, count: settings.length });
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
