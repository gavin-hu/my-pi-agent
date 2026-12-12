/**
 * The picker's scopes, and the strip that names them.
 *
 * A person opens `/memory` to ask two things in this order: what does this session remember (`All`,
 * which is recall's own order across both stores), and which store does a note live in (`Project`,
 * `Global`). One of them is on screen at a time, chosen by the strip on the summary row the frame
 * already spends — so a scope costs no row of its own, exactly as `/mails` settled it (#1353).
 *
 * `All` is a view rather than a store, and that is the one thing this module has to answer twice:
 * a count is what its tab lists (the two stores summed), and a write goes where the row under the
 * cursor lives ({@link writeScope}), so `a` and `x` cannot disagree about a union tab.
 *
 * A project this session may not read is not a tab. Hiding it is the honest half of what the
 * screen used to do in silence: `Project` mapped onto `Global` behind the reader's back, and the
 * reason it is missing now rides the rule above the strip rather than a cell inside it.
 *
 * The words are the tab's (`Project`), not the sentence's: a notice still reads `Updated project
 * note.`, so `format.ts`'s `scopeLabel` stays the lowercase spelling and this file owns the tab's.
 * The vocabulary that reads the table is `lib/surface/tui/strip.ts`'s.
 */

import type { EmptyState } from "@gavin-hu/pi-bytefly/lib/surface/tui/rows.ts";
import type { ScreenHint } from "@gavin-hu/pi-bytefly/lib/surface/tui/frame.ts";
import { type PlaceTable, placeEmpty, type TabPlace, tabPlaces } from "@gavin-hu/pi-bytefly/lib/surface/tui/strip.ts";
import type { MemoryEntries } from "../format.ts";
import type { MemoryScope } from "../types.ts";

/** The scopes, in the order a reader asks for them: everything, then one store at a time. */
export type MemoryTab = "all" | "project" | "global";

/** The three scopes a trusted session may offer, with the words the tab, the rule and the empty line share. */
const ALL_PLACES: PlaceTable<MemoryTab> = {
	keys: ["all", "project", "global"],
	label: {
		all: "All",
		project: "Project",
		global: "Global",
	},
	empty: {
		all: "No notes stored yet.",
		project: "No project notes yet.",
		global: "No global notes yet.",
	},
};

/** What a project this session may not read leaves of the strip: `All` and `Global`, and no `Project`. */
const UNTRUSTED_PLACES: PlaceTable<MemoryTab> = { ...ALL_PLACES, keys: ["all", "global"] };

/** The full ring, for the one place that counts across every store. */
export const MEMORY_TABS = ALL_PLACES.keys;

/** The one act that works with nothing on screen, said once for all three tabs. */
const EMPTY_HINT = "Press a to add one.";

/** The one cell the strip used to carry instead of a tab it may not offer. */
const UNTRUSTED = "project untrusted";

/**
 * The scopes a screen may offer.
 *
 * An untrusted project has no store to read, so `Project` is absent rather than disabled: a tab
 * that lands on an empty list would be one more way to say nothing.
 */
export function tabsFor(trusted: boolean): PlaceTable<MemoryTab> {
	return trusted ? ALL_PLACES : UNTRUSTED_PLACES;
}

/**
 * How many notes a tab lists: both readable stores for `All`, its own for a scope.
 *
 * A store this session may not read is not counted either. The screen could not show a note it
 * never read, so counting one would make `All` read as more than the list under it.
 */
export function tabCount(entries: MemoryEntries, tab: MemoryTab, trusted: boolean): number {
	const readable = (scope: MemoryTab): boolean => scope !== "project" || trusted;
	if (tab !== "all") return readable(tab) ? entries[tab].length : 0;
	return MEMORY_TABS.reduce(
		(total, scope) => total + (scope !== "all" && readable(scope) ? entries[scope].length : 0),
		0,
	);
}

/** What an empty tab shows: what is missing, and the one key that fills it. */
export function tabEmpty(tab: MemoryTab): EmptyState {
	return { label: placeEmpty(ALL_PLACES, tab), hint: EMPTY_HINT };
}

/**
 * The store a write targets: the tab's own store, or under `All` the store of the row the cursor is
 * on — because `a` and `x` both act on what a person is looking at, and on a union tab that is the
 * only thing that names one. With no row to go on it is the project store when it may be read, and
 * the global one when it may not.
 */
export function writeScope(tab: MemoryTab, focused: MemoryScope | undefined, trusted: boolean): MemoryScope {
	const readable = (scope: MemoryScope | undefined): MemoryScope | undefined =>
		scope === "project" && !trusted ? undefined : scope;
	return readable(tab === "all" ? focused : tab) ?? (trusted ? "project" : "global");
}

/**
 * The strip's places: every scope this session may read, with what it lists.
 *
 * A store this session may not read is not a place and does not become one: the reason it is missing
 * is a judgement about the whole screen, so it rides the rule ({@link untrustedAttention}) instead.
 */
export function memoryPlaces(entries: MemoryEntries, trusted: boolean): TabPlace<MemoryTab>[] {
	return tabPlaces(tabsFor(trusted), (tab) => tabCount(entries, tab, trusted));
}

/**
 * What the rule says when a store is missing, and nothing when it is not.
 *
 * The reason used to ride after the tabs, where the fit drops trailing cells first — so a narrow row
 * lost the reason before it lost a count, the opposite of what its own comment claimed. It is not a
 * place, so it belongs on the rule that names the screen.
 */
export function untrustedAttention(trusted: boolean): ScreenHint[] {
	return trusted ? [] : [{ text: UNTRUSTED, color: "warn" }];
}
