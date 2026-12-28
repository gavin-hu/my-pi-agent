/**
 * The page's one keys map: every key either drawing answers, as data.
 *
 * Two pages used to carry two sheets and two keydown handlers, and they had already drifted — the
 * tree bound `u` to wrap, the diff bound `w`, and neither sheet mentioned the other's. The map is
 * the fact, the sheet is drawn from it, and each client's handler is a lookup: a key that is not
 * in the map is a key the page does not have, which is the property that makes one sheet honest.
 *
 * A row names the **action**, not a function: the browser's handler is the only thing that can act,
 * and a row that carried a closure could not be read, ordered or tested. The two keys that switch
 * views are the map's own decision — `r` used to reload the tree, and now that `r` is Review,
 * `⇧R` reloads for both drawings.
 */

import { pageSource } from "@gavin-hu/pi-bytefly/lib/base/page-source.ts";
import type { KeyHint } from "@gavin-hu/pi-bytefly/lib/surface/page/controls.ts";
import type { View } from "./views.ts";

/** What a key does. The clients own the doing; this module owns the vocabulary. */
export type KeyAction =
	| "view-browse"
	| "view-review"
	| "reload"
	| "quick-open"
	| "filter"
	| "sheet"
	| "next-line"
	| "previous-line"
	| "next-hunk"
	| "previous-hunk"
	| "next-commented"
	| "previous-commented"
	| "mark-reviewed"
	| "whole-file"
	| "comment"
	| "wrap"
	| "copy-ref"
	| "fold-all"
	| "escape";

/** One row: the key `event.key` reports, how the sheet prints it, what it does, and where. */
export interface KeyRow {
	/** The key as `event.key` reports it: `"b"`, `"]"`, `"R"` for `⇧R`. */
	key: string;
	/** The chord it is half of, when it is one: a bare `k` and `⌘K` are two bindings, not one. */
	modifier?: "mod";
	/** The key as the sheet prints it — the shift is written, not implied. */
	label: string;
	/** What the key does, in the reader's words. */
	what: string;
	/** The one action it runs. */
	action: KeyAction;
	/** Which views answer it; absent means both. */
	views?: readonly View["id"][];
}

/**
 * Every key the page has, in the order the sheet prints them: the switch first, because it is the
 * one every reader needs, then the page's own, then each drawing's.
 *
 * `g` is not here. It is the third view's key, and a key that switches to a drawing that does not
 * exist is worse than a key that is missing — #1604 adds the row and this one together.
 */
export const CODEBASE_KEYS: readonly KeyRow[] = [
	{ key: "b", label: "b", what: "Browse: the tree", action: "view-browse" },
	{ key: "r", label: "r", what: "Review: the diff", action: "view-review" },
	{ key: "R", label: "⇧R", what: "Reload the page", action: "reload" },
	// Two bindings per drawing, and each name real in the view it prints in: a tree has no rail filter and
	// a diff has no palette, so a shared row would print a press that does nothing (#1640).
	{ key: "k", modifier: "mod", label: "⌘K", what: "Quick open", action: "quick-open", views: ["browse"] },
	{ key: "/", label: "/", what: "Quick open", action: "quick-open", views: ["browse"] },
	{ key: "/", label: "/", what: "Filter the rail", action: "filter", views: ["review"] },
	{ key: "?", label: "?", what: "This sheet", action: "sheet" },
	{ key: "y", label: "y", what: "Copy the selected reference", action: "copy-ref", views: ["browse"] },
	{ key: "-", label: "-", what: "Fold or expand every folder", action: "fold-all", views: ["browse"] },
	{ key: "j", label: "j", what: "Next line", action: "next-line", views: ["review"] },
	{ key: "k", label: "k", what: "Previous line", action: "previous-line", views: ["review"] },
	{ key: "]", label: "]", what: "Next hunk", action: "next-hunk", views: ["review"] },
	{ key: "[", label: "[", what: "Previous hunk", action: "previous-hunk", views: ["review"] },
	{ key: "n", label: "n", what: "Next commented hunk", action: "next-commented", views: ["review"] },
	{ key: "p", label: "p", what: "Previous commented hunk", action: "previous-commented", views: ["review"] },
	{ key: "c", label: "c", what: "Comment on the selected lines", action: "comment", views: ["review"] },
	{ key: "m", label: "m", what: "Mark this file reviewed", action: "mark-reviewed", views: ["review"] },
	{ key: "v", label: "v", what: "Read this file whole, or back to its diff", action: "whole-file", views: ["review"] },
	{ key: "w", label: "w", what: "Wrap the lines", action: "wrap", views: ["review"] },
	{ key: "u", label: "u", what: "Wrap the lines", action: "wrap", views: ["browse"] },
	{ key: "Escape", label: "Esc", what: "Close a composer, a dialog, or the sheet", action: "escape" },
];

/** One key row as a client's lookup reads it. */
export interface KeyLookupRow {
	key: string;
	action: string;
	modifier?: string;
}

/** The event fields the lookup reads, satisfied by a browser event and a test stand-in alike. */
export interface KeyLookupEvent {
	key?: string;
	ctrlKey?: boolean;
	metaKey?: boolean;
	altKey?: boolean;
}

/**
 * The one lookup: the event's key against the map, chords first, and an unmodified press never
 * reaching a chord's action.
 *
 * The modifier rows are matched separately, because `⌘K` and `k` are two bindings; Shift is *not* a
 * modifier here: `⇧R` is its own row with its own `key`, which is what `event.key` reports for it.
 */
export function keyAction(rows: readonly KeyLookupRow[], event: KeyLookupEvent): string | null {
	const chord = event.ctrlKey || event.metaKey;
	const key = event.key ?? "";
	for (let index = 0; index < rows.length; index += 1) {
		const row = rows[index];
		if (!row) continue;
		if (row.modifier === "mod") {
			if (chord && key.toLowerCase() === row.key.toLowerCase()) return row.action;
		} else if (!chord && !event.altKey && key === row.key) {
			return row.action;
		}
	}
	return null;
}

/**
 * The map, as the script a client carries.
 *
 * A spliced body cannot import, so the rows travel as JSON and the lookup is written once here:
 * a key that is not in the map is a key the page does not have, and that is only true if the
 * handler asks the map instead of listing keys of its own.
 */
export function keysClientJs(view: View["id"]): string {
	const rows = keysFor(view).map((row) => ({
		key: row.key,
		action: row.action,
		...(row.modifier === undefined ? {} : { modifier: row.modifier }),
	}));
	return `\tvar PAGE_KEYS = ${JSON.stringify(rows)};

${pageSource(keyAction)}`;
}

/** The keys one view answers: its own, then the page's — never the one that lands on itself. */
export function keysFor(view: View["id"]): readonly KeyRow[] {
	return CODEBASE_KEYS.filter(
		(row) => row.action !== `view-${view}` && (row.views === undefined || row.views.includes(view)),
	);
}

/**
 * The sheet a view prints, from the same rows its handler reads.
 *
 * One wrap key per drawing, printed under one name: the map lets the tree keep `u` and the diff
 * keep `w` — a reader's hands already know them — while the sheet says the same thing about both.
 */
export function sheetFor(view: View["id"], without: readonly KeyAction[] = []): readonly KeyHint[] {
	const seen = new Set<string>();
	const rows: KeyHint[] = [];
	for (const row of keysFor(view)) {
		// A row is printed for the drawing it acts on, so a page that draws a mode without the thing a key
		// needs — a whole file has no diff panels to wrap — leaves that row out rather than printing a press
		// that does nothing (#1642).
		if (without.includes(row.action)) continue;
		if (row.action === "wrap") {
			if (seen.has("wrap")) continue;
			seen.add("wrap");
		}
		rows.push({ keys: [row.label], label: row.what });
	}
	return rows;
}
