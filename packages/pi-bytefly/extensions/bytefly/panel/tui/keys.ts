/**
 * The settings center's key table: six actions, and the hint row that names them.
 *
 * One table, so a hint cannot drift from a binding: the component dispatches
 * through {@link keyFor} and the hint row is {@link hintsFor}. Movement is not
 * here — `lib/surface/tui/cursor.ts` owns the arrows, `j`/`k`, PgUp/PgDn, Home/End and
 * `g`/`G` for every screen in the package — so the table holds only the actions
 * this screen defines, and a key the table does not name does nothing.
 *
 * `details` is the base screen's Enter: the dock opens its prose pane before a list
 * verb runs, so the table entry exists so the hint row and the key agree rather than
 * handing the act to `handleVerb`.
 *
 * Value-only: pure functions, the theme passed in.
 */

import { Key, matchesKey } from "@earendil-works/pi-tui";
import { isCloseKey } from "@gavin-hu/pi-bytefly/lib/surface/tui/cursor.ts";
import type { ScreenHint } from "@gavin-hu/pi-bytefly/lib/surface/tui/frame.ts";
import type { WriteScope } from "../../settings/store.ts";

/** One action the screen binds. */
export type PanelKeyId = "close" | "act" | "scope" | "reset" | "details" | "filter";

/** One binding and the label the hint row prints for it. */
export interface PanelKey {
	id: PanelKeyId;
	/** The key as the hint row prints it. */
	label: string;
	/** Whether `data` is this key. */
	match(data: string): boolean;
}

/**
 * The screen's six actions, in hint order. `act` changes the focused row's active cell,
 * `scope` flips the active write layer, and `details` names the pane the base opens on
 * Enter.
 */
export const PANEL_KEYS: readonly PanelKey[] = [
	{
		id: "close",
		label: "Esc",
		match: (data) => isCloseKey(data),
	},
	{
		id: "act",
		label: "Space",
		match: (data) => matchesKey(data, Key.space),
	},
	{
		id: "scope",
		label: "s",
		match: (data) => data === "s",
	},
	{
		id: "reset",
		label: "u",
		match: (data) => data === "u",
	},
	{
		id: "details",
		label: "Enter",
		match: (data) => matchesKey(data, Key.enter) || data === "l",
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
	/** The active write layer. */
	scope: WriteScope;
}

/** One pale, dim hint, or an accented primary one. */
function hint(text: string, primary = false): ScreenHint {
	return primary ? { text, color: "accent" } : text;
}

/**
 * The hint row: the keys a reader needs first, in the order the kit's `screenHint`
 * drops them — it keeps the first and gives way from the right, so a narrow frame
 * loses `/ filter` before it loses `Esc`.
 */
export function hintsFor(state: HintState): ScreenHint[] {
	// While a filter applies, the row leads with the way out of it, so a narrowed
	// list is never a list that cannot be widened.
	if (state.filtering) return [hint("Esc clear"), hint("/ edit")];
	return [
		hint("Esc close"),
		hint("Space change", true),
		hint("s layer"),
		hint("u reset"),
		hint("Enter details"),
		hint("/ filter"),
	];
}
