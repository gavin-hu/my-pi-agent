/**
 * The one filter the screen offers: a text query, and the facts it reaches.
 *
 * A filter is part of the rows the screen draws, not a post-pass over a rendered
 * line, so a group's count and the range row stay truthful about what is on screen.
 *
 * The query reaches both cells' labels and the origin words (`default`, `global`,
 * `project`, `inherited`, `global only`, `not trusted`) as well as the label, id
 * and description, so a query of `global` or `project` finds a layer without a verb
 * of its own.
 *
 * Value-only: pure predicates over a setting pair.
 */

import { globalCell, originWords, projectCell, type SettingPair } from "./tui/entries.ts";

/** What the reader narrowed the list to. */
export interface PanelFilter {
	/** Case-insensitive text matched against the facts a row can be recognised by. */
	query: string;
}

/** The unfiltered state. */
export const NO_FILTER: PanelFilter = { query: "" };

/** Whether anything is narrowed, so the chrome can say so. */
export function isFiltering(filter: PanelFilter): boolean {
	return filter.query.trim() !== "";
}

/** Whether any of the row's own text mentions `query`. */
function mentions(text: readonly (string | undefined)[], query: string): boolean {
	const needle = query.toLowerCase();
	return text.some((value) => value !== undefined && value.toLowerCase().includes(needle));
}

/** Whether a setting row survives the filter; both cells and their origin words are facts. */
export function settingMatches(pair: SettingPair, filter: PanelFilter, projectAvailable = true): boolean {
	const words = originWords(pair, projectAvailable);
	return mentions(
		[
			pair.global.label,
			pair.global.id,
			pair.global.description,
			globalCell(pair).text,
			projectCell(pair, projectAvailable).text,
			pair.project.valueLabel,
			words.global,
			words.project,
		],
		filter.query,
	);
}
