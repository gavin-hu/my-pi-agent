/**
 * The panel's entry model: one flat list of display entries, made of group
 * headings interleaved with the settings rows under them, plus the layer cells a
 * setting pair shows (Global on the left, Project on the right).
 *
 * Settings group by what the preference does, so the fourteen rows read as four
 * short lists instead of one long one. A pair is one catalogue row read twice —
 * the Global view and the Project view — so the screen can show both layers at
 * once without either scope hiding the other.
 *
 * Pure: the list is rebuilt from a set of views.
 */

import type { SettingGroup, SettingView } from "../../settings/catalogue.ts";

/** One catalogue row in both layers: its Global view and its Project view. */
export interface SettingPair {
	global: SettingView;
	project: SettingView;
}

/** A flat display entry: a group header or a selectable setting. */
export type PanelEntry =
	| { kind: "group"; key: string; label: string; count: number }
	| { kind: "setting"; setting: SettingPair };

/** A selectable entry's stable key, or `undefined` for a group header. */
export function entryKey(entry: PanelEntry | undefined): string | undefined {
	return entry?.kind === "setting" ? entry.setting.global.id : undefined;
}

/** Zip the two scope views into one pair per catalogue row, in catalogue order. */
export function settingPairs(globalViews: readonly SettingView[], projectViews: readonly SettingView[]): SettingPair[] {
	const projects = new Map(projectViews.map((view) => [view.id, view]));
	const pairs: SettingPair[] = [];
	for (const global of globalViews) {
		const project = projects.get(global.id);
		if (project !== undefined) pairs.push({ global, project });
	}
	return pairs;
}

/** The Global cell: the Global layer's value, and whether that value is explicitly set. */
export function globalCell(pair: SettingPair): { text: string; state: "global" | "default" } {
	return { text: pair.global.valueLabel, state: pair.global.origin === "global" ? "global" : "default" };
}

/** The Project cell: only a Project override shows a value; unset, global-only and untrusted are words. */
export function projectCell(
	pair: SettingPair,
	projectAvailable: boolean,
): { text: string; state: "project" | "unset" | "global-only" | "untrusted" } {
	if (!projectAvailable) return { text: "—", state: "untrusted" };
	if (pair.project.readOnly) return { text: "global only", state: "global-only" };
	if (pair.project.origin === "project") return { text: pair.project.valueLabel, state: "project" };
	return { text: "—", state: "unset" };
}

/** The origin words the filter reaches, and the fact line names in its short form. */
export function originWords(pair: SettingPair, projectAvailable: boolean): { global: string; project: string } {
	const global = pair.global.origin === "global" ? "global" : "default";
	const project = !projectAvailable
		? "not trusted"
		: pair.project.readOnly
			? "global only"
			: pair.project.origin === "project"
				? "project"
				: pair.project.origin === "inherited"
					? "inherited"
					: "default";
	return { global, project };
}

/** The Settings entries: one heading per group, in catalogue order, then its rows. */
export function settingEntries(pairs: readonly SettingPair[]): PanelEntry[] {
	const entries: PanelEntry[] = [];
	for (const [group, settings] of groupSettings(pairs)) {
		entries.push({ kind: "group", key: `setting:${group}`, label: group, count: settings.length });
		for (const setting of settings) entries.push({ kind: "setting", setting });
	}
	return entries;
}

/** The pairs by their group, in catalogue order of first appearance. */
function groupSettings(pairs: readonly SettingPair[]): Map<SettingGroup, SettingPair[]> {
	const groups = new Map<SettingGroup, SettingPair[]>();
	for (const pair of pairs) {
		const group = pair.global.group;
		const list = groups.get(group) ?? [];
		list.push(pair);
		groups.set(group, list);
	}
	return groups;
}
