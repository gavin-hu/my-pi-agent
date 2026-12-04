/**
 * The one filter the screen offers: a text query, and the facts it reaches.
 *
 * A filter is part of the model build, not a post-pass over a rendered list, so a
 * group's count and the range row stay truthful about what is on screen. The chip
 * the tab row prints comes from the same object, so the screen cannot say it is
 * filtered without saying by what.
 *
 * The query carries what the attention key used to narrow to: a row's verdict word
 * (`off`, `not loaded`, `hidden`) and a setting's origin (`default`, `global`,
 * `project`, `inherited`) are matched as text, so a query of `off` is the lens the old
 * attention key was, without a second narrowing verb.
 *
 * Value-only: pure predicates over rows and views.
 */

import type { SummarySegment } from "./format.ts";
import { rowBadge } from "./format.ts";
import type { PanelRow } from "./types.ts";
import type { SettingView } from "./settings.ts";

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

/**
 * Whether a resource row survives the filter. The query reaches the picker's path
 * and source as well as the name, because "which file is this" is the question a
 * reader asks of a row they cannot place; it reaches the row's verdict word too, so
 * a query of `not loaded` finds what needs a look without a key of its own.
 */
export function rowMatches(row: PanelRow, filter: PanelFilter): boolean {
	return mentions([row.label, row.key, row.item.path, row.skill?.description, rowBadge(row).text], filter.query);
}

/** Whether a settings row survives the filter; its origin is one of the facts it matches. */
export function settingMatches(view: SettingView, filter: PanelFilter): boolean {
	return mentions([view.label, view.id, view.description, view.valueLabel, view.origin], filter.query);
}

/** The chip the tab row shows while a filter is on. */
export function filterChips(filter: PanelFilter): SummarySegment[] {
	const query = filter.query.trim();
	return query === "" ? [] : [{ text: `/${query}`, color: "meta" }];
}
