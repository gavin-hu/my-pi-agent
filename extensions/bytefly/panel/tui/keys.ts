/**
 * The control center's key table: six actions, and the hint row that names them.
 *
 * One table, so a hint cannot drift from a binding: the component dispatches
 * through {@link keyFor} and the hint row is {@link hintsFor}. Movement is not
 * here — `lib/surface/tui/cursor.ts` owns the arrows, `j`/`k`, PgUp/PgDn, Home/End and
 * `g`/`G` for every screen in the package — so the table holds only the actions
 * this screen defines, and a key the table does not name does nothing.
 *
 * Value-only: pure functions, the theme passed in.
 */

import { Key, matchesKey } from "@earendil-works/pi-tui";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { isCloseKey } from "../../../../lib/surface/tui/cursor.ts";
import { screenHint, type ScreenHint } from "../../../../lib/surface/tui/frame.ts";
import { TAB_HINT } from "../../../../lib/surface/tui/strip.ts";
import type { WriteScope } from "../../picker/types.ts";
import type { PanelSection } from "../types.ts";
import { noticeLine } from "./frame.ts";
import { editHints } from "./settings-view.ts";

/** One action the screen binds. */
export type PanelKeyId = "close" | "nextSection" | "act" | "reset" | "filter";

/** One binding and the label the hint row prints for it. */
export interface PanelKey {
	id: PanelKeyId;
	/** The key as the hint row prints it. */
	label: string;
	/** Whether `data` is this key. */
	match(data: string): boolean;
}

/**
 * The screen's six actions, in hint order. `act` is one verb rather than two: a
 * resource row toggles and a setting changes, and the focused row's kind decides
 * which, so the table does not split a key by section.
 */
export const PANEL_KEYS: readonly PanelKey[] = [
	{
		id: "close",
		label: "Esc",
		match: (data) => isCloseKey(data),
	},
	{
		id: "nextSection",
		label: "Tab",
		match: (data) => matchesKey(data, Key.tab),
	},
	{
		id: "act",
		label: "Space",
		match: (data) => matchesKey(data, Key.space),
	},
	{
		id: "reset",
		label: "u",
		match: (data) => data === "u",
	},
	{
		id: "filter",
		label: "/",
		match: (data) => matchesKey(data, Key.slash),
	},
];

/** The action `data` asks for, or `undefined` for anything else. */
export function keyFor(data: string): PanelKeyId | undefined {
	for (const key of PANEL_KEYS) {
		if (key.match(data)) return key.id;
	}
	return undefined;
}

/** What the hint row needs to know about the screen's state. */
export interface HintState {
	/** A filter query is applied to the rows. */
	filtering: boolean;
	/** The scope a change is written to. */
	scope: WriteScope;
	/** The extension the command narrowed the list to, if it named one. */
	commandFilter?: string;
}

/** One pale, dim hint, or an accented primary one. */
function hint(text: string, primary = false): ScreenHint {
	return primary ? { text, color: "accent" } : text;
}

/**
 * The hint row for a section: the keys a reader needs first, in the order the kit's
 * `screenHint` drops them — it keeps the first and gives way from the right, so a
 * narrow frame loses `/ filter` before it loses `Esc`.
 *
 * A list offers `u reset` only in Project scope, where a row can carry an override
 * to drop; in Global scope the key would do nothing and the row would lie.
 */
export function hintsFor(section: PanelSection, state: HintState): ScreenHint[] {
	// While a filter applies, the row leads with the way out of it, so a narrowed
	// list is never a list that cannot be widened.
	if (state.filtering) return [hint("Esc clear"), hint("/ edit"), hint(TAB_HINT)];
	const lead = state.commandFilter === undefined ? [] : [hint(`${state.commandFilter} only`)];
	if (section === "settings") {
		return [
			...lead,
			hint("Esc close"),
			hint("Space change", true),
			hint(TAB_HINT),
			hint("u reset"),
			hint("/ filter"),
		];
	}
	const reset = state.scope === "project" ? [hint("u reset")] : [];
	return [...lead, hint("Esc close"), hint("Space toggle", true), hint(TAB_HINT), hint("/ filter"), ...reset];
}

/**
 * The hint row a section shows: an editor's own keys while one is open, else the
 * transient notice, else the section's hints. The three cases are exclusive, so a
 * notice never shares the row with a hint that could not work.
 */
export function hintRow(options: {
	theme: Theme;
	width: number;
	section: PanelSection;
	state: HintState;
	/** A settings row or the filter is being typed into. */
	editing: boolean;
	/** The last refusal or failure, shown until the next key. */
	notice?: string;
}): string {
	const { theme, width, section, state, editing, notice } = options;
	if (editing) return screenHint(theme, width, editHints());
	if (notice !== undefined) return noticeLine(theme, width, notice);
	return screenHint(theme, width, hintsFor(section, state));
}
